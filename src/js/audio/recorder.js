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

let recorder = null;
let recStream = null;
let micSource = null;
let splitter = null;
let analyserL = null;
let analyserR = null;
let chunks = [];
let recMime = "";
let clipMain = null;
let clipSecond = null;
let recStartAudio = 0;
let recStartProj = 0;
let recMode = "stereoOne";
let lastLabelUpdate = 0;
let peakNode = null;
let peakSink = null;
let workletReady = null;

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
    if (!clipMain) return;
    const elapsed = Math.max(0, audioCtx.currentTime - recStartAudio);
    const dur = Math.max(0.05, elapsed);
    clipMain.duration = dur;
    touchClip(clipMain);
    if (clipSecond) {
        clipSecond.duration = dur;
        touchClip(clipSecond);
    }
    // Dauer im Label ~10× pro Sekunde aktualisieren
    const now = performance.now();
    if (now - lastLabelUpdate > 100) {
        lastLabelUpdate = now;
        updateClipLabel(clipMain);
        if (clipSecond) updateClipLabel(clipSecond);
    }
}

/* -----------------------------------------------------------
   Hochaufgelöste Vorschau: Min/Max je 64 Samples aus dem Audio-Thread
----------------------------------------------------------- */
function onPeakBatch(mins, maxs, n) {
    if (!clipMain || !clipMain.recordPeaks) return;
    const L = [mins[0]], R = [mins[1]];
    const Lx = [maxs[0]], Rx = [maxs[1]];
    if (recMode === "monoTwo") {
        clipMain.recordPeaks.append(L, Lx, n);
        if (clipSecond && clipSecond.recordPeaks) clipSecond.recordPeaks.append(R, Rx, n);
    } else if (recMode === "monoLeft") {
        clipMain.recordPeaks.append(L, Lx, n);
    } else if (recMode === "monoRight") {
        clipMain.recordPeaks.append(R, Rx, n);
    } else {
        clipMain.recordPeaks.append(mins, maxs, n);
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

async function startPeakTap(source) {
    peakSink = audioCtx.createGain();
    peakSink.gain.value = 0;
    peakSink.connect(audioCtx.destination);
    if (await loadWorklet()) {
        peakNode = new AudioWorkletNode(audioCtx, "pc-rec-peaks", {
            numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
            channelCount: 2, channelCountMode: "explicit", channelInterpretation: "discrete"
        });
        peakNode.port.onmessage = e => onPeakBatch(e.data.mins, e.data.maxs, e.data.n);
    } else {
        // Fallback (z. B. Offline-Einzeldatei mit strikter CSP): ScriptProcessor
        peakNode = audioCtx.createScriptProcessor(2048, 2, 1);
        peakNode.channelCountMode = "explicit";
        peakNode.channelInterpretation = "discrete";
        peakNode.onaudioprocess = ev => {
            const ib = ev.inputBuffer;
            const L = ib.getChannelData(0);
            const R = ib.numberOfChannels > 1 ? ib.getChannelData(1) : L;
            const n = Math.floor(L.length / PEAK_BASE);
            const mins = [new Float32Array(n), new Float32Array(n)];
            const maxs = [new Float32Array(n), new Float32Array(n)];
            for (let b = 0; b < n; b++) {
                let l0 = 1, l1 = -1, r0 = 1, r1 = -1;
                for (let i = b * PEAK_BASE, e = i + PEAK_BASE; i < e; i++) {
                    const l = L[i], r = R[i];
                    if (l < l0) l0 = l; if (l > l1) l1 = l;
                    if (r < r0) r0 = r; if (r > r1) r1 = r;
                }
                mins[0][b] = l0; maxs[0][b] = l1; mins[1][b] = r0; maxs[1][b] = r1;
            }
            onPeakBatch(mins, maxs, n);
        };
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

/** Je nach Modus die fertigen Buffer erzeugen: [main] oder [links, rechts] */
function buffersForMode(buf, mode) {
    if (mode === "monoTwo") {
        if (buf.numberOfChannels >= 2) return [extractChannel(buf, 0), extractChannel(buf, 1)];
        return [buf, buf];
    }
    if (mode === "monoLeft") return [buf.numberOfChannels >= 2 ? extractChannel(buf, 0) : buf];
    if (mode === "monoRight") return [buf.numberOfChannels >= 2 ? extractChannel(buf, 1) : buf];
    return [buf];
}

async function onRecorderStop() {
    const main = clipMain;
    const second = clipSecond;
    const mode = recMode;
    const mime = recMime;
    const data = chunks;
    chunks = [];
    clipMain = null;
    clipSecond = null;
    recorder = null;
    cleanupStream();
    state.isRecording = false;
    setRecordButton(false);

    const blob = new Blob(data, mime ? { type: mime } : undefined);
    showLoading("Aufnahme wird verarbeitet …");
    try {
        const decoded = await audioCtx.decodeAudioData(await blob.arrayBuffer());
        const offsetSec = (state.recordOffsetMs || 0) / 1000;
        let bufs = buffersForMode(decoded, mode);
        if (offsetSec > 0) bufs = bufs.map(b => trimStart(b, offsetSec));

        const targets = [main, second].filter(Boolean);
        bufs.forEach((b, i) => {
            const c = targets[i];
            if (!c) return;
            finalizeRecordingClip(c, b);
            if (offsetSec < 0) {
                c.start = Math.max(0, c.start - offsetSec);
                touchClip(c);
            }
        });
        if (main && second) {
            const id = main.linkId || state.linkCounter++;
            main.linkId = id;
            second.linkId = id;
        }
        if (main) setPlayhead(main.start + main.duration);
        markDirty();
    } catch (err) {
        [main, second].forEach(c => { if (c) deleteClipSingle(c); });
        reportError("Die Aufnahme konnte nicht dekodiert werden. Die Rohdaten werden zum Speichern angeboten.", err);
        const ext = mime.includes("ogg") ? "ogg" : (mime.includes("mp4") ? "m4a" : "webm");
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

async function startRecording() {
    if (!state.armedTrack) {
        alert("Bitte mindestens eine Spur mit R arment.");
        return;
    }
    if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") {
        alert("Aufnahme wird von diesem Browser nicht unterstützt.");
        return;
    }
    await ensureAudioRunning();

    const audio = {
        channelCount: 2,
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

    await startPeakTap(micSource);

    recMime = pickMime();
    try {
        recorder = new MediaRecorder(recStream, recMime ? { mimeType: recMime, audioBitsPerSecond: 256000 } : undefined);
    } catch (err) {
        cleanupStream();
        reportError("Der Recorder konnte nicht gestartet werden.", err);
        return;
    }
    chunks = [];
    recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = onRecorderStop;
    recorder.onerror = e => console.error("MediaRecorder-Fehler:", e.error || e);

    pushUndoState();
    recMode = state.recordMode;
    state.isRecording = true;
    if (!state.isPlaying) await startPlayback();

    // Projektzeit, an der die Aufnahme beginnt (aus der Audio-Uhr, kein Snap)
    recStartAudio = audioCtx.currentTime;
    recStartProj = Math.max(0, recStartAudio - getPlayStartTime());

    clipMain = createRecordingClip(state.armedTrack, recStartProj);
    const inChannels = (recStream.getAudioTracks()[0]?.getSettings?.().channelCount) || 2;
    const sr = audioCtx.sampleRate;
    clipMain.recordPeaks = new RecordingPeaks(recMode === "stereoOne" ? Math.min(2, inChannels) : 1, sr);
    if (recMode === "monoTwo") {
        clipSecond = createRecordingClip(nextTrackAfter(state.armedTrack), recStartProj);
        clipSecond.recordPeaks = new RecordingPeaks(1, sr);
        const id = state.linkCounter++;
        clipMain.linkId = id;
        clipSecond.linkId = id;
    }

    recorder.start(1000);
    setRecordButton(true);
    addTicker(previewTick);
    if (state.metronomeEnabled && !isMetronomeRunning()) startMetronome();
}

export function stopRecording() {
    if (recorder && recorder.state !== "inactive") recorder.stop();
}

export function toggleRecording() {
    if (recorder) stopRecording();
    else startRecording();
}

export function isRecorderActive() {
    return !!recorder;
}

export function initRecorder() {
    $("btnRecord").addEventListener("click", toggleRecording);
    on("transport:stop", stopRecording);
}
