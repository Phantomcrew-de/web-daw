/**
 * Navigation in der Timeline: Mausrad/Trackpad, Touch-Pan, Pinch-Zoom, Scrollbar,
 * Klick aufs Lineal (Playhead setzen) und Rahmenauswahl.
 */
import { state, TRACK_HEIGHT } from "../core/state.js";
import { $ } from "../core/dom.js";
import { emit } from "../core/events.js";
import { requestRender } from "../core/scheduler.js";
import { isTouchDevice } from "../core/platform.js";
import { scrollByX, setScrollX, maxScrollX, setZoom, clientXToTime, xToTime, timeToX } from "./view.js";
import { setLinkedScrollTop } from "./layout.js";
import { snap } from "./grid.js";
import { clearSelection, addToSelection } from "../clips/selection.js";
import { clearMarkerSelection } from "../markers/markers.js";
import { setPlayhead, startPlayback, restartPlaybackFromCurrentPosition } from "../audio/playback.js";

function handleWheel(e) {
    const editor = $("editor");
    if (e.ctrlKey) {
        // Strg+Scroll (bzw. Trackpad-Pinch) = Zoom um den Playhead
        e.preventDefault();
        const factor = Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.002 * (e.deltaMode === 1 ? 20 : 1));
        setZoom(state.zoom * (e.deltaY < 0 ? Math.max(1.02, factor) : Math.min(0.98, factor)));
        return;
    }
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? editor.clientWidth : 1);
    const dx = e.deltaX * scale;
    const dy = e.deltaY * scale;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const verticalOnly = absX < 0.01 && absY !== 0;
    const looksLikeMouseWheel = verticalOnly && (e.deltaMode === 1 || e.deltaMode === 2 || absY >= 30);

    if (e.shiftKey && verticalOnly) {
        scrollByX(dy);
    } else if (looksLikeMouseWheel) {
        // klassisches Mausrad: vertikal → horizontal scrollen (wie bisher)
        scrollByX(dy);
    } else if (absX > absY * 0.5) {
        scrollByX(dx);
        setLinkedScrollTop(editor.scrollTop + dy);
    } else {
        setLinkedScrollTop(editor.scrollTop + dy);
    }
}

function setupWheel() {
    $("editor").addEventListener("wheel", handleWheel, { passive: false });
    $("tracks").addEventListener("wheel", handleWheel, { passive: false });
    $("editor").addEventListener("scroll", () => {
        $("tracks").scrollTop = $("editor").scrollTop;
        requestRender();
    });
}

function setupTouch() {
    if (!isTouchDevice()) return;
    const editor = $("editor");
    const tracksDiv = $("tracks");

    let panning = false, lastX = 0, lastY = 0;
    let pinching = false, startDist = 0, startZoom = 1, pinchCenterT = 0, pinchCenterX = 0;

    const dist = (a, b) => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);

    function start(e) {
        if (!e.touches) return;
        if (e.touches.length === 2) {
            panning = false;
            pinching = true;
            startDist = dist(e.touches[0], e.touches[1]);
            startZoom = state.zoom;
            const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
            const rect = editor.getBoundingClientRect();
            pinchCenterX = cx - rect.left;
            pinchCenterT = clientXToTime(cx);
            return;
        }
        if (e.touches.length === 1) {
            panning = true;
            lastX = e.touches[0].clientX;
            lastY = e.touches[0].clientY;
        }
    }

    function move(e) {
        if (pinching && e.touches.length === 2) {
            e.preventDefault();
            if (!startDist) return;
            const scale = dist(e.touches[0], e.touches[1]) / startDist;
            setZoom(startZoom * scale, pinchCenterT, pinchCenterX);
            return;
        }
        if (!panning || e.touches.length !== 1) return;
        const t = e.touches[0];
        const dx = t.clientX - lastX;
        const dy = t.clientY - lastY;
        lastX = t.clientX;
        lastY = t.clientY;
        e.preventDefault(); // kein iOS-Bounce
        scrollByX(-dx);
        setLinkedScrollTop(editor.scrollTop - dy);
    }

    function end(e) {
        if (!e.touches || e.touches.length < 2) pinching = false;
        if (!e.touches || e.touches.length === 0) panning = false;
    }

    for (const node of [editor, tracksDiv]) {
        node.addEventListener("touchstart", start, { passive: true });
        node.addEventListener("touchmove", move, { passive: false });
        node.addEventListener("touchend", end);
        node.addEventListener("touchcancel", end);
    }
}

function setupScrollbar() {
    const bar = $("timelineScrollBar");
    const handle = $("timelineScrollHandle");
    let dragging = false;
    let grabOffset = 0;

    function handleGeometry() {
        const barRect = bar.getBoundingClientRect();
        const hw = handle.offsetWidth;
        return { barRect, hw, maxX: Math.max(1, barRect.width - hw) };
    }

    function moveTo(clientX) {
        const { barRect, maxX } = handleGeometry();
        const x = Math.max(0, Math.min(maxX, clientX - barRect.left - grabOffset));
        setScrollX((x / maxX) * maxScrollX());
    }

    const onDown = (clientX, onHandle) => {
        const { barRect, hw } = handleGeometry();
        const hRect = handle.getBoundingClientRect();
        dragging = true;
        grabOffset = onHandle ? clientX - hRect.left : hw / 2;
        if (!onHandle) moveTo(clientX);
        void barRect;
    };

    bar.addEventListener("pointerdown", e => {
        e.preventDefault();
        bar.setPointerCapture(e.pointerId);
        onDown(e.clientX, e.target === handle);
    });
    bar.addEventListener("pointermove", e => { if (dragging) moveTo(e.clientX); });
    const stop = e => {
        dragging = false;
        try { bar.releasePointerCapture(e.pointerId); } catch (_) { /* ok */ }
    };
    bar.addEventListener("pointerup", stop);
    bar.addEventListener("pointercancel", stop);
}

function setupRulerClicks() {
    const timeline = $("timeline");
    const timeAt = e => Math.max(0, snap(clientXToTime(e.clientX)));
    timeline.addEventListener("click", e => {
        setPlayhead(timeAt(e));
        if (state.isPlaying) restartPlaybackFromCurrentPosition();
    });
    timeline.addEventListener("dblclick", e => {
        setPlayhead(timeAt(e));
        if (!state.isPlaying) startPlayback();
        else restartPlaybackFromCurrentPosition();
    });
}

/** Rahmenauswahl – rein über Zeit und Spurbereich (auch für nicht sichtbare Clips korrekt). */
function setupRubberBand() {
    const editor = $("editor");
    let box = null;
    let start = null;

    function pointInEditor(e) {
        const rect = editor.getBoundingClientRect();
        return {
            vx: e.clientX - rect.left,
            y: e.clientY - rect.top + editor.scrollTop,
            t: xToTime(e.clientX - rect.left + state.scrollX)
        };
    }

    function onMove(e) {
        if (!box) return;
        const p = pointInEditor(e);
        const sx = timeToX(start.t) - state.scrollX;
        const left = Math.min(sx, p.vx), right = Math.max(sx, p.vx);
        const top = Math.min(start.y, p.y), bottom = Math.max(start.y, p.y);
        box.style.left = left + "px";
        box.style.top = top + "px";
        box.style.width = (right - left) + "px";
        box.style.height = (bottom - top) + "px";
        start.cur = p;
    }

    function onUp() {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        if (!box) return;
        const end = start.cur || start;
        const t0 = Math.min(start.t, end.t), t1 = Math.max(start.t, end.t);
        // Lanes beginnen unter dem 30 px hohen Lineal
        const y0 = Math.min(start.y, end.y) - 30, y1 = Math.max(start.y, end.y) - 30;
        if (t1 - t0 > 0 || y1 - y0 > 0) {
            state.tracks.forEach((track, i) => {
                const ty0 = i * TRACK_HEIGHT + 30, ty1 = ty0 + 80; // Clip-Rechteck in der Lane
                if (y1 < ty0 || y0 > ty1) return;
                track.clips.forEach(c => {
                    if (c.start + c.duration < t0 || c.start > t1) return;
                    addToSelection(c);
                });
            });
        }
        box.remove();
        box = null;
        start = null;
    }

    editor.addEventListener("mousedown", e => {
        if (e.button !== 0) return;
        emit("ui:hide-contextmenu");
        if (e.target.closest(".clip, #timeline, .timeline-marker")) return;
        e.preventDefault();
        clearSelection();
        clearMarkerSelection();
        start = pointInEditor(e);
        box = document.createElement("div");
        box.id = "selectionBox";
        box.style.left = start.vx + "px";
        box.style.top = start.y + "px";
        box.style.width = "0px";
        box.style.height = "0px";
        editor.appendChild(box);
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
    });
}

export function initNavigation() {
    setupWheel();
    setupTouch();
    setupScrollbar();
    setupRulerClicks();
    setupRubberBand();
}
