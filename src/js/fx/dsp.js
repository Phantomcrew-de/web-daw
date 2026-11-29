/**
 * Reine DSP-Funktionen für Offline-Export und destruktive Effekte.
 * Keine DOM-/WebAudio-Abhängigkeit → in Node testbar.
 *
 * Abgleich mit der Echtzeit-Wiedergabe (audio/playback.js):
 *  - EQ3: 200 Hz Low-Shelf, 1 kHz Peak (Q 1), 4 kHz High-Shelf
 *    (früher Export 120 Hz / 6 kHz → Export klang anders als die Wiedergabe)
 *  - Kompressor: harte Kennlinie (Realtime-Knee auf 0 gesetzt)
 *  - Panorama: Equal-Power wie StereoPannerNode, inkl. Mono-Regel
 *    (früher linear → Mono-Clips im Export 3 dB lauter)
 */

export const EQ3_FREQ = { low: 200, mid: 1000, high: 4000 };
export const REVERB_TAPS = [0.03, 0.05, 0.07, 0.11];
export const REVERB_GAINS = [0.5, 0.35, 0.25, 0.18];

/* -----------------------------------------------------------
   Biquad (RBJ Cookbook) – identisch zu WebAudio BiquadFilterNode
----------------------------------------------------------- */
export function biquadProcessInPlace(x, c) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const { b0, b1, b2, a1, a2 } = c;
    for (let n = 0; n < x.length; n++) {
        const xn = x[n];
        const yn = b0 * xn + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = xn;
        y2 = y1; y1 = yn;
        x[n] = yn;
    }
}

function norm(b0, b1, b2, a0, a1, a2) {
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

export function biquadLowShelf(fs, f0, gainDb) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = 2 * Math.PI * f0 / fs;
    const cos = Math.cos(w0), sin = Math.sin(w0);
    const alpha = sin / 2 * Math.sqrt(2); // S = 1
    const k = 2 * Math.sqrt(A) * alpha;
    return norm(
        A * ((A + 1) - (A - 1) * cos + k),
        2 * A * ((A - 1) - (A + 1) * cos),
        A * ((A + 1) - (A - 1) * cos - k),
        (A + 1) + (A - 1) * cos + k,
        -2 * ((A - 1) + (A + 1) * cos),
        (A + 1) + (A - 1) * cos - k
    );
}

export function biquadHighShelf(fs, f0, gainDb) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = 2 * Math.PI * f0 / fs;
    const cos = Math.cos(w0), sin = Math.sin(w0);
    const alpha = sin / 2 * Math.sqrt(2);
    const k = 2 * Math.sqrt(A) * alpha;
    return norm(
        A * ((A + 1) + (A - 1) * cos + k),
        -2 * A * ((A - 1) + (A + 1) * cos),
        A * ((A + 1) + (A - 1) * cos - k),
        (A + 1) - (A - 1) * cos + k,
        2 * ((A - 1) - (A + 1) * cos),
        (A + 1) - (A - 1) * cos - k
    );
}

export function biquadPeaking(fs, f0, Q, gainDb) {
    const A = Math.pow(10, gainDb / 40);
    const w0 = 2 * Math.PI * f0 / fs;
    const cos = Math.cos(w0), sin = Math.sin(w0);
    const alpha = sin / (2 * Q);
    return norm(1 + alpha * A, -2 * cos, 1 - alpha * A, 1 + alpha / A, -2 * cos, 1 - alpha / A);
}

export function eq3OnArrays(segL, segR, lowDb, midDb, highDb, fs) {
    const bands = [];
    if (Math.abs(lowDb) > 0.001) bands.push(biquadLowShelf(fs, EQ3_FREQ.low, lowDb));
    if (Math.abs(midDb) > 0.001) bands.push(biquadPeaking(fs, EQ3_FREQ.mid, 1.0, midDb));
    if (Math.abs(highDb) > 0.001) bands.push(biquadHighShelf(fs, EQ3_FREQ.high, highDb));
    for (const c of bands) {
        biquadProcessInPlace(segL, c);
        if (segR !== segL) biquadProcessInPlace(segR, c);
    }
}

/* -----------------------------------------------------------
   Echo / Hall / Dynamik
----------------------------------------------------------- */
export function echoOnArrays(dataL, dataR, delayMs, feedback, wet, fs) {
    const len = dataL.length;
    if (!len) return;
    const w = Math.max(0, Math.min(1, wet ?? 0.5));
    const fb = Math.max(0, Math.min(0.99, feedback ?? 0.35));
    const d = Math.max(1, Math.round(((delayMs ?? 250) / 1000) * fs));
    const bufL = new Float32Array(d);
    const bufR = new Float32Array(d);
    const dry = 1 - w;
    let p = 0;
    for (let i = 0; i < len; i++) {
        const xL = dataL[i], xR = dataR[i];
        const oL = bufL[p], oR = bufR[p];
        dataL[i] = xL * dry + oL * w;
        dataR[i] = xR * dry + oR * w;
        bufL[p] = xL + oL * fb;
        bufR[p] = xR + oR * fb;
        if (++p >= d) p = 0;
    }
}

export function reverbOnArrays(dataL, dataR, size, wet, fs) {
    const len = dataL.length;
    if (!len) return;
    const s = Math.max(0, Math.min(1, size ?? 0.5));
    const w = Math.max(0, Math.min(1, wet ?? 0.4));
    const offs = REVERB_TAPS.map(t => Math.round(t * (0.5 + s) * fs));
    const gains = REVERB_GAINS.map(g => g * (0.5 + 0.5 * s));
    const srcL = dataL.slice();
    const srcR = dataR === dataL ? srcL : dataR.slice();
    const dry = 1 - w;
    for (let n = 0; n < len; n++) {
        let accL = 0, accR = 0;
        for (let t = 0; t < offs.length; t++) {
            const idx = n - offs[t];
            if (idx >= 0) { accL += srcL[idx] * gains[t]; accR += srcR[idx] * gains[t]; }
        }
        // Realtime: dry*(1-wet) + wet*(Summe der Taps)
        dataL[n] = srcL[n] * dry + accL * w;
        dataR[n] = srcR[n] * dry + accR * w;
    }
}

function envelopeGain(dataL, dataR, thresholdDb, ratio, attackMs, releaseMs, fs, expander) {
    const len = dataL.length;
    if (!len) return;
    const att = Math.exp(-1 / (fs * Math.max(1, attackMs) / 1000));
    const rel = Math.exp(-1 / (fs * Math.max(1, releaseMs) / 1000));
    const r = Math.max(1, ratio || 1);
    let env = 0;
    for (let i = 0; i < len; i++) {
        const xL = dataL[i], xR = dataR[i];
        const x = Math.sqrt(0.5 * (xL * xL + xR * xR));
        env = x > env ? att * env + (1 - att) * x : rel * env + (1 - rel) * x;
        const lv = 20 * Math.log10(env + 1e-12);
        let g = 1;
        if (!expander && lv > thresholdDb) {
            g = Math.pow(10, ((thresholdDb + (lv - thresholdDb) / r) - lv) / 20);
        } else if (expander && lv < thresholdDb) {
            g = Math.pow(10, ((thresholdDb - (thresholdDb - lv) * r) - lv) / 20);
        }
        dataL[i] = xL * g;
        if (dataR !== dataL) dataR[i] = xR * g;
    }
}

export function compressorOnArrays(l, r, thr, ratio, att, rel, fs) {
    envelopeGain(l, r, thr, ratio, att, rel, fs, false);
}

export function expanderOnArrays(l, r, thr, ratio, att, rel, fs) {
    envelopeGain(l, r, thr, ratio, att, rel, fs, true);
}

/* -----------------------------------------------------------
   Fades, Gain, Panorama
----------------------------------------------------------- */
export function applyFades(segL, segR, fadeIn, fadeOut, fs) {
    const len = segL.length;
    if (!len) return;
    const dur = len / fs;
    const fi = Math.min(len, Math.floor(Math.min(fadeIn || 0, dur / 2) * fs));
    const fo = Math.min(len, Math.floor(Math.min(fadeOut || 0, dur / 2) * fs));
    for (let i = 0; i < fi; i++) {
        const g = i / fi;
        segL[i] *= g;
        if (segR !== segL) segR[i] *= g;
    }
    for (let i = 0; i < fo; i++) {
        const g = 1 - (i + 1) / fo;
        const idx = len - fo + i;
        segL[idx] *= g;
        if (segR !== segL) segR[idx] *= g;
    }
}

/**
 * Equal-Power-Panorama wie StereoPannerNode (WebAudio-Spezifikation).
 * mono = true: Quelle war einkanalig (segL === Quelle, segR wird überschrieben).
 */
export function applyGainAndPan(segL, segR, gain, pan, mono) {
    const len = segL.length;
    const p = Math.max(-1, Math.min(1, pan || 0));
    if (mono) {
        const x = (p + 1) / 2;
        const gL = Math.cos(x * Math.PI / 2) * gain;
        const gR = Math.sin(x * Math.PI / 2) * gain;
        for (let i = 0; i < len; i++) {
            const v = segL[i];
            segL[i] = v * gL;
            segR[i] = v * gR;
        }
        return;
    }
    if (p <= 0) {
        const x = p + 1;
        const gL = Math.cos(x * Math.PI / 2), gR = Math.sin(x * Math.PI / 2);
        for (let i = 0; i < len; i++) {
            const l = segL[i], r = segR[i];
            segL[i] = (l + r * gL) * gain;
            segR[i] = (r * gR) * gain;
        }
    } else {
        const x = p;
        const gL = Math.cos(x * Math.PI / 2), gR = Math.sin(x * Math.PI / 2);
        for (let i = 0; i < len; i++) {
            const l = segL[i], r = segR[i];
            segL[i] = (l * gL) * gain;
            segR[i] = (r + l * gR) * gain;
        }
    }
}

/**
 * Clip-Effekte in der gleichen Reihenfolge wie die Echtzeit-Kette anwenden:
 * EQ3 → Kompressor → Echo → Hall → (Expander, nur Export) → Fades.
 */
export function applyClipFx(clip, segL, segR, fs) {
    if (clip.eq3Enabled) {
        const s = clip.eq3Settings || {};
        eq3OnArrays(segL, segR, s.low || 0, s.mid || 0, s.high || 0, fs);
    }
    if (clip.fxCompressor && clip.fxCompressor.enabled) {
        const f = clip.fxCompressor;
        compressorOnArrays(segL, segR, f.thresholdDb ?? -18, f.ratio ?? 3, f.attackMs ?? 5, f.releaseMs ?? 80, fs);
    }
    if (clip.fxEcho && clip.fxEcho.enabled) {
        const f = clip.fxEcho;
        echoOnArrays(segL, segR, f.delayMs ?? 250, f.feedback ?? 0.35, f.wet ?? 0.5, fs);
    }
    if (clip.fxReverb && clip.fxReverb.enabled) {
        const f = clip.fxReverb;
        reverbOnArrays(segL, segR, f.size ?? 0.5, f.wet ?? 0.4, fs);
    }
    if (clip.fxExpander && clip.fxExpander.enabled) {
        const f = clip.fxExpander;
        expanderOnArrays(segL, segR, f.thresholdDb ?? -40, f.ratio ?? 2, f.attackMs ?? 5, f.releaseMs ?? 100, fs);
    }
    applyFades(segL, segR, clip.fadeIn, clip.fadeOut, fs);
}

/* -----------------------------------------------------------
   Clip-Ausschnitt lesen (mit Resampling)
   Bugfix: Export rechnete Sample-Indizes mit der Projekt-Samplerate, las aber aus
   Buffern mit AudioContext-Rate → bei 96 kHz-Export falsche Tonhöhe/Länge.
----------------------------------------------------------- */
export function readClipSegment(buffer, offsetSec, durationSec, dstRate) {
    const srcRate = buffer.sampleRate;
    const n = Math.max(0, Math.floor(durationSec * dstRate));
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
    const srcLen = buffer.length;
    const segL = new Float32Array(n);
    const segR = new Float32Array(n);

    if (srcRate === dstRate) {
        const s0 = Math.floor(offsetSec * srcRate);
        const avail = Math.max(0, Math.min(n, srcLen - s0));
        segL.set(ch0.subarray(s0, s0 + avail));
        segR.set((ch1 || ch0).subarray(s0, s0 + avail));
    } else {
        const ratio = srcRate / dstRate;
        const base = offsetSec * srcRate;
        for (let i = 0; i < n; i++) {
            const pos = base + i * ratio;
            const i0 = Math.floor(pos);
            if (i0 >= srcLen) break;
            const i1 = Math.min(srcLen - 1, i0 + 1);
            const f = pos - i0;
            segL[i] = ch0[i0] + (ch0[i1] - ch0[i0]) * f;
            const c = ch1 || ch0;
            segR[i] = c[i0] + (c[i1] - c[i0]) * f;
        }
    }
    return { segL, segR, mono: !ch1 };
}

/* -----------------------------------------------------------
   Destruktive Effekte (wirken auf Float32Array)
----------------------------------------------------------- */
export function reverseInPlace(data) {
    for (let i = 0, j = data.length - 1; i < j; i++, j--) {
        const t = data[i]; data[i] = data[j]; data[j] = t;
    }
}

export function invertInPlace(data) {
    for (let i = 0; i < data.length; i++) data[i] = -data[i];
}

export function saturateInPlace(data, drive) {
    const k = Math.max(0.01, drive);
    const norm = Math.tanh(k);
    for (let i = 0; i < data.length; i++) data[i] = Math.tanh(k * data[i]) / norm;
}

export function distortInPlace(data, drive) {
    const k = Math.max(0.01, drive);
    for (let i = 0; i < data.length; i++) data[i] = Math.tanh(k * data[i]);
}

/** Peak eines Bereichs über alle Kanäle */
export function peakOfRange(channels, start, len) {
    let peak = 0;
    for (const d of channels) {
        const end = Math.min(d.length, start + len);
        for (let i = start; i < end; i++) {
            const a = d[i] < 0 ? -d[i] : d[i];
            if (a > peak) peak = a;
        }
    }
    return peak;
}

/* -----------------------------------------------------------
   Time-Stretch (für künftiges BPM-Stretching; derzeit nicht verdrahtet)
----------------------------------------------------------- */
export function stretchVarispeed(input, factor) {
    const outLen = Math.max(1, Math.round(input.length * factor));
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
        const pos = i / factor;
        const i0 = Math.floor(pos);
        const i1 = Math.min(i0 + 1, input.length - 1);
        const f = pos - i0;
        out[i] = (input[i0] || 0) * (1 - f) + (input[i1] || 0) * f;
    }
    return out;
}
