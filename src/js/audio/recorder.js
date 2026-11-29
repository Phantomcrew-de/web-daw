/**
 * Aufnahme mit Live-Vorschau.
 *
 * Verbesserungen:
 *  - Mikrofonzugriff erst beim Aufnehmen bzw. beim Öffnen der Geräteliste
 *    (früher sofort beim Seitenaufruf → Privacy by Default, DSGVO Art. 25)
 *  - MediaRecorder liefert jede Sekunde Daten (timeslice) → kein Datenverlust-Risiko
 *    durch einen riesigen Einzel-Blob am Ende
 *  - Fehler (keine Berechtigung, Dekodierfehler) werden abgefangen; bei Dekodierfehler
 *    wird die Rohaufnahme zum Speichern angeboten, statt verloren zu gehen
 *  - Vorschau-Pegel: echter Peak pro Frame statt Mittelwert×4, ohne Begrenzung auf 5000 Werte
 */
import { state, markDirty } from "../core/state.js";
import { $ } from "../core/dom.js";
import { on } from "../core/events.js";
import { getDateStamp, safeFileName } from "../core/utils.js";
import { saveBlob } from "../core/platform.js";
import { pushUndoState } from "../core/undo.js";
import { addTicker, removeTicker, requestRender } from "../core/scheduler.js";
import { audioCtx, ensureAudioRunning, extractChannel } from "./context.js";
import { startPlayback, getPlayStartTime, setPlayhead } from "./playback.js";
import { startMetronome, isMetronomeRunning } from "./metronome.js";
import { setMicAnalysers } from "./meters.js";
import { nextTrackAfter } from "../tracks/tracks.js";
import { createRecordingClip, finalizeRecordingClip, deleteClipSingle, touchClip, updateClipLabel } from "../clips/clips.js";
import { showLoading, hideLoading, reportError } from "../ui/overlays.js";
import { RecordingPeaks, PEAK_BASE } from "../timeline/peaks.js";

/**
 * Laufende Aufnahme:
 *  { mode, channels, targets: [{clip, chans:[Eingangskanäle]}], usePcm, mediaRecorder, mime,
 *    chunks, pcm: [Int16Array[] je Kanal], pcmFrames, startAudio, startProj }
 */
let session = null;
let recStream = null;
let micSource = null;
let splitter = null;
let analyserL = null;
let analyserR = null;
let lastLabelUpdate = 0;
let peakNode = null;
let peakSink = null;
let workletReady = null;
let flushWaiter = null;

/** Anzahl Mono-Spuren für die Mehrkanal-Modi ("multi3" → 3) */
export function multiChannelCount(mode) {
    const m = /^multi(\d+)$/.exec(mode || "");
    return m ? Math.max(2, Math.min(16, parseInt(m[1], 10))) : 0;
}

/* -----------------------------------------------------------
   Eingabegeräte
----------------------------------------------------------- */
let devicesLabelled = false;
const GRANT_VALUE = "__grant__";

async function micPermissionState() {
    try {
        if (navigator.permissions && navigator.permissions.query) {
            return (await navigator.permissions.query({ name: "microphone" })).state;
        }
    } catch (_) { /* Browser kennt die Abfrage nicht */ }
    return "prompt";
}

/**
 * Eingangsliste füllen. Gerätenamen gibt es erst nach Mikrofon-Erlaubnis – bis dahin steht
 * ein eigener Eintrag in der Liste, der die Erlaubnis gezielt anfragt (Privacy by Default:
 * keine Abfrage beim Start, aber auch kein „verstecktes“ Nachladen beim Aufklappen).
 */
export async function populateInputs(requestPermission = false) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    let stream = null;
    if (requestPermission) {
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (err) {
            reportError("Kein Zugriff auf das Mikrofon. Bitte die Berechtigung im Browser bzw. unter " +
                "Systemeinstellungen › Datenschutz & Sicherheit › Mikrofon erlauben.", err);
        }
    }
    let devices = [];
    try {
        // Wichtig: Geräte abfragen, SOLANGE der Stream noch läuft. Manche Umgebungen
        // (u. a. Electron/macOS, Safari) geben Namen und IDs nur während einer aktiven
        // Aufnahme-Sitzung heraus – vorher wurde der Stream zu früh beendet → leere Liste.
        devices = await navigator.mediaDevices.enumerateDevices();
    } catch (err) {
        console.warn("enumerateDevices fehlgeschlagen:", err);
    }
    let inputs = devices.filter(d => d.kind === "audioinput" && d.deviceId && d.label);

    // Notfalls zumindest das Gerät des aktiven Streams anbieten
    if (stream) {
        const track = stream.getAudioTracks()[0];
        const id = track && track.getSettings ? track.getSettings().deviceId : "";
        if (track && id && !inputs.some(d => d.deviceId === id)) {
            inputs = [{ deviceId: id, label: track.label || "Mikrofon" }, ...inputs];
        }
        stream.getTracks().forEach(t => t.stop());
    }
    if (devices.length && !inputs.length) {
        console.warn("Audio-Eingänge ohne Namen/IDs – Berechtigung wurde nicht an die Geräteliste weitergegeben.",
            devices.map(d => `${d.kind}:${d.deviceId ? "id" : "-"}:${d.label ? "label" : "-"}`));
    }

    devicesLabelled = inputs.length > 0;
    const sel = $("inputSelect");
    const prev = state.selectedInputId || "";
    sel.replaceChildren();
    const add = (value, text) => {
        const opt = document.createElement("option");
        opt.value = value;
        opt.textContent = text;
        sel.appendChild(opt);
    };
    if (!devicesLabelled) {
        add("", "Standard-Eingang");
        add(GRANT_VALUE, "🎤 Eingänge laden …");
    } else {
        // "default"/"communications" (Chrome/Windows) sind Alias-Einträge – vorne lassen
        inputs.forEach((d, i) => add(d.deviceId, d.label || `Input ${i + 1}`));
    }
    const values = [...sel.options].map(o => o.value);
    sel.value = values.includes(prev) ? prev : sel.options[0].value;
    state.selectedInputId = sel.value && sel.value !== GRANT_VALUE ? sel.value : null;
}

export function initInputSelect() {
    const sel = $("inputSelect");
    sel.addEventListener("change", async () => {
        if (sel.value === GRANT_VALUE) {
            sel.value = "";
            await populateInputs(true);
            return;
        }
        state.selectedInputId = sel.value || null;
    });
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
        navigator.mediaDevices.addEventListener("devicechange", () => populateInputs(false));
    }
    // Wurde die Erlaubnis früher schon erteilt, stehen die Namen sofort zur Verfügung
    micPermissionState().then(st => populateInputs(false).then(() => {
        if (st === "granted" && !devicesLabelled) populateInputs(true);
    }));
}

/** Während einer laufenden Aufnahme sind Gerätenamen immer verfügbar → Liste füllen. */
async function refreshInputsDuringStream() {
    const keep = state.selectedInputId;
    await populateInputs(false);
    if (keep) state.selectedInputId = keep;
}

/* -----------------------------------------------------------
   Aufnahme
----------------------------------------------------------- */
function pickMime() {
    if (typeof MediaRecorder === "undefined") return "";
    for (const m of ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4;codecs=mp4a.40.2", "audio/mp4"]) {
        if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m;
    }
    return "";
}

function setRecordButton(active) {
    $("btnRecord").textContent = active ? "■" : "●";
    $("btnRecord").title = active ? "Aufnahme stoppen" : "Aufnahme";
}

function cleanupStream() {
    removeTicker(previewTick);
    stopPeakTap();
    try { if (micSource) micSource.disconnect(); } catch (_) { /* ok */ }
    try { if (splitter) splitter.disconnect(); } catch (_) { /* ok */ }
    if (recStream) recStream.getTracks().forEach(t => t.stop());
    recStream = null;
    micSource = null;
    splitter = null;
    analyserL = null;
    analyserR = null;
    setMicAnalysers(null, null);
}

function previewTick() {
    if (!session) return;
    const elapsed = Math.max(0, audioCtx.currentTime - session.startAudio);
    const dur = Math.max(0.05, elapsed);
    const now = performance.now();
    const labels = now - lastLabelUpdate > 100;
    if (labels) lastLabelUpdate = now;
    for (const t of session.targets) {
        t.clip.duration = dur;
        touchClip(t.clip);
        if (labels) updateClipLabel(t.clip);
    }
}

/* -----------------------------------------------------------
   Audio-Thread-Abgriff: Live-Peaks (alle Modi) + Rohsamples (Mehrspur)
----------------------------------------------------------- */
function toInt16(f32) {
    const out = new Int16Array(f32.length);
    for (let i = 0; i < f32.length; i++) {
        const v = f32[i];
        out[i] = v >= 1 ? 32767 : (v <= -1 ? -32768 : (v < 0 ? v * 32768 : v * 32767));
    }
    return out;
}

function onTapData(mins, maxs, n, pcm) {
    if (!session) return;
    if (n > 0) {
        for (const t of session.targets) {
            if (!t.clip.recordPeaks) continue;
            t.clip.recordPeaks.append(t.chans.map(c => mins[c] || mins[0]), t.chans.map(c => maxs[c] || maxs[0]), n);
        }
    }
    if (pcm && session.pcm) {
        for (let c = 0; c < session.pcm.length; c++) {
            if (pcm[c] && pcm[c].length) session.pcm[c].push(toInt16(pcm[c]));
        }
        session.pcmFrames += pcm[0] ? pcm[0].length : 0;
    }
}

function loadWorklet() {
    if (!audioCtx.audioWorklet) return Promise.resolve(false);
    if (!workletReady) {
        workletReady = audioCtx.audioWorklet.addModule("js/rec-peaks-worklet.js")
            .then(() => true)
            .catch(err => { console.warn("AudioWorklet nicht verfügbar, nutze Fallback:", err); return false; });
    }
    return workletReady;
}

async function startTap(source, channels, capture) {
    peakSink = audioCtx.createGain();
    peakSink.gain.value = 0;
    peakSink.connect(audioCtx.destination);
    if (await loadWorklet()) {
        peakNode = new AudioWorkletNode(audioCtx, "pc-rec-peaks", {
            numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
            channelCount: channels, channelCountMode: "explicit", channelInterpretation: "discrete",
            processorOptions: { channels, capture }
        });
        peakNode.port.onmessage = e => {
            const d = e.data;
            if (d && d.flushed) { if (flushWaiter) flushWaiter(); return; }
            onTapData(d.mins, d.maxs, d.n, d.pcm);
        };
        peakNode.__start = () => peakNode.port.postMessage("start");
        peakNode.__flush = () => new Promise(resolve => {
            const timer = setTimeout(() => { flushWaiter = null; resolve(); }, 1000);
            flushWaiter = () => { clearTimeout(timer); flushWaiter = null; resolve(); };
            peakNode.port.postMessage("flush");
        });
    } else {
        // Fallback (z. B. Offline-Einzeldatei mit strikter CSP): ScriptProcessor im Haupt-Thread
        let active = false;
        peakNode = audioCtx.createScriptProcessor(2048, channels, 1);
        peakNode.channelCount = channels;
        peakNode.channelCountMode = "explicit";
        peakNode.channelInterpretation = "discrete";
        peakNode.onaudioprocess = ev => {
            if (!active) return;
            const ib = ev.inputBuffer;
            const n = Math.floor(ib.length / PEAK_BASE);
            const mins = [], maxs = [], pcm = capture ? [] : null;
            for (let c = 0; c < channels; c++) {
                const d = ib.getChannelData(Math.min(c, ib.numberOfChannels - 1));
                const mn = new Float32Array(n), mx = new Float32Array(n);
                for (let b = 0; b < n; b++) {
                    let lo = 1, hi = -1;
                    for (let i = b * PEAK_BASE, e = i + PEAK_BASE; i < e; i++) {
                        const v = d[i];
                        if (v < lo) lo = v;
                        if (v > hi) hi = v;
                    }
                    mn[b] = lo; mx[b] = hi;
                }
                mins.push(mn); maxs.push(mx);
                if (pcm) pcm.push(d.slice());
            }
            onTapData(mins, maxs, n, pcm);
        };
        peakNode.__start = () => { active = true; };
        peakNode.__flush = () => { active = false; return Promise.resolve(); };
    }
    source.connect(peakNode);
    peakNode.connect(peakSink);
}

function stopPeakTap() {
    try { if (peakNode) { peakNode.disconnect(); if (peakNode.port) peakNode.port.onmessage = null; } } catch (_) { /* ok */ }
    try { if (peakSink) peakSink.disconnect(); } catch (_) { /* ok */ }
    peakNode = null;
    peakSink = null;
}

function trimStart(buffer, seconds) {
    if (!buffer || seconds <= 0) return buffer;
    const n = Math.floor(seconds * buffer.sampleRate);
    if (n <= 0 || n >= buffer.length) return buffer;
    const out = audioCtx.createBuffer(buffer.numberOfChannels, buffer.length - n, buffer.sampleRate);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) out.getChannelData(ch).set(buffer.getChannelData(ch).subarray(n));
    return out;
}

/** Je nach Modus die fertigen Buffer aus der MediaRecorder-Aufnahme erzeugen */
function buffersForMode(buf, mode) {
    if (mode === "monoTwo") {
        if (buf.numberOfChannels >= 2) return [extractChannel(buf, 0), extractChannel(buf, 1)];
        return [buf, buf];
    }
    if (mode === "monoLeft") return [buf.numberOfChannels >= 2 ? extractChannel(buf, 0) : buf];
    if (mode === "monoRight") return [buf.numberOfChannels >= 2 ? extractChannel(buf, 1) : buf];
    return [buf];
}

/** Mehrspur: Rohsamples je Kanal zu Mono-Buffern zusammensetzen (Speicher kanalweise freigeben) */
function buffersFromPcm(sess) {
    const sr = audioCtx.sampleRate;
    const frames = Math.max(1, sess.pcmFrames);
    const out = [];
    for (let c = 0; c < sess.pcm.length; c++) {
        const buf = audioCtx.createBuffer(1, frames, sr);
        const dst = buf.getChannelData(0);
        let pos = 0;
        for (const chunk of sess.pcm[c]) {
            for (let i = 0; i < chunk.length && pos < frames; i++) dst[pos++] = chunk[i] / 32768;
        }
        sess.pcm[c] = null;
        out.push(buf);
    }
    return out;
}

function finalizeTargets(sess, bufs) {
    const offsetSec = (state.recordOffsetMs || 0) / 1000;
    if (offsetSec > 0) bufs = bufs.map(b => trimStart(b, offsetSec));
    sess.targets.forEach((t, i) => {
        const b = bufs[i];
        if (!b) { deleteClipSingle(t.clip); return; }
        finalizeRecordingClip(t.clip, b);
        if (offsetSec < 0) {
            t.clip.start = Math.max(0, t.clip.start - offsetSec);
            touchClip(t.clip);
        }
    });
    const main = sess.targets[0] && sess.targets[0].clip;
    if (main && main.buffer) setPlayhead(main.start + main.duration);
    markDirty();
}

function endSessionUi() {
    session = null;
    cleanupStream();
    state.isRecording = false;
    setRecordButton(false);
}

async function onMediaRecorderStop(sess) {
    endSessionUi();
    const blob = new Blob(sess.chunks, sess.mime ? { type: sess.mime } : undefined);
    sess.chunks = [];
    showLoading("Aufnahme wird verarbeitet …");
    try {
        const decoded = await audioCtx.decodeAudioData(await blob.arrayBuffer());
        finalizeTargets(sess, buffersForMode(decoded, sess.mode));
    } catch (err) {
        sess.targets.forEach(t => deleteClipSingle(t.clip));
        reportError("Die Aufnahme konnte nicht dekodiert werden. Die Rohdaten werden zum Speichern angeboten.", err);
        const ext = sess.mime.includes("ogg") ? "ogg" : (sess.mime.includes("mp4") ? "m4a" : "webm");
        try {
            await saveBlob(blob, `${safeFileName(state.projectName)}_aufnahme_${getDateStamp()}.${ext}`);
        } catch (e2) {
            console.error("Rohaufnahme konnte nicht gespeichert werden:", e2);
        }
    } finally {
        hideLoading();
        requestRender();
    }
}

async function stopPcmSession(sess) {
    showLoading("Aufnahme wird übernommen …");
    try {
        if (peakNode && peakNode.__flush) await peakNode.__flush();
        endSessionUi();
        finalizeTargets(sess, buffersFromPcm(sess));
    } catch (err) {
        sess.targets.forEach(t => deleteClipSingle(t.clip));
        reportError("Die Mehrspur-Aufnahme konnte nicht übernommen werden (zu wenig Arbeitsspeicher?).", err);
    } finally {
        hideLoading();
        requestRender();
    }
}

/* -----------------------------------------------------------
   Start
----------------------------------------------------------- */
function buildTargets(mode, inChannels, nMulti, startProj) {
    const sr = audioCtx.sampleRate;
    const targets = [];
    const make = (track, chans) => {
        const clip = createRecordingClip(track, startProj);
        clip.recordPeaks = new RecordingPeaks(chans.length, sr);
        targets.push({ clip, chans });
    };
    if (nMulti) {
        let track = state.armedTrack;
        for (let c = 0; c < nMulti; c++) {
            if (c > 0) track = nextTrackAfter(track);
            make(track, [c]);
        }
    } else if (mode === "monoTwo") {
        make(state.armedTrack, [0]);
        make(nextTrackAfter(state.armedTrack), [1]);
    } else if (mode === "monoLeft") {
        make(state.armedTrack, [0]);
    } else if (mode === "monoRight") {
        make(state.armedTrack, [1]);
    } else {
        make(state.armedTrack, inChannels >= 2 ? [0, 1] : [0]);
    }
    if (targets.length > 1) {
        const id = state.linkCounter++;
        targets.forEach(t => { t.clip.linkId = id; });
    }
    return targets;
}

async function startRecording() {
    if (!state.armedTrack) {
        alert("Bitte mindestens eine Spur mit R arment.");
        return;
    }
    if (!navigator.mediaDevices) {
        alert("Aufnahme wird von diesem Browser nicht unterstützt.");
        return;
    }
    await ensureAudioRunning();

    const mode = state.recordMode;
    let nMulti = multiChannelCount(mode);
    const audio = {
        channelCount: nMulti ? { ideal: nMulti } : 2,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
    };
    if (state.selectedInputId) audio.deviceId = { exact: state.selectedInputId };

    try {
        recStream = await navigator.mediaDevices.getUserMedia({ audio });
    } catch (err) {
        recStream = null;
        const msg = err && err.name === "NotAllowedError"
            ? "Kein Zugriff auf das Mikrofon. Bitte die Berechtigung im Browser bzw. System erlauben."
            : "Das Eingabegerät konnte nicht geöffnet werden.";
        reportError(msg, err);
        return;
    }
    if (!devicesLabelled) refreshInputsDuringStream();

    const settings = recStream.getAudioTracks()[0]?.getSettings?.() || {};
    const inChannels = settings.channelCount || (nMulti || 2);
    if (nMulti && inChannels < nMulti) {
        if (inChannels < 2) {
            cleanupStream();
            alert(`Das gewählte Eingabegerät liefert nur ${inChannels} Kanal. Für Mehrspur-Aufnahmen bitte das Audio-Interface als Eingang wählen.`);
            return;
        }
        if (!confirm(`Das Eingabegerät liefert nur ${inChannels} Kanäle (gewünscht: ${nMulti}).\n` +
            `Mit ${inChannels} Mono-Spuren aufnehmen?`)) {
            cleanupStream();
            return;
        }
        nMulti = inChannels;
    }

    micSource = audioCtx.createMediaStreamSource(recStream);
    splitter = audioCtx.createChannelSplitter(2);
    analyserL = audioCtx.createAnalyser();
    analyserR = audioCtx.createAnalyser();
    analyserL.fftSize = 2048;
    analyserR.fftSize = 2048;
    micSource.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);
    setMicAnalysers(analyserL, analyserR);

    const usePcm = nMulti > 0 || typeof MediaRecorder === "undefined";
    const tapChannels = nMulti || 2;
    await startTap(micSource, tapChannels, usePcm);

    let mediaRecorder = null;
    const mime = usePcm ? "" : pickMime();
    if (!usePcm) {
        try {
            mediaRecorder = new MediaRecorder(recStream, mime ? { mimeType: mime, audioBitsPerSecond: 256000 } : undefined);
        } catch (err) {
            cleanupStream();
            reportError("Der Recorder konnte nicht gestartet werden.", err);
            return;
        }
    }

    pushUndoState();
    state.isRecording = true;
    if (!state.isPlaying) await startPlayback();

    // Projektzeit, an der die Aufnahme beginnt (aus der Audio-Uhr, kein Snap)
    const startAudio = audioCtx.currentTime;
    const startProj = Math.max(0, startAudio - getPlayStartTime());
    const sess = {
        mode, usePcm, mediaRecorder, mime, chunks: [],
        pcm: usePcm ? Array.from({ length: tapChannels }, () => []) : null,
        pcmFrames: 0,
        startAudio, startProj,
        targets: buildTargets(mode, inChannels, nMulti, startProj)
    };
    session = sess;

    if (mediaRecorder) {
        mediaRecorder.ondataavailable = e => { if (e.data && e.data.size) sess.chunks.push(e.data); };
        mediaRecorder.onstop = () => onMediaRecorderStop(sess);
        mediaRecorder.onerror = e => console.error("MediaRecorder-Fehler:", e.error || e);
        mediaRecorder.start(1000);
    }
    peakNode.__start();
    setRecordButton(true);
    addTicker(previewTick);
    if (state.metronomeEnabled && !isMetronomeRunning()) startMetronome();
}

export function stopRecording() {
    const sess = session;
    if (!sess || sess.stopping) return;
    sess.stopping = true;
    if (sess.usePcm) {
        stopPcmSession(sess);
    } else if (sess.mediaRecorder && sess.mediaRecorder.state !== "inactive") {
        if (peakNode && peakNode.__flush) peakNode.__flush();
        sess.mediaRecorder.stop();
    }
}

export function toggleRecording() {
    if (session) stopRecording();
    else startRecording();
}

export function isRecorderActive() {
    return !!session;
}

export function initRecorder() {
    $("btnRecord").addEventListener("click", toggleRecording);
    on("transport:stop", stopRecording);
}
