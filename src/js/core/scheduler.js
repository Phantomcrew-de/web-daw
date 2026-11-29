/**
 * Ein einziger requestAnimationFrame-Takt für alle Zeichenvorgänge.
 *
 * Module rufen requestRender() auf; gezeichnet wird höchstens einmal pro Frame.
 * Solange abgespielt/aufgenommen wird, hält ein "Ticker" den Takt am Laufen.
 */
const renderers = [];
const tickers = new Set();
let pending = false;
let running = false;

const raf = (typeof requestAnimationFrame === "function")
    ? requestAnimationFrame
    : (fn) => setTimeout(() => fn(Date.now()), 16);

export function registerRenderer(fn) {
    renderers.push(fn);
}

/** Ticker laufen jeden Frame vor dem Rendern (z. B. Playhead aus der Audio-Uhr). */
export function addTicker(fn) {
    tickers.add(fn);
    requestRender();
}

export function removeTicker(fn) {
    tickers.delete(fn);
}

export function requestRender() {
    if (pending) return;
    pending = true;
    raf(frame);
}

function frame(ts) {
    pending = false;
    if (running) return;
    running = true;
    try {
        for (const t of [...tickers]) {
            try { t(ts); } catch (err) { console.error("[scheduler] ticker", err); }
        }
        for (const r of renderers) {
            try { r(ts); } catch (err) { console.error("[scheduler] renderer", err); }
        }
    } finally {
        running = false;
    }
    if (tickers.size > 0) requestRender();
}
