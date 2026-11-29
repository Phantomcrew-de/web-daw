/**
 * Export: Stereo-Mix (WAV/MP3), Stems (ZIP), Einzelclip, Marker-EDL.
 */
import { state } from "../core/state.js";
import { getDateStamp, safeFileName, yieldToUi } from "../core/utils.js";
import { saveBlob } from "../core/platform.js";
import { readClipSegment, applyClipFx, applyGainAndPan, applyFades } from "../fx/dsp.js";
import { encodeWav } from "./wav.js";
import { buildEdl } from "../markers/edl.js";
import { getProjectEndTime, prunePhantomClips } from "../clips/clips.js";
import { showLoading, setLoadingFraction, hideLoading, setExportProgress, reportError, userError } from "../ui/overlays.js";

function projectFileBase() {
    return safeFileName(state.projectName);
}

function trackPan(track) {
    return track.panNode ? track.panNode.pan.value : 0;
}

function requireEndTime() {
    const end = getProjectEndTime();
    if (end <= 0) throw userError("Kein Clip im Projekt – nichts zu exportieren.");
    return end;
}

function audibleTracks() {
    const solo = state.tracks.some(t => t.solo);
    return state.tracks.filter(t => !t.muted && (!solo || t.solo));
}

/** Mix offline berechnen (gleiche FX-Kette wie die Wiedergabe). */
async function renderMix(rate, onProgress) {
    prunePhantomClips();
    const end = requireEndTime();
    const length = Math.ceil(end * rate);
    const mixL = new Float32Array(length);
    const mixR = new Float32Array(length);
    const jobs = [];
    audibleTracks().forEach(t => t.clips.forEach(c => { if (c.buffer && !c.muted) jobs.push([t, c]); }));

    for (let j = 0; j < jobs.length; j++) {
        const [track, clip] = jobs[j];
        const { segL, segR, mono } = readClipSegment(clip.buffer, clip.offset, clip.duration, rate);
        applyClipFx(clip, segL, segR, rate);
        applyGainAndPan(segL, segR, track.volumeValue, trackPan(track), mono);
        const start = Math.floor(clip.start * rate);
        const n = Math.min(segL.length, length - start);
        for (let i = 0; i < n; i++) {
            mixL[start + i] += segL[i];
            mixR[start + i] += segR[i];
        }
        if (onProgress) onProgress((j + 1) / jobs.length);
        await yieldToUi();
    }
    return [mixL, mixR];
}

export async function exportMixdownWav() {
    try {
        showLoading("Mixdown wird berechnet …", 100, 0, true);
        const rate = state.projectSampleRate;
        const mix = await renderMix(rate, f => setLoadingFraction(f * 0.6, "Mixdown wird berechnet …"));
        const blob = await encodeWav(mix, rate, f => setLoadingFraction(0.6 + f * 0.4, "WAV wird geschrieben …"));
        await saveBlob(blob, `${projectFileBase()}_mixdown_${getDateStamp()}.wav`);
    } catch (err) {
        reportError("WAV-Export fehlgeschlagen.", err);
    } finally {
        hideLoading();
    }
}

/* -----------------------------------------------------------
   MP3 (lame.js) – zeitgeteilt.
   Vorher: setTimeout(0) nach jedem 1152-Sample-Frame. Browser drosseln verschachtelte
   Timeouts auf ≥ 4 ms → 1 h Audio brauchte allein durch Wartezeit > 10 Minuten.
----------------------------------------------------------- */
function encodeMp3(left, right, rate, kbps, onProgress) {
    return new Promise((resolve, reject) => {
        const Mp3Encoder = (window.lamejs && window.lamejs.Mp3Encoder) || window.Mp3Encoder;
        if (!Mp3Encoder) { reject(userError("MP3-Encoder (lame.js) ist nicht geladen.")); return; }
        if (![32000, 44100, 48000].includes(rate)) {
            reject(userError("MP3 unterstützt nur 32 / 44,1 / 48 kHz. Bitte in den Einstellungen eine passende Samplerate wählen."));
            return;
        }
        const enc = new Mp3Encoder(2, rate, kbps || 192);
        const block = 1152;
        const lBuf = new Int16Array(block);
        const rBuf = new Int16Array(block);
        const out = [];
        const total = left.length;
        let i = 0;
        const conv = (dst, src, off, n) => {
            for (let k = 0; k < n; k++) {
                let s = src[off + k];
                s = s > 1 ? 1 : (s < -1 ? -1 : s);
                dst[k] = s < 0 ? s * 0x8000 : s * 0x7FFF;
            }
            for (let k = n; k < block; k++) dst[k] = 0;
        };
        const step = () => {
            try {
                const t0 = performance.now();
                while (i < total && performance.now() - t0 < 30) {
                    const n = Math.min(block, total - i);
                    conv(lBuf, left, i, n);
                    conv(rBuf, right, i, n);
                    const chunk = enc.encodeBuffer(n === block ? lBuf : lBuf.subarray(0, n), n === block ? rBuf : rBuf.subarray(0, n));
                    if (chunk.length) out.push(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.length).slice());
                    i += n;
                }
                if (onProgress) onProgress(total ? i / total : 1);
                if (i < total) { setTimeout(step, 0); return; }
                const last = enc.flush();
                if (last.length) out.push(new Uint8Array(last.buffer, last.byteOffset, last.length).slice());
                resolve(new Blob(out, { type: "audio/mpeg" }));
            } catch (err) {
                reject(err);
            }
        };
        step();
    });
}

export async function exportMixdownMp3() {
    try {
        if (!(window.lamejs && window.lamejs.Mp3Encoder) && !window.Mp3Encoder) throw userError("MP3-Encoder (lame.js) ist nicht geladen.");
        const rate = [32000, 44100, 48000].includes(state.projectSampleRate) ? state.projectSampleRate : 48000;
        setExportProgress(true, 0, "Mixdown wird berechnet …");
        const [l, r] = await renderMix(rate, f => setExportProgress(true, Math.round(f * 30), "Mixdown wird berechnet …"));
        const blob = await encodeMp3(l, r, rate, state.mp3Bitrate, f => {
            const p = 30 + Math.round(f * 70);
            setExportProgress(true, p, `MP3-Export… ${p}%`);
        });
        await saveBlob(blob, `${projectFileBase()}_mixdown_${getDateStamp()}.mp3`);
    } catch (err) {
        reportError("MP3-Export fehlgeschlagen.", err);
    } finally {
        setExportProgress(false);
    }
}

/* -----------------------------------------------------------
   Stems
----------------------------------------------------------- */
export async function exportStemsWavZip() {
    try {
        if (typeof window.JSZip === "undefined") throw userError("JSZip konnte nicht geladen werden.");
        prunePhantomClips();
        requireEndTime();
        const rate = state.projectSampleRate;
        const mode = state.stemMode;
        const zip = new window.JSZip();
        const tracks = state.tracks.filter(t => !t.muted && t.clips.some(c => c.buffer && !c.muted));
        showLoading("Exportiere Stems …", tracks.length || 1, 0);

        for (let ti = 0; ti < tracks.length; ti++) {
            const track = tracks[ti];
            let endT = 0;
            track.clips.forEach(c => { if (c.buffer && !c.muted) endT = Math.max(endT, c.start + c.duration); });
            const length = Math.ceil(endT * rate);
            const monoOut = mode === "rawmonoL" || mode === "rawmonoR";
            const chL = new Float32Array(length);
            const chR = monoOut ? null : new Float32Array(length);

            for (const clip of track.clips) {
                if (!clip.buffer || clip.muted) continue;
                const { segL, segR, mono } = readClipSegment(clip.buffer, clip.offset, clip.duration, rate);
                if (mode === "rawmonoR") segL.set(segR);
                else if (mode === "volpan") {
                    applyFades(segL, segR, clip.fadeIn, clip.fadeOut, rate);
                    applyGainAndPan(segL, segR, track.volumeValue, trackPan(track), mono);
                } else if (mode === "full") {
                    applyClipFx(clip, segL, segR, rate);
                    applyGainAndPan(segL, segR, track.volumeValue, trackPan(track), mono);
                }
                const start = Math.floor(clip.start * rate);
                const n = Math.min(segL.length, length - start);
                for (let i = 0; i < n; i++) {
                    chL[start + i] += segL[i];
                    if (chR) chR[start + i] += segR[i];
                }
                await yieldToUi();
            }
            const wav = await encodeWav(chR ? [chL, chR] : [chL], rate);
            const idx = state.tracks.indexOf(track) + 1;
            zip.file(`track_${idx}_${safeFileName(track.name, "track" + idx)}.wav`, wav);
            setLoadingFraction((ti + 1) / tracks.length, "Exportiere Stems …");
        }
        const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
        await saveBlob(blob, `${projectFileBase()}_stems_${getDateStamp()}.zip`);
    } catch (err) {
        reportError("Stem-Export fehlgeschlagen.", err);
    } finally {
        hideLoading();
    }
}

/* -----------------------------------------------------------
   Einzelner Clip
----------------------------------------------------------- */
export async function downloadClipWav(clip) {
    if (!clip || !clip.buffer) return;
    try {
        showLoading("Clip wird exportiert …");
        const rate = clip.buffer.sampleRate;
        const { segL, segR, mono } = readClipSegment(clip.buffer, clip.offset, clip.duration, rate);
        applyClipFx(clip, segL, segR, rate);
        let channels;
        if (mono) {
            const g = clip.track.volumeValue;
            for (let i = 0; i < segL.length; i++) segL[i] *= g;
            channels = [segL];
        } else {
            applyGainAndPan(segL, segR, clip.track.volumeValue, trackPan(clip.track), false);
            channels = [segL, segR];
        }
        const blob = await encodeWav(channels, rate);
        const idx = state.tracks.indexOf(clip.track) + 1;
        await saveBlob(blob, `${safeFileName(clip.track.name, "Spur")}_clip_${idx}_${getDateStamp()}.wav`);
    } catch (err) {
        reportError("Clip-Export fehlgeschlagen.", err);
    } finally {
        hideLoading();
    }
}

/* -----------------------------------------------------------
   Marker-EDL
----------------------------------------------------------- */
export async function exportMarkersAsEdl(fps) {
    if (!state.markers.length) {
        alert("Es sind keine Marker in der Timeline vorhanden.");
        return;
    }
    const text = buildEdl(state.markers, fps, state.projectName);
    await saveBlob(new Blob([text], { type: "text/plain" }), `${projectFileBase()}_markers_${getDateStamp()}.edl`);
}
