/**
 * Vertikales Layout: Spurliste links und Editor rechts synchron halten.
 */
import { $ } from "../core/dom.js";
import { state, TRACK_HEIGHT } from "../core/state.js";
import { requestRender } from "../core/scheduler.js";
import { isIOSLike } from "../core/platform.js";

export function setLinkedScrollTop(newTop) {
    const editor = $("editor");
    const tracksDiv = $("tracks");
    if (!editor || !tracksDiv) return;
    const maxEditor = Math.max(0, editor.scrollHeight - editor.clientHeight);
    const maxTracks = Math.max(0, tracksDiv.scrollHeight - tracksDiv.clientHeight);
    const clamped = Math.max(0, Math.min(newTop, Math.min(maxEditor, maxTracks)));
    editor.scrollTop = clamped;
    tracksDiv.scrollTop = clamped;
    requestRender();
}

/** Höhe aller Spuren ohne Scroll-Puffer */
export function lanesContentHeight() {
    return state.tracks.length * TRACK_HEIGHT;
}

/**
 * Beide Spalten gleich hoch machen (plus Puffer zum Scrollen),
 * damit Spurköpfe und Lanes nie gegeneinander verrutschen.
 */
export function syncTrackColumnHeight() {
    const tracksDiv = $("tracks");
    const lanes = $("lanes");
    const playhead = $("playhead");
    if (!tracksDiv || !lanes) return;

    tracksDiv.style.paddingTop = "30px";
    const extra = isIOSLike() ? 120 : 24;
    const h = lanesContentHeight();
    // Sidebar hat 30 px Padding oben, Lanes liegen unter dem 30 px hohen Lineal → gleiche Höhe
    tracksDiv.style.paddingBottom = extra + "px";
    lanes.style.minHeight = h + "px";
    lanes.style.paddingBottom = extra + "px";

    if (playhead) playhead.style.height = (h + 30 + extra) + "px";
    requestRender();
}
