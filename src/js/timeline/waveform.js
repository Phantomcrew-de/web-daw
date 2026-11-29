/**
 * Zeichnet den sichtbaren Ausschnitt einer Clip-Waveform in ein Canvas,
 * das nie breiter als der Viewport (+ Rand) ist.
 */
import { getPeaks, peakRange } from "./peaks.js";

const BG = "#1D3A69";
const FG = "#FF5050";
const tmp = { min: 0, max: 0 };

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} clip                 Clip-Objekt (buffer, offset, duration, recordLevels)
 * @param {number} visStartTime         Clip-relative Zeit (s) am linken Canvas-Rand
 * @param {number} cssWidth             Breite in CSS-px
 * @param {number} cssHeight            Höhe in CSS-px
 * @param {number} ppsValue             Pixel pro Sekunde
 * @param {number} dpr                  devicePixelRatio
 */
export function drawClipWave(canvas, clip, visStartTime, cssWidth, cssHeight, ppsValue, dpr) {
    const w = Math.max(1, Math.round(cssWidth * dpr));
    const h = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = FG;

    const secPerCol = 1 / (ppsValue * dpr);

    if (clip.recordLevels) {
        drawRecording(ctx, clip, visStartTime, secPerCol, w, h);
        return;
    }
    if (!clip.buffer) return;

    const p = getPeaks(clip.buffer);
    if (!p) return;
    const sr = p.sampleRate;
    const spp = secPerCol * sr;              // Samples pro Gerätepixel
    const clipS0 = clip.offset * sr;         // Clip-Grenzen im Buffer
    const clipS1 = Math.min(p.length, (clip.offset + clip.duration) * sr);
    const baseS = clipS0 + visStartTime * sr;

    if (p.channels < 2) {
        const mid = h / 2;
        for (let c = 0; c < w; c++) {
            let s0 = baseS + c * spp;
            let s1 = s0 + spp;
            if (s1 <= clipS0 || s0 >= clipS1) continue;
            if (s0 < clipS0) s0 = clipS0;
            if (s1 > clipS1) s1 = clipS1;
            if (!peakRange(p, 0, s0, s1, spp, tmp)) continue;
            const y0 = mid + tmp.min * mid;
            const y1 = mid + tmp.max * mid;
            ctx.fillRect(c, Math.floor(y0), 1, Math.max(1, Math.ceil(y1 - y0)));
        }
    } else {
        // Stereo: L oben, R unten (wie bisher)
        const midTop = h * 0.25;
        const midBottom = h * 0.75;
        const amp = h * 0.22;
        for (let c = 0; c < w; c++) {
            let s0 = baseS + c * spp;
            let s1 = s0 + spp;
            if (s1 <= clipS0 || s0 >= clipS1) continue;
            if (s0 < clipS0) s0 = clipS0;
            if (s1 > clipS1) s1 = clipS1;
            if (peakRange(p, 0, s0, s1, spp, tmp)) {
                const y0 = midTop + tmp.min * amp;
                const y1 = midTop + tmp.max * amp;
                ctx.fillRect(c, Math.floor(y0), 1, Math.max(1, Math.ceil(y1 - y0)));
            }
            if (peakRange(p, 1, s0, s1, spp, tmp)) {
                const y0 = midBottom + tmp.min * amp;
                const y1 = midBottom + tmp.max * amp;
                ctx.fillRect(c, Math.floor(y0), 1, Math.max(1, Math.ceil(y1 - y0)));
            }
        }
    }
}

function drawRecording(ctx, clip, visStartTime, secPerCol, w, h) {
    const lv = clip.recordLevels;
    const mid = h / 2;
    for (let c = 0; c < w; c++) {
        const t0 = visStartTime + c * secPerCol;
        if (t0 > clip.duration) break;
        const level = lv.maxIn(t0, t0 + secPerCol);
        if (level < 0) continue;
        const hh = Math.max(0.5, level * mid);
        ctx.fillRect(c, Math.floor(mid - hh), 1, Math.max(1, Math.ceil(hh * 2)));
    }
}
