/**
 * Master- und Spur-Peakmeter.
 * Puffer werden einmalig angelegt (früher: neue Arrays in jedem Frame → GC-Ruckler).
 * Im Leerlauf wird nicht gemessen.
 */
import { state } from "../core/state.js";
import { $ } from "../core/dom.js";
import { masterAnalyserL, masterAnalyserR } from "./context.js";
import { registerRenderer } from "../core/scheduler.js";

const buffers = new WeakMap();
let micL = null;
let micR = null;
let idleCleared = false;

function bufFor(analyser) {
    let b = buffers.get(analyser);
    if (!b || b.length !== analyser.fftSize) {
        b = new Float32Array(analyser.fftSize);
        buffers.set(analyser, b);
    }
    return b;
}

export function peakOf(analyser) {
    const d = bufFor(analyser);
    analyser.getFloatTimeDomainData(d);
    let m = 0;
    for (let i = 0; i < d.length; i++) {
        const a = d[i] < 0 ? -d[i] : d[i];
        if (a > m) m = a;
    }
    return m > 1 ? 1 : m;
}

/**
 * Anzeige in dBFS (−60 … 0 dB → 0 … 100 %). Früher wurde der lineare Peak ×3
 * angezeigt – dadurch stand das Meter schon bei −9,5 dBFS am Anschlag.
 */
export function meterValue(peak) {
    if (!(peak > 0)) return 0;
    const db = 20 * Math.log10(peak);
    return Math.max(0, Math.min(1, (db + 60) / 60));
}

export function setMicAnalysers(l, r) {
    micL = l;
    micR = r;
}

/** Breite per transform (läuft auf dem Grafikchip, kein Layout) */
function setFill(node, v) {
    if (!node) return;
    const q = Math.round(v * 200) / 200;
    if (node.__v !== q) {
        node.__v = q;
        node.style.transform = `scaleX(${q})`;
    }
}

function update() {
    const active = state.isPlaying || state.isRecording;
    if (active) {
        idleCleared = false;
        let pL, pR;
        if (state.isRecording && micL && micR) {
            pL = peakOf(micL);
            pR = peakOf(micR);
        } else {
            pL = peakOf(masterAnalyserL);
            pR = peakOf(masterAnalyserR);
        }
        setFill($("peakFillL"), meterValue(pL));
        setFill($("peakFillR"), meterValue(pR));
        for (const t of state.tracks) {
            setFill(t.peakFillL, meterValue(peakOf(t.analyserL)));
            setFill(t.peakFillR, meterValue(peakOf(t.analyserR)));
        }
    } else if (!idleCleared) {
        idleCleared = true;
        setFill($("peakFillL"), 0);
        setFill($("peakFillR"), 0);
        for (const t of state.tracks) { setFill(t.peakFillL, 0); setFill(t.peakFillR, 0); }
    }
}

/** Meter laufen im gemeinsamen Frame-Takt (core/scheduler), nicht in einer eigenen rAF-Schleife. */
export function initMeters() {
    registerRenderer(update);
}
