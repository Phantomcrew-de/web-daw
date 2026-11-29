/**
 * Beat-Grid: Schrittweiten und Quantisierung (rein zeitbasiert, kein Pixel-Snap).
 */
import { state } from "../core/state.js";

const SUBDIVISIONS = { "1bar": 1, "1/2": 2, "1/4": 4, "1/8": 8, "1/16": 16 };

export function gridSubdivisions(resolution = state.gridResolution) {
    return SUBDIVISIONS[resolution] || 4;
}

export function getGridStepSeconds(bpm = state.bpm, resolution = state.gridResolution) {
    if (!bpm || resolution === "off" || !SUBDIVISIONS[resolution]) return null;
    const bar = (60 / bpm) * 4; // 4/4-Takt
    return bar / SUBDIVISIONS[resolution];
}

export function quantizeToGrid(t) {
    // Während der Aufnahme kein Snap, damit kein Versatz zur laufenden Aufnahme entsteht
    if (state.isRecording) return t;
    const step = getGridStepSeconds();
    if (!step) return t;
    return Math.round(t / step) * step;
}

export function snap(t) {
    return state.snapToGrid ? quantizeToGrid(t) : t;
}

/**
 * Liefert die zu zeichnenden Grid-Linien für ein Zeitfenster.
 * Positionen werden für jede Linie exakt aus k * step berechnet → kein Aufsummieren von
 * Rundungsfehlern, das Grid stimmt auch nach Stunden noch exakt.
 * Bei sehr dichtem Raster werden Linien ausgedünnt (kein Moiré, kein Rechenaufwand).
 *
 * @returns {{x:number, bar:boolean}[]} x in View-Koordinaten
 */
export function computeGridLines(t0, t1, ppsValue, scrollX, minSpacingPx = 4) {
    const step = getGridStepSeconds();
    if (!step) return [];
    const subdiv = gridSubdivisions();
    const stepPx = step * ppsValue;
    const barPx = stepPx * subdiv;

    let every = 1;          // jede k-te Linie zeichnen
    let barsOnly = false;
    if (stepPx < minSpacingPx) {
        barsOnly = true;
        every = subdiv;
        if (barPx < minSpacingPx) {
            // auf Zweierpotenzen von Takten ausdünnen
            const factor = Math.pow(2, Math.ceil(Math.log2(minSpacingPx / barPx)));
            every = subdiv * factor;
        }
    }

    const kStart = Math.max(0, Math.floor(t0 / step / every) * every);
    const kEnd = Math.ceil(t1 / step);
    const lines = [];
    // Sicherheitslimit gegen Endlosschleifen
    const maxLines = 20000;
    for (let k = kStart; k <= kEnd && lines.length < maxLines; k += every) {
        const x = k * step * ppsValue - scrollX;
        lines.push({ x, bar: barsOnly || (k % subdiv === 0) });
    }
    return lines;
}
