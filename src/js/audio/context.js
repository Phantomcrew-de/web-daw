/**
 * AudioContext + Master-Bus mit Stereo-Analysern für das Peakmeter.
 */
const Ctx = window.AudioContext || window.webkitAudioContext;

export const audioCtx = new Ctx({ latencyHint: "interactive" });

export const masterGain = audioCtx.createGain();
masterGain.gain.value = 1.0;

export const masterAnalyserL = audioCtx.createAnalyser();
export const masterAnalyserR = audioCtx.createAnalyser();
masterAnalyserL.fftSize = 512;
masterAnalyserR.fftSize = 512;

const masterSplitter = audioCtx.createChannelSplitter(2);
masterGain.connect(audioCtx.destination);
masterGain.connect(masterSplitter);
masterSplitter.connect(masterAnalyserL, 0);
masterSplitter.connect(masterAnalyserR, 1);

/** AudioContext nach Nutzerinteraktion starten (Autoplay-Richtlinien). */
export async function ensureAudioRunning() {
    if (audioCtx.state === "suspended") {
        try { await audioCtx.resume(); } catch (err) { console.warn("AudioContext resume:", err); }
    }
}

/** Mono-Buffer für einen Kanal eines (Stereo-)Buffers. */
export function extractChannel(buffer, ch) {
    const out = audioCtx.createBuffer(1, buffer.length, buffer.sampleRate);
    out.getChannelData(0).set(buffer.getChannelData(Math.min(ch, buffer.numberOfChannels - 1)));
    return out;
}

export function cloneAudioBuffer(buffer) {
    if (!buffer) return null;
    const copy = audioCtx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        copy.getChannelData(ch).set(buffer.getChannelData(ch));
    }
    return copy;
}

/** Ausschnitt [offset, offset+duration) als neuer Buffer. */
export function sliceAudioBuffer(buffer, offsetSec, durationSec) {
    const sr = buffer.sampleRate;
    const start = Math.max(0, Math.floor(offsetSec * sr));
    const len = Math.max(1, Math.min(buffer.length - start, Math.floor(durationSec * sr)));
    const out = audioCtx.createBuffer(buffer.numberOfChannels, len, sr);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        out.getChannelData(ch).set(buffer.getChannelData(ch).subarray(start, start + len));
    }
    return out;
}
