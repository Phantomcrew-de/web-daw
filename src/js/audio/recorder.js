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
import { setMicAnalysers, peakOf } from "./meters.js";
import { nextTrackAfter } from "../tracks/tracks.js";
import { createRecordingClip, finalizeRecordingClip, deleteClipSingle, touchClip, updateClipLabel } from "../clips/clips.js";
import { showLoading, hideLoading, reportError } from "../ui/overlays.js";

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

/* -----------------------------------------------------------
   Eingabegeräte
----------------------------------------------------------- */
let devicesLabelled = false;

export async function populateInputs(requestPermission = false) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    if (requestPermission && !devicesLabelled) {
        try {
            const s = await navigator.mediaDevices.getUserMedia({ audio: true });
            s.getTracks().forEach(t => t.stop());
        } catch (err) {
            console.warn("Mikrofon-Berechtigung verweigert:", err);
        }
    }
    let devices = [];
    try { devices = await navigator.mediaDevices.enumerateDevices(); } catch (_) { return; }
    const inputs = devices.filter(d => d.kind === "audioinput");
    devicesLabelled = inputs.some(d => d.label);
    const sel = $("inputSelect");
    const prev = sel.value || state.selectedInputId;
    sel.replaceChildren();
    inputs.forEach((d, i) => {
        const opt = document.createElement("option");
        opt.value = d.deviceId;
        opt.textContent = d.label || `Input ${i + 1}`;
        sel.appendChild(opt);
    });
    if (!inputs.length) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "Standard-Eingang";
        sel.appendChild(opt);
    }
    if (prev && [...sel.options].some(o => o.value === prev)) sel.value = prev;
    state.selectedInputId = sel.value || null;
}

export function initInputSelect() {
    const sel = $("inputSelect");
    sel.addEventListener("change", () => { state.selectedInputId = sel.value || null; });
    // Gerätenamen erst laden, wenn der Nutzer die Liste öffnen will
    const ask = () => { if (!devicesLabelled) populateInputs(true); };
    sel.addEventListener("pointerdown", ask);
    sel.addEventListener("focus", ask);
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
        navigator.mediaDevices.addEventListener("devicechange", () => populateInputs(false));
    }
    populateInputs(false);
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
    if (!clipMain || !analyserL) return;
    const elapsed = Math.max(0, audioCtx.currentTime - recStartAudio);
    const pL = peakOf(analyserL);
    const pR = peakOf(analyserR);
    const dur = Math.max(0.05, elapsed);

    let levelMain;
    if (recMode === "monoTwo") levelMain = pL;
    else if (recMode === "monoLeft") levelMain = pL;
    else if (recMode === "monoRight") levelMain = pR;
    else levelMain = Math.max(pL, pR);

    clipMain.duration = dur;
    clipMain.recordLevels.pushUntil(elapsed, levelMain);
    touchClip(clipMain);
    if (clipSecond) {
        clipSecond.duration = dur;
        clipSecond.recordLevels.pushUntil(elapsed, pR);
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
    if (!devicesLabelled) populateInputs(false);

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
    if (recMode === "monoTwo") {
        clipSecond = createRecordingClip(nextTrackAfter(state.armedTrack), recStartProj);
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
