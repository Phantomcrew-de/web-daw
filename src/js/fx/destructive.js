/**
 * Destruktive Clip-Effekte (Reverse, Phase, Saturation, Distortion, Normalisieren).
 *
 * Bugfixes gegenüber der alten Version:
 *  - Es wird nur der Clip-Ausschnitt bearbeitet, nicht der ganze Quell-Buffer
 *    (vorher: Reverse eines getrimmten Clips zeigte plötzlich eine andere Stelle).
 *  - Geteilte Buffer (nach Split/Duplizieren) werden nicht mehr mitverändert.
 *  - Undo funktioniert, weil ein neuer Buffer entsteht (vorher in-place → nicht rückgängig).
 */
import { state } from "../core/state.js";
import { pushUndoState } from "../core/undo.js";
import { sliceAudioBuffer } from "../audio/context.js";
import { touchClip, updateClipLabel } from "../clips/clips.js";
import { restartPlaybackFromCurrentPosition } from "../audio/playback.js";
import { reverseInPlace, invertInPlace, saturateInPlace, distortInPlace, peakOfRange } from "./dsp.js";

function processClipRegion(clip, fn) {
    if (!clip || !clip.buffer) return;
    const buf = sliceAudioBuffer(clip.buffer, clip.offset, clip.duration);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) fn(buf.getChannelData(ch), ch);
    clip.buffer = buf;
    clip.offset = 0;
    clip.duration = buf.duration;
    updateClipLabel(clip);
    touchClip(clip);
}

function applyTo(clips, fn) {
    if (!clips.length) return;
    pushUndoState();
    clips.forEach(c => processClipRegion(c, fn));
    if (state.isPlaying) restartPlaybackFromCurrentPosition();
}

export function fxReverse(clips) { applyTo(clips, d => reverseInPlace(d)); }
export function fxPhaseInvert(clips) { applyTo(clips, d => invertInPlace(d)); }
export function fxSaturation(clips, drive) { applyTo(clips, d => saturateInPlace(d, drive)); }
export function fxDistortion(clips, drive) { applyTo(clips, d => distortInPlace(d, drive)); }

export function normalizeClips(clips, targetDb) {
    const valid = clips.filter(c => c && c.buffer);
    if (!valid.length) return;
    pushUndoState();
    const target = Math.pow(10, targetDb / 20);
    valid.forEach(clip => {
        const sr = clip.buffer.sampleRate;
        const start = Math.floor(clip.offset * sr);
        const len = Math.floor(clip.duration * sr);
        const chans = [];
        for (let ch = 0; ch < clip.buffer.numberOfChannels; ch++) chans.push(clip.buffer.getChannelData(ch));
        const peak = peakOfRange(chans, start, len);
        if (peak < 1e-5) return;
        const gain = target / peak;
        processClipRegion(clip, d => { for (let i = 0; i < d.length; i++) d[i] *= gain; });
    });
    if (state.isPlaying) restartPlaybackFromCurrentPosition();
}
