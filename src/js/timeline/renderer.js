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

function drawRuler(vw, isDark) {
    const canvas = $("timelineCanvas");
    if (!canvas) return;
    const ratio = dpr();
    const p = pps();
    const key = `${state.scrollX}|${p}|${vw}|${ratio}|${isDark}`;
    if (key === lastRulerKey) return;
    lastRulerKey = key;

    const w = Math.max(1, Math.round(vw * ratio));
    const h = Math.round(RULER_HEIGHT * ratio);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, vw, RULER_HEIGHT);

    const step = niceRulerStep(p);
    const minor = step / (step >= 60 && step % 60 === 0 ? 4 : (String(step).startsWith("2") ? 4 : 5));
    const t0 = state.scrollX / p;
    const t1 = (state.scrollX + vw) / p;

    ctx.fillStyle = isDark ? "rgba(255,255,255,0.28)" : "rgba(0,0,0,0.25)";
    const kMin0 = Math.floor(t0 / minor), kMin1 = Math.ceil(t1 / minor);
    for (let k = kMin0; k <= kMin1; k++) {
        const x = Math.round(k * minor * p - state.scrollX);
        ctx.fillRect(x, RULER_HEIGHT - 5, 1, 5);
    }

    ctx.fillStyle = isDark ? "rgba(255,255,255,0.65)" : "rgba(0,0,0,0.6)";
    ctx.font = "10px sans-serif";
    ctx.textBaseline = "top";
    const k0 = Math.floor(t0 / step), k1 = Math.ceil(t1 / step);
    for (let k = Math.max(0, k0); k <= k1; k++) {
        const t = k * step;
        const x = Math.round(t * p - state.scrollX);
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
    const key = `${state.scrollX}|${p}|${vw}|${visH}|${scrollTop}|${ratio}|${isDark}|${state.bpm}|${state.gridResolution}|${state.gridVisible}`;
    if (key === lastGridKey) return;
    lastGridKey = key;

    setS(canvas, "transform", `translateY(${scrollTop}px)`);
    setS(canvas, "width", vw + "px");
    setS(canvas, "height", visH + "px");
    const w = Math.max(1, Math.round(vw * ratio));
    const h = Math.max(1, Math.round(visH * ratio));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!state.gridVisible || visH <= 0) return;

    const t0 = state.scrollX / p;
    const t1 = (state.scrollX + vw) / p;
    const lines = computeGridLines(t0, t1, p, state.scrollX, 8);
    const thin = isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.10)";
    const thick = isDark ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.25)";

    ctx.fillStyle = thin;
    for (const l of lines) {
        if (l.bar) continue;
        ctx.fillRect(Math.round(l.x * ratio), 0, Math.max(1, Math.round(ratio)), h);
    }
    ctx.fillStyle = thick;
    for (const l of lines) {
        if (!l.bar) continue;
        ctx.fillRect(Math.round(l.x * ratio), 0, Math.max(1, Math.round(2 * ratio)), h);
    }
}

function layoutClip(clip, vw, p, ratio, pv) {
    const r = clip.__r || (clip.__r = { shown: false, key: "" });
    const x0 = clip.start * p - state.scrollX;
    const fullW = clip.duration * p;
    const x1 = x0 + fullW;

    if (x1 < -PAD || x0 > vw + PAD) {
        if (r.shown) { clip.div.classList.add("offscreen"); r.shown = false; }
        return;
    }
    if (!r.shown) { clip.div.classList.remove("offscreen"); r.shown = true; }

    const left = Math.round(Math.max(x0, -PAD));
    const right = Math.round(Math.min(x1, vw + PAD));
    const W = Math.max(1, right - left);
    setS(clip.div, "left", left + "px");
    setS(clip.div, "width", W + "px");

    const clippedLeft = x0 < -PAD;
    const clippedRight = x1 > vw + PAD;
    const rel = x0 - left; // Clip-Anfang relativ zum DOM-Rechteck (≤ 0 wenn beschnitten)

    setS(clip.hLeft, "display", clippedLeft ? "none" : "");
    setS(clip.hRight, "display", clippedRight ? "none" : "");

    // Label bleibt am linken Bildrand sichtbar, solange der Clip sichtbar ist
    const labelX = Math.max(6, Math.round(-left + 6), Math.round(rel + 6));
    setS(clip.label, "transform", `translateX(${Math.min(labelX, Math.max(6, W - 40)) - 6}px)`);

    // Fade-Griffe & -Rampen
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

    // Waveform nur für den sichtbaren Ausschnitt
    const canvasW = Math.ceil(W / CANVAS_STEP) * CANVAS_STEP;
    const visStart = (left - x0) / p; // Clip-relative Startzeit am linken Rand
    let key;
    if (clip.recordLevels) {
        // Aufnahme-Vorschau gedrosselt (~15 fps) neu zeichnen
        const bucket = Math.floor(performance.now() / 66);
        key = `rec|${Math.round(visStart * p)}|${canvasW}|${p}|${ratio}|${bucket}`;
    } else {
        key = `${Math.round(visStart * p)}|${canvasW}|${p}|${ratio}|${clip.__rev}|${pv}|${clip.offset}|${clip.duration}`;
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
    // Lesen (Layout) vor dem Schreiben
    updateViewportWidth();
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
