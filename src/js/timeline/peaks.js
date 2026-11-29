/**
 * Peak-Mipmaps für Waveforms.
 *
 * Problem vorher: drawClipWaveform() lief bei JEDEM Zoom/Trim/Split über alle Samples
 * des Clips (1 h Stereo @ 48 kHz = 345 Mio. Samples) und zeichnete in bis zu 360
 * Canvas-Kacheln à 4000 px → Ruckeln, Speicherüberlauf, leere Waveforms.
 *
 * Jetzt: Einmalig (zeitgeteilt im Hintergrund) Min/Max pro 64 Samples berechnen und
 * daraus Stufen mit Faktor 4 ableiten (64, 256, 1024, … Samples pro Bucket).
 * Beim Zeichnen wird die passende Stufe gewählt – der Aufwand hängt nur noch von der
 * Bildschirmbreite ab, nicht mehr von der Aufnahmelänge.
 * Speicherbedarf: Int8 pro Wert ≈ 7 MB pro Kanal und Stunde (alle Stufen) –
 * verglichen mit 690 MB Audiodaten pro Kanal und Stunde vernachlässigbar.
 */
import { requestRender } from "../core/scheduler.js";

export const PEAK_BASE = 64;
const FACTOR = 4;
const MAX_LEVELS = 9;
const SLICE_BUDGET_MS = 12;

const cache = new WeakMap();
const queue = [];
let working = false;
let version = 0;

/** Wird bei jedem Fortschritt erhöht → Renderer erkennt, dass neu gezeichnet werden muss. */
export function peaksVersion() {
    return version;
}

class PeakData {
    constructor(buffer) {
        this.buffer = buffer;
        this.sampleRate = buffer.sampleRate;
        this.length = buffer.length;
        this.channels = Math.min(2, buffer.numberOfChannels);
        this.levels = [];
        let size = PEAK_BASE;
        for (let i = 0; i < MAX_LEVELS; i++) {
            const count = Math.ceil(this.length / size);
            const min = [], max = [];
            for (let ch = 0; ch < this.channels; ch++) {
                min.push(new Int8Array(count));
                max.push(new Int8Array(count));
            }
            this.levels.push({ size, count, min, max });
            if (count <= 1) break;
            size *= FACTOR;
        }
        this.computed = 0; // bis zu diesem Sample ist Level 0 fertig
        this.done = this.length === 0;
        this.cancelled = false;
    }
}

function q(v) {
    // Float [-1,1] → Int8 (gerundet nach außen, damit leise Signale nicht verschwinden)
    const n = v * 127;
    return n > 127 ? 127 : (n < -127 ? -127 : (n < 0 ? Math.floor(n) : Math.ceil(n)));
}

/** Level-0-Buckets [b0, b1) berechnen und höhere Stufen inkrementell nachziehen. */
function computeRange(p, b0, b1) {
    const l0 = p.levels[0];
    const size = l0.size;
    for (let ch = 0; ch < p.channels; ch++) {
        const data = p.buffer.getChannelData(ch);
        const mins = l0.min[ch], maxs = l0.max[ch];
        for (let b = b0; b < b1; b++) {
            let lo = 1, hi = -1;
            const s0 = b * size;
            const s1 = Math.min(p.length, s0 + size);
            for (let i = s0; i < s1; i++) {
                const v = data[i];
                if (v < lo) lo = v;
                if (v > hi) hi = v;
            }
            if (s1 <= s0) { lo = 0; hi = 0; }
            mins[b] = q(lo);
            maxs[b] = q(hi);
        }
    }
    updateLevels(p, b0, b1);
}

/** Höhere Stufen für geänderte Level-0-Buckets [b0, b1) nachziehen. */
function updateLevels(p, b0, b1) {
    let lb0 = b0, lb1 = b1;
    for (let li = 1; li < p.levels.length; li++) {
        const prev = p.levels[li - 1];
        const cur = p.levels[li];
        const j0 = Math.floor(lb0 / FACTOR);
        const j1 = Math.min(cur.count, Math.ceil(lb1 / FACTOR));
        for (let ch = 0; ch < p.channels; ch++) {
            const pmin = prev.min[ch], pmax = prev.max[ch];
            const cmin = cur.min[ch], cmax = cur.max[ch];
            for (let j = j0; j < j1; j++) {
                let lo = 127, hi = -127;
                const k0 = j * FACTOR;
                const k1 = Math.min(prev.count, k0 + FACTOR);
                for (let k = k0; k < k1; k++) {
                    if (pmin[k] < lo) lo = pmin[k];
                    if (pmax[k] > hi) hi = pmax[k];
                }
                cmin[j] = lo;
                cmax[j] = hi;
            }
        }
        lb0 = j0; lb1 = j1;
    }
}

function now() {
    return (typeof performance !== "undefined") ? performance.now() : Date.now();
}

function pump() {
    if (working) return;
    working = true;
    const step = () => {
        const t0 = now();
        while (queue.length && now() - t0 < SLICE_BUDGET_MS) {
            const p = queue[0];
            if (p.cancelled || p.done) { queue.shift(); continue; }
            const l0 = p.levels[0];
            const b0 = Math.floor(p.computed / l0.size);
            // ca. 256 k Samples je Teilschritt
            const b1 = Math.min(l0.count, b0 + 4096);
            computeRange(p, b0, b1);
            p.computed = Math.min(p.length, b1 * l0.size);
            if (b1 >= l0.count) {
                p.done = true;
                queue.shift();
            }
        }
        version++;
        requestRender();
        if (queue.length) {
            setTimeout(step, 0);
        } else {
            working = false;
        }
    };
    setTimeout(step, 0);
}

/** Peaks zu einem AudioBuffer holen (startet bei Bedarf die Berechnung). */
export function getPeaks(buffer) {
    if (!buffer) return null;
    let p = cache.get(buffer);
    if (!p) {
        p = new PeakData(buffer);
        cache.set(buffer, p);
        if (!p.done) {
            queue.push(p);
            pump();
        }
    }
    return p;
}

/** Synchron vollständig berechnen (für Tests / kleine Buffer). */
export function computePeaksSync(buffer) {
    const p = getPeaks(buffer);
    if (!p.done) {
        computeRange(p, Math.floor(p.computed / PEAK_BASE), p.levels[0].count);
        p.computed = p.length;
        p.done = true;
        const idx = queue.indexOf(p);
        if (idx >= 0) queue.splice(idx, 1);
    }
    return p;
}

/** Nach destruktiver Bearbeitung (Reverse, Phase, …) Cache verwerfen. */
export function invalidatePeaks(buffer) {
    const p = cache.get(buffer);
    if (p) p.cancelled = true;
    cache.delete(buffer);
    version++;
    requestRender();
}

export function isPeaksPending() {
    return queue.length > 0;
}

/**
 * Min/Max (als Float −1..1) für einen Sample-Bereich [s0, s1) eines Kanals.
 * Nutzt die gröbste Stufe, deren Bucket-Größe ≤ spp ist.
 * Gibt null zurück, wenn der Bereich noch nicht berechnet wurde.
 */
export function peakRange(p, ch, s0, s1, spp, out) {
    if (s1 <= s0) return null;
    if (s0 >= p.computed) return null;
    if (s1 > p.computed) s1 = p.computed;
    ch = Math.min(ch, p.channels - 1);

    if (spp < PEAK_BASE && p.buffer) {
        // Sehr nah herangezoomt: direkt die Samples lesen
        const data = p.buffer.getChannelData(ch);
        let lo = 1, hi = -1;
        const i0 = Math.max(0, Math.floor(s0));
        const i1 = Math.min(p.length, Math.max(i0 + 1, Math.ceil(s1)));
        for (let i = i0; i < i1; i++) {
            const v = data[i];
            if (v < lo) lo = v;
            if (v > hi) hi = v;
        }
        if (i1 <= i0) return null;
        out.min = lo; out.max = hi;
        return out;
    }

    let li = 0;
    while (li + 1 < p.levels.length && p.levels[li + 1].size <= spp) li++;
    const lv = p.levels[li];
    const b0 = Math.max(0, Math.floor(s0 / lv.size));
    const b1 = Math.min(lv.count, Math.max(b0 + 1, Math.ceil(s1 / lv.size)));
    const mins = lv.min[ch], maxs = lv.max[ch];
    let lo = 127, hi = -127;
    for (let b = b0; b < b1; b++) {
        if (mins[b] < lo) lo = mins[b];
        if (maxs[b] > hi) hi = maxs[b];
    }
    out.min = lo / 127;
    out.max = hi / 127;
    return out;
}

/* -----------------------------------------------------------
   Aufnahme-Vorschau: wachsende Peak-Mipmap in exakt derselben Struktur wie
   PeakData. Die Werte kommen sampleweise aus einem AudioWorklet (Min/Max je 64 Samples),
   dadurch sieht die Vorschau schon während der Aufnahme aus wie die fertige Waveform.
   (Früher: ein Pegelwert pro Bildschirm-Frame, symmetrisch gezeichnet, nach 5000 Werten gekürzt.)
----------------------------------------------------------- */
export class RecordingPeaks {
    constructor(channels, sampleRate) {
        this.buffer = null;
        this.sampleRate = sampleRate;
        this.channels = Math.max(1, Math.min(2, channels));
        this.length = 0;
        this.computed = 0;
        this.done = false;
        this.levels = [];
        let size = PEAK_BASE;
        for (let i = 0; i < MAX_LEVELS; i++) {
            this.levels.push({ size, count: 0, cap: 0, min: [], max: [] });
            size *= FACTOR;
        }
        this._ensure(Math.ceil(sampleRate * 60 / PEAK_BASE)); // Start: 1 Minute
    }

    _ensure(buckets0) {
        let need = buckets0;
        for (const lv of this.levels) {
            if (need > lv.cap) {
                let cap = Math.max(16, lv.cap);
                while (cap < need) cap *= 2;
                for (let ch = 0; ch < this.channels; ch++) {
                    const mn = new Int8Array(cap), mx = new Int8Array(cap);
                    if (lv.min[ch]) { mn.set(lv.min[ch]); mx.set(lv.max[ch]); }
                    lv.min[ch] = mn; lv.max[ch] = mx;
                }
                lv.cap = cap;
            }
            need = Math.ceil(need / FACTOR);
        }
    }

    /**
     * Neue Level-0-Buckets anhängen.
     * @param {Float32Array[]} mins  je Kanal n Werte
     * @param {Float32Array[]} maxs  je Kanal n Werte
     * @param {number} n
     */
    append(mins, maxs, n) {
        if (n <= 0) return;
        const l0 = this.levels[0];
        const b0 = l0.count;
        const b1 = b0 + n;
        this._ensure(b1);
        for (let ch = 0; ch < this.channels; ch++) {
            const srcMin = mins[Math.min(ch, mins.length - 1)];
            const srcMax = maxs[Math.min(ch, maxs.length - 1)];
            const dMin = l0.min[ch], dMax = l0.max[ch];
            for (let i = 0; i < n; i++) {
                dMin[b0 + i] = q(srcMin[i]);
                dMax[b0 + i] = q(srcMax[i]);
            }
        }
        let c = b1;
        for (const lv of this.levels) { lv.count = c; c = Math.ceil(c / FACTOR); }
        updateLevels(this, b0, b1);
        this.length = b1 * PEAK_BASE;
        this.computed = this.length;
    }
}
