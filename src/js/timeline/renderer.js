/**
 * Renderer der virtualisierten Timeline.
 *
 * Pro Frame (nur wenn nötig):
 *  1. Zeitlineal (Canvas, Viewport-breit)
 *  2. Beat-Grid (Canvas, Viewport-breit, exakt aus k·step berechnet)
 *  3. Clips: nur sichtbare Clips werden angezeigt; ihr DOM-Rechteck wird auf den
 *     sichtbaren Bereich (+Rand) beschnitten, die Waveform nur für diesen Ausschnitt gezeichnet
 *  4. Marker, Playhead, Timecode, Scrollbar
 *
 * Dadurch sind Rechenaufwand und Speicher unabhängig von Projekt-/Aufnahmelänge.
 */
import { state, RULER_HEIGHT } from "../core/state.js";
import { $ } from "../core/dom.js";
import { formatTime, formatRulerTime } from "../core/utils.js";
import { registerRenderer, requestRender } from "../core/scheduler.js";
import { pps, timeToViewX, contentWidth, maxScrollX, setScrollX, updateViewportWidth } from "./view.js";
import { computeGridLines } from "./grid.js";
import { drawClipWave } from "./waveform.js";
import { peaksVersion } from "./peaks.js";
import { lanesContentHeight } from "./layout.js";
import { renderMarkers } from "../markers/markers.js";

const PAD = 200;              // so weit ragen beschnittene Clips über den Rand hinaus
const WIN_STEP = 512;         // Raster für Clip-Ausschnitte (Inhalts-px) → seltener neu zeichnen
const CANVAS_STEP = 256;      // Canvas-Breiten in Stufen → weniger Neuallokation
const WAVE_HEIGHT = 70;
const HANDLE_W = 16;

let lastRulerKey = "";
let lastGridKey = "";
let lastTimecode = "";

function dpr() {
    return Math.min(2, Math.max(1, window.devicePixelRatio || 1));
}

/** Style nur schreiben, wenn er sich ändert (vermeidet unnötige Style-Recalcs). */
function setS(node, prop, value) {
    const cache = node.__s || (node.__s = {});
    if (cache[prop] !== value) {
        cache[prop] = value;
        node.style[prop] = value;
    }
}

function niceRulerStep(ppsValue) {
    const steps = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
    for (const s of steps) if (s * ppsValue >= 90) return s;
    return 7200;
}

/** Gemeinsamer Ausschnitt für Lineal/Grid: [start, start+width) in Inhalts-px, auf WIN_STEP gerastert */
function bgWindow(vw) {
    const start = Math.floor(state.scrollX / WIN_STEP) * WIN_STEP;
    return { start, width: vw + 2 * WIN_STEP };
}

function drawRuler(vw, isDark) {
    const canvas = $("timelineCanvas");
    if (!canvas) return;
    const ratio = dpr();
    const p = pps();
    const win = bgWindow(vw);
    setS(canvas, "width", win.width + "px");
    setS(canvas, "transform", `translateX(${Math.round(win.start - state.scrollX)}px)`);
    const key = `${win.start}|${p}|${win.width}|${ratio}|${isDark}`;
    if (key === lastRulerKey) return;
    lastRulerKey = key;

    const w = Math.max(1, Math.round(win.width * ratio));
    const h = Math.round(RULER_HEIGHT * ratio);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, win.width, RULER_HEIGHT);

    const step = niceRulerStep(p);
    const minor = step / (step >= 60 && step % 60 === 0 ? 4 : (String(step).startsWith("2") ? 4 : 5));
    const t0 = win.start / p;
    const t1 = (win.start + win.width) / p;

    ctx.fillStyle = isDark ? "rgba(255,255,255,0.28)" : "rgba(0,0,40,0.4)";
    for (let k = Math.max(0, Math.floor(t0 / minor)), k1 = Math.ceil(t1 / minor); k <= k1; k++) {
        ctx.fillRect(Math.round(k * minor * p - win.start), RULER_HEIGHT - 5, 1, 5);
    }
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.65)" : "rgba(0,0,40,0.8)";
    ctx.font = "10px sans-serif";
    ctx.textBaseline = "top";
    for (let k = Math.max(0, Math.floor(t0 / step)), k1 = Math.ceil(t1 / step); k <= k1; k++) {
        const t = k * step;
        const x = Math.round(t * p - win.start);
        ctx.fillRect(x, RULER_HEIGHT - 11, 1, 11);
        ctx.fillText(formatRulerTime(t, step), x + 3, 4);
    }
}

function drawGrid(vw, scrollTop, editorH, isDark) {
    const canvas = $("lanesGrid");
    if (!canvas) return;
    const ratio = dpr();
    const contentH = lanesContentHeight();
    const visH = Math.max(0, Math.min(editorH - RULER_HEIGHT, contentH - scrollTop));
    const p = pps();
    const win = bgWindow(vw);
    setS(canvas, "transform", `translate(${Math.round(win.start - state.scrollX)}px, ${scrollTop}px)`);
    setS(canvas, "width", win.width + "px");
    setS(canvas, "height", visH + "px");
    const key = `${win.start}|${p}|${win.width}|${visH}|${ratio}|${isDark}|${state.bpm}|${state.gridResolution}|${state.gridVisible}`;
    if (key === lastGridKey) return;
    lastGridKey = key;

    const w = Math.max(1, Math.round(win.width * ratio));
    const h = Math.max(1, Math.round(visH * ratio));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!state.gridVisible || visH <= 0) return;

    const lines = computeGridLines(win.start / p, (win.start + win.width) / p, p, win.start, 8);
    const thin = isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,40,0.16)";
    const thick = isDark ? "rgba(255,255,255,0.35)" : "rgba(0,0,40,0.45)";
    ctx.fillStyle = thin;
    for (const l of lines) {
        if (!l.bar) ctx.fillRect(Math.round(l.x * ratio), 0, Math.max(1, Math.round(ratio)), h);
    }
    ctx.fillStyle = thick;
    for (const l of lines) {
        if (l.bar) ctx.fillRect(Math.round(l.x * ratio), 0, Math.max(1, Math.round(2 * ratio)), h);
    }
}

/**
 * Clip positionieren. Das DOM-Rechteck (und damit das Waveform-Canvas) deckt einen Ausschnitt ab,
 * dessen Grenzen in Inhaltskoordinaten auf WIN_STEP-Raster liegen. Beim Scrollen ändert sich dadurch
 * nur die Verschiebung (transform → Grafikchip), neu gezeichnet wird erst, wenn das Raster weiterspringt.
 * Vorher wurde bei jedem Mitlauf-Frame jede sichtbare Waveform komplett neu gezeichnet.
 */
function layoutClip(clip, vw, p, ratio, pv) {
    const r = clip.__r || (clip.__r = { shown: false, key: "" });
    const sx = state.scrollX;
    const c0 = clip.start * p;          // Clip-Anfang in Inhalts-px
    const fullW = clip.duration * p;
    const c1 = c0 + fullW;

    if (c1 - sx < -PAD || c0 - sx > vw + PAD) {
        if (r.shown) { clip.div.classList.add("offscreen"); r.shown = false; }
        return;
    }
    if (!r.shown) { clip.div.classList.remove("offscreen"); r.shown = true; }

    // Ausschnitt in Inhaltskoordinaten, auf Raster gerundet und auf den Clip begrenzt
    const winL = Math.max(c0, Math.floor((sx - PAD) / WIN_STEP) * WIN_STEP);
    const winR = Math.min(c1, Math.ceil((sx + vw + PAD) / WIN_STEP) * WIN_STEP);
    const W = Math.max(1, Math.round(winR - winL));
    const rel = c0 - winL;              // Clip-Anfang relativ zum Rechteck (≤ 0 wenn beschnitten)
    const clippedLeft = winL > c0 + 0.5;
    const clippedRight = winR < c1 - 0.5;

    setS(clip.div, "left", "0px");
    setS(clip.div, "transform", `translateX(${Math.round(winL - sx)}px)`);
    setS(clip.div, "width", W + "px");
    setS(clip.hLeft, "display", clippedLeft ? "none" : "");
    setS(clip.hRight, "display", clippedRight ? "none" : "");

    // Label bleibt am linken Bildrand sichtbar, solange der Clip sichtbar ist
    const viewLeftInDiv = sx - winL;    // linker Bildrand in Rechteck-Koordinaten
    const labelX = Math.max(rel, viewLeftInDiv, 0);
    setS(clip.label, "transform", `translateX(${Math.round(Math.min(labelX, Math.max(0, W - 46)))}px)`);

    const geomKey = `${winL}|${W}|${p}|${clip.fadeIn}|${clip.fadeOut}|${clip.duration}|${clip.isRecordingPreview}`;
    if (r.geom !== geomKey) {
        r.geom = geomKey;
        if (!clip.isRecordingPreview) {
            const relIn = Math.min(1, Math.max(0, (clip.fadeIn || 0) / clip.duration));
            const relOut = Math.min(1, Math.max(0, (clip.fadeOut || 0) / clip.duration));
            const maxLeft = Math.max(0, fullW - HANDLE_W);
            const fl = Math.min(maxLeft, Math.max(0, fullW * relIn - HANDLE_W / 2)) + rel;
            const fr = Math.min(maxLeft, Math.max(0, fullW * (1 - relOut) - HANDLE_W / 2)) + rel;
            setS(clip.fadeLeftHandle, "display", (fl > -HANDLE_W && fl < W) ? "" : "none");
            setS(clip.fadeRightHandle, "display", (fr > -HANDLE_W && fr < W) ? "" : "none");
            setS(clip.fadeLeftHandle, "left", Math.round(fl) + "px");
            setS(clip.fadeRightHandle, "left", Math.round(fr) + "px");

            const inW = fullW * relIn;
            const outW = fullW * relOut;
            const showIn = inW >= 4 && rel + inW > 0;
            const showOut = outW >= 4 && rel + fullW - outW < W;
            setS(clip.fadeInOverlay, "display", showIn ? "block" : "none");
            setS(clip.fadeOutOverlay, "display", showOut ? "block" : "none");
            if (showIn) {
                setS(clip.fadeInOverlay, "left", Math.round(rel) + "px");
                setS(clip.fadeInOverlay, "width", Math.max(1, Math.round(inW)) + "px");
            }
            if (showOut) {
                setS(clip.fadeOutOverlay, "left", Math.round(rel + fullW - outW) + "px");
                setS(clip.fadeOutOverlay, "width", Math.max(1, Math.round(outW)) + "px");
            }
        } else {
            setS(clip.fadeInOverlay, "display", "none");
            setS(clip.fadeOutOverlay, "display", "none");
        }
    }

    // Waveform nur neu zeichnen, wenn sich Ausschnitt oder Daten ändern
    const canvasW = Math.ceil(W / CANVAS_STEP) * CANVAS_STEP;
    const visStart = (winL - c0) / p;   // Clip-relative Startzeit am linken Rand
    let key;
    if (clip.recordPeaks) {
        // Aufnahme-Vorschau gedrosselt (~15 fps) neu zeichnen
        key = `rec|${winL}|${canvasW}|${p}|${ratio}|${Math.floor(performance.now() / 66)}`;
    } else {
        key = `${winL}|${canvasW}|${p}|${ratio}|${clip.__rev}|${pv}|${clip.offset}|${clip.duration}`;
    }
    if (key !== r.key) {
        r.key = key;
        setS(clip.waveCanvas, "width", canvasW + "px");
        setS(clip.waveCanvas, "height", WAVE_HEIGHT + "px");
        setS(clip.waveCanvas, "left", "0px");
        drawClipWave(clip.waveCanvas, clip, visStart, canvasW, WAVE_HEIGHT, p, ratio);
    }
}

function renderClips(vw) {
    const p = pps();
    const ratio = dpr();
    const pv = peaksVersion();
    for (const track of state.tracks) {
        for (const clip of track.clips) layoutClip(clip, vw, p, ratio, pv);
    }
}

function renderPlayhead(vw) {
    const ph = $("playhead");
    const x = timeToViewX(state.playheadPos);
    const visible = x >= -2 && x <= vw + 2;
    setS(ph, "display", visible ? "" : "none");
    if (visible) setS(ph, "transform", `translateX(${Math.round(x)}px)`);
    const tc = formatTime(state.playheadPos);
    if (tc !== lastTimecode) {
        lastTimecode = tc;
        $("timecode").textContent = tc;
    }
}

function renderScrollbar(vw) {
    const container = $("timelineScrollContainer");
    const bar = $("timelineScrollBar");
    const handle = $("timelineScrollHandle");
    if (!container || !bar || !handle) return;
    const cw = contentWidth();
    if (cw <= vw) {
        setS(container, "visibility", "hidden");
        return;
    }
    setS(container, "visibility", "visible");
    const barW = bar.clientWidth;
    if (!barW) return;
    const handleW = Math.max(30, Math.round(barW * (vw / cw)));
    const maxScroll = maxScrollX();
    const hx = maxScroll > 0 ? (state.scrollX / maxScroll) * (barW - handleW) : 0;
    setS(handle, "width", handleW + "px");
    setS(handle, "transform", `translateX(${Math.round(hx)}px)`);
}

function render() {
    const editor = $("editor");
    if (!editor) return;
    // Lesen (Layout) vor dem Schreiben – Viewport-Breite kommt aus ResizeObserver/resize
    const vw = state.viewportWidth;
    const scrollTop = editor.scrollTop;
    const editorH = editor.clientHeight;
    const isDark = document.body.classList.contains("dark-mode");

    setScrollX(state.scrollX); // Grenzen nach Zoom/Längenänderung einhalten

    drawRuler(vw, isDark);
    drawGrid(vw, scrollTop, editorH, isDark);
    renderClips(vw);
    renderMarkers(vw);
    setS($("markerLayer"), "transform", `translateY(${scrollTop}px)`);
    renderPlayhead(vw);
    renderScrollbar(vw);
}

export function initRenderer() {
    registerRenderer(render);
    window.addEventListener("resize", () => {
        lastRulerKey = "";
        lastGridKey = "";
        updateViewportWidth();
        requestRender();
    });
    if (typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(() => { updateViewportWidth(); requestRender(); });
        ro.observe($("editor"));
    }
    requestRender();
}

/** Erzwingt Neuzeichnen aller Clip-Waveforms (z. B. nach Theme-Wechsel). */
export function invalidateAll() {
    lastRulerKey = "";
    lastGridKey = "";
    state.tracks.forEach(t => t.clips.forEach(c => { if (c.__r) c.__r.key = ""; }));
    requestRender();
}
