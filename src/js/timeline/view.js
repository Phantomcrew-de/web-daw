/**
 * Koordinatensystem der virtuellen Timeline.
 *
 * Früher war die Timeline ein DOM-Element mit Dauer × 100 × Zoom Pixeln Breite
 * (4 h ≙ 1,44 Mio px, bei Zoom 4 sogar 5,8 Mio px). Browser rechnen Layout intern
 * mit Festkomma (Chromium 1/64 px) und begrenzen Elementgrößen – daher Drift im Grid
 * und verschwindende Waveforms bei langen Aufnahmen.
 *
 * Jetzt: Die Zeichenfläche ist immer nur so breit wie der sichtbare Bereich.
 * state.scrollX ist ein reiner Zahlenwert (double), alle Positionen werden relativ
 * dazu berechnet: viewX = t * pps − scrollX.
 */
import { state, BASE_PPS, ZOOM_MIN, ZOOM_MAX } from "../core/state.js";
import { clamp } from "../core/utils.js";
import { requestRender } from "../core/scheduler.js";
import { $ } from "../core/dom.js";

export function pps() {
    return BASE_PPS * state.zoom;
}

export function timeToX(t) {
    return t * BASE_PPS * state.zoom;
}

export function xToTime(x) {
    return x / (BASE_PPS * state.zoom);
}

/** Zeit → x-Koordinate im sichtbaren Bereich */
export function timeToViewX(t) {
    return t * BASE_PPS * state.zoom - state.scrollX;
}

export function contentWidth() {
    return timeToX(state.projectDuration);
}

export function maxScrollX() {
    return Math.max(0, contentWidth() - state.viewportWidth);
}

export function setScrollX(x) {
    const nx = clamp(Number.isFinite(x) ? x : 0, 0, maxScrollX());
    if (nx !== state.scrollX) {
        state.scrollX = nx;
        requestRender();
    }
}

export function scrollByX(dx) {
    setScrollX(state.scrollX + dx);
}

/** clientX (Maus/Touch) → Projektzeit */
export function clientXToTime(clientX) {
    const editor = $("editor");
    const rect = editor.getBoundingClientRect();
    return xToTime(clientX - rect.left + state.scrollX);
}

export function updateViewportWidth() {
    const editor = $("editor");
    if (!editor) return;
    const w = editor.clientWidth || 800;
    if (w !== state.viewportWidth) {
        state.viewportWidth = w;
        setScrollX(state.scrollX);
        requestRender();
    }
}

/**
 * Zoom setzen und dabei eine Zeit an einer festen Bildschirmposition halten.
 * anchorTime/anchorViewX: welcher Zeitpunkt wo im Viewport bleiben soll.
 */
export function setZoom(newZoom, anchorTime = null, anchorViewX = null) {
    const z = clamp(newZoom, ZOOM_MIN, ZOOM_MAX);
    if (anchorTime == null) {
        anchorTime = state.playheadPos;
        anchorViewX = state.viewportWidth / 2;
    }
    state.zoom = z;
    state.scrollX = 0;
    setScrollX(timeToX(anchorTime) - anchorViewX);
    requestRender();
}

/** Timeline-Länge bei Bedarf verlängern (60 s Puffer wie bisher). */
export function ensureTimelineCovers(timeSec) {
    const needed = Math.max(0, timeSec + 60);
    if (needed > state.projectDuration) {
        state.projectDuration = needed;
        requestRender();
    }
}
