/**
 * Maus-/Touch-Interaktion auf Clips: Verschieben (inkl. Spurwechsel, Gruppen,
 * Link-Logik, Alt-Duplizieren), Trimmen und Fades.
 */
import { state, markDirty } from "../core/state.js";
import { emit } from "../core/events.js";
import { requestRender } from "../core/scheduler.js";
import { pushUndoState, cancelUndoState } from "../core/undo.js";
import { clientXToTime, pps } from "../timeline/view.js";
import { snap } from "../timeline/grid.js";
import { selectClip, toggleClipInSelection } from "./selection.js";
import { restartPlaybackFromCurrentPosition } from "../audio/playback.js";

const MIN_CLIP = 0.05;

function touch(c) {
    c.__rev = (c.__rev || 0) + 1;
}

function linkedClips(clip) {
    if (!state.linkLogicEnabled || clip.linkId == null) return [];
    const out = [];
    state.tracks.forEach(t => t.clips.forEach(c => {
        if (c !== clip && c.linkId === clip.linkId) out.push(c);
    }));
    return out;
}

function trackAtClientY(y) {
    for (const t of state.tracks) {
        const r = t.lane.getBoundingClientRect();
        if (y >= r.top && y < r.bottom) return t;
    }
    return null;
}

export function attachClipInteractions(clip, api) {
    attachDrag(clip, api);
    attachTrimAndFade(clip, api);
}

/* -----------------------------------------------------------
   Verschieben
----------------------------------------------------------- */
function attachDrag(clip, api) {
    let dragging = false;
    let moved = false;
    let undoToken = null;
    let grabTime = 0;
    let lastClientY = 0;
    let dragClip = clip;
    let dragGroup = [];
    const dragStarts = new Map();

    let longPressTimeout = null;
    let touchDragging = false;
    let touchId = null;
    let touchStartX = 0;
    let touchStartY = 0;

    const isBody = (target) =>
        target === clip.div || target === clip.waveCanvas || target === clip.label;

    function prepareDragGroup(baseClip) {
        if (state.selectedClips.size > 1 && state.selectedClips.has(baseClip)) {
            dragGroup = Array.from(state.selectedClips);
        } else {
            dragGroup = [baseClip];
        }
        const already = new Set(dragGroup);
        linkedClips(baseClip).forEach(c => { if (!already.has(c)) { dragGroup.push(c); already.add(c); } });
        dragStarts.clear();
        dragGroup.forEach(c => dragStarts.set(c, c.start));
    }

    function beginDrag(clientX, clientY) {
        grabTime = clientXToTime(clientX) - dragClip.start;
        lastClientY = clientY;
        dragging = true;
        moved = false;
    }

    function updateDrag(clientX, clientY) {
        if (!dragging) return;
        let t = clientXToTime(clientX) - grabTime;
        if (t < 0) t = 0;
        t = snap(t);
        if (t < 0) t = 0;

        const baseStart = dragStarts.get(dragClip) ?? dragClip.start;
        let delta = t - baseStart;

        let minStart = Infinity;
        dragGroup.forEach(c => {
            const s = (dragStarts.get(c) ?? c.start) + delta;
            if (s < minStart) minStart = s;
        });
        if (minStart < 0) delta -= minStart;

        dragGroup.forEach(c => {
            const ns = Math.max(0, (dragStarts.get(c) ?? c.start) + delta);
            if (ns !== c.start) { c.start = ns; moved = true; touch(c); }
        });
        if (Math.abs(clientY - lastClientY) > 2) moved = true;
        lastClientY = clientY;
        requestRender();
    }

    function finishDrag() {
        if (!dragging) return;
        dragging = false;
        if (dragGroup.length === 1) {
            const dest = trackAtClientY(lastClientY);
            if (dest && dest !== dragClip.track) {
                api.moveClipToTrack(dragClip, dest);
                moved = true;
            }
        }
        if (!moved) {
            cancelUndoState(undoToken);
        } else {
            markDirty();
            if (state.isPlaying) restartPlaybackFromCurrentPosition();
        }
        undoToken = null;
        dragGroup = [];
        dragStarts.clear();
        requestRender();
    }

    clip.div.addEventListener("mousedown", e => {
        if (e.button !== 0 || clip.isRecordingPreview) return;
        if (!isBody(e.target)) return;
        e.stopPropagation();
        emit("ui:hide-contextmenu");
        clip.__suppressClick = true;
        undoToken = pushUndoState();

        if (e.shiftKey) {
            toggleClipInSelection(clip);
        } else if (!(state.selectedClips.size > 1 && state.selectedClips.has(clip))) {
            selectClip(clip);
        }

        dragClip = clip;
        let duplicated = false;
        if (e.altKey) {
            const dup = api.duplicateClip(clip);
            if (dup) { dragClip = dup; selectClip(dup); duplicated = true; }
        }

        prepareDragGroup(dragClip);
        beginDrag(e.clientX, e.clientY);
        if (duplicated) moved = true;

        const onMove = ev => updateDrag(ev.clientX, ev.clientY);
        const onUp = () => {
            finishDrag();
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
    });

    // --- Touch: Longpress = Kontextmenü, Bewegen = Drag ---
    function onTouchMoveWin(e) {
        if (!touchDragging || touchId == null) return;
        const t = Array.from(e.touches).find(x => x.identifier === touchId) || e.touches[0];
        if (!t) return;
        e.preventDefault();
        updateDrag(t.clientX, t.clientY);
    }

    function onTouchEndWin() {
        if (longPressTimeout) { clearTimeout(longPressTimeout); longPressTimeout = null; }
        if (touchDragging) finishDrag();
        touchDragging = false;
        touchId = null;
        window.removeEventListener("touchmove", onTouchMoveWin);
        window.removeEventListener("touchend", onTouchEndWin);
        window.removeEventListener("touchcancel", onTouchEndWin);
    }

    clip.div.addEventListener("touchstart", e => {
        if (clip.isRecordingPreview || !isBody(e.target) || e.touches.length !== 1) return;
        const t = e.touches[0];
        e.stopPropagation();
        emit("ui:hide-contextmenu");
        clip.__suppressClick = true;
        if (!(state.selectedClips.size > 1 && state.selectedClips.has(clip))) selectClip(clip);

        dragClip = clip;
        prepareDragGroup(dragClip);
        touchId = t.identifier;
        touchStartX = t.clientX;
        touchStartY = t.clientY;
        const sx = t.clientX, sy = t.clientY;
        longPressTimeout = setTimeout(() => {
            longPressTimeout = null;
            if (touchDragging) return;
            emit("clip:contextmenu", { x: sx, y: sy, clip });
        }, 450);
        window.addEventListener("touchend", onTouchEndWin);
        window.addEventListener("touchcancel", onTouchEndWin);
    }, { passive: true });

    clip.div.addEventListener("touchmove", e => {
        if (touchId == null) return;
        const t = Array.from(e.touches).find(x => x.identifier === touchId) || e.touches[0];
        if (!t) return;
        if (!touchDragging) {
            if (Math.abs(t.clientX - touchStartX) <= 10 && Math.abs(t.clientY - touchStartY) <= 10) return;
            if (longPressTimeout) { clearTimeout(longPressTimeout); longPressTimeout = null; }
            undoToken = pushUndoState();
            beginDrag(t.clientX, t.clientY);
            touchDragging = true;
            window.addEventListener("touchmove", onTouchMoveWin, { passive: false });
        }
        e.preventDefault();
        e.stopPropagation();
        updateDrag(t.clientX, t.clientY);
    }, { passive: false });
}

/* -----------------------------------------------------------
   Trimmen & Fades (mit Link-Logik)
----------------------------------------------------------- */
function attachTrimAndFade(clip, api) {
    let mode = null;
    let startX = 0;
    let o = null;
    let canLinkedTrim = false;
    let undoToken = null;
    let changed = false;

    function begin(clientX, m) {
        mode = m;
        startX = clientX;
        changed = false;
        o = { start: clip.start, offset: clip.offset, duration: clip.duration, fadeIn: clip.fadeIn, fadeOut: clip.fadeOut };
        // Verlinkte Clips nur mittrimmen, wenn sie exakt deckungsgleich liegen
        const others = linkedClips(clip).filter(c => c.buffer);
        const EPS = 1e-4;
        canLinkedTrim = others.length > 0 && others.every(c =>
            Math.abs(c.start - o.start) <= EPS && Math.abs(c.duration - o.duration) <= EPS);
    }

    function clampToBuffer(c) {
        if (c.duration < MIN_CLIP) c.duration = MIN_CLIP;
        if (c.offset < 0) c.offset = 0;
        if (c.buffer && c.offset + c.duration > c.buffer.duration) {
            c.duration = Math.max(MIN_CLIP, c.buffer.duration - c.offset);
        }
        c.fadeIn = Math.min(c.fadeIn, c.duration / 2);
        c.fadeOut = Math.min(c.fadeOut, c.duration / 2);
    }

    function applyLinkedTrim(rightSide) {
        if (!canLinkedTrim) return;
        linkedClips(clip).forEach(c => {
            if (!c.buffer) return;
            if (!rightSide) { c.start = clip.start; c.offset = clip.offset; }
            c.duration = clip.duration;
            clampToBuffer(c);
            touch(c);
        });
    }

    function applyLinkedFade(type) {
        linkedClips(clip).forEach(c => {
            if (type === "in") c.fadeIn = Math.min(clip.fadeIn, c.duration / 2);
            else c.fadeOut = Math.min(clip.fadeOut, c.duration / 2);
            touch(c);
        });
    }

    function applyDelta(deltaX) {
        const dt = deltaX / pps();
        if (dt !== 0) changed = true;
        if (mode === "trimLeft") {
            let newOffset = o.offset + dt;
            let newDuration = o.duration - dt;
            let newStart = o.start + dt;
            if (newOffset < 0) {
                const diff = -newOffset;
                newOffset = 0;
                newDuration -= diff;
                newStart += diff;
            }
            if (newStart < 0) {
                newOffset -= newStart;
                newDuration += newStart;
                newStart = 0;
            }
            if (newDuration < MIN_CLIP) {
                const fix = MIN_CLIP - newDuration;
                newDuration = MIN_CLIP;
                newStart -= fix;
                newOffset -= fix;
            }
            clip.offset = newOffset;
            clip.duration = newDuration;
            clip.start = newStart;
            clampToBuffer(clip);
            applyLinkedTrim(false);
        } else if (mode === "trimRight") {
            clip.duration = o.duration + dt;
            clampToBuffer(clip);
            applyLinkedTrim(true);
        } else if (mode === "fadeLeft") {
            clip.fadeIn = Math.max(0, Math.min(clip.duration / 2, o.fadeIn + dt));
            applyLinkedFade("in");
        } else if (mode === "fadeRight") {
            clip.fadeOut = Math.max(0, Math.min(clip.duration / 2, o.fadeOut - dt));
            applyLinkedFade("out");
        }
        touch(clip);
        api.updateClipLabel(clip);
        requestRender();
    }

    function end() {
        mode = null;
        if (!changed) cancelUndoState(undoToken);
        else {
            markDirty();
            if (state.isPlaying) restartPlaybackFromCurrentPosition();
        }
        undoToken = null;
    }

    function onDown(e, m) {
        if (e.button !== 0 || clip.isRecordingPreview) return;
        e.stopPropagation();
        e.preventDefault();
        emit("ui:hide-contextmenu");
        clip.__suppressClick = true;
        undoToken = pushUndoState();
        begin(e.clientX, m);
        const onMove = ev => applyDelta(ev.clientX - startX);
        const onUp = () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            end();
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
    }

    function onDownTouch(e, m) {
        if (!e.touches || !e.touches.length || clip.isRecordingPreview) return;
        const t0 = e.touches[0];
        e.stopPropagation();
        emit("ui:hide-contextmenu");
        undoToken = pushUndoState();
        begin(t0.clientX, m);
        const onMove = ev => {
            if (!ev.touches.length) return;
            ev.preventDefault();
            applyDelta(ev.touches[0].clientX - startX);
        };
        const onEnd = () => {
            window.removeEventListener("touchmove", onMove);
            window.removeEventListener("touchend", onEnd);
            window.removeEventListener("touchcancel", onEnd);
            end();
        };
        window.addEventListener("touchmove", onMove, { passive: false });
        window.addEventListener("touchend", onEnd);
        window.addEventListener("touchcancel", onEnd);
    }

    const pairs = [
        [clip.hLeft, "trimLeft"], [clip.hRight, "trimRight"],
        [clip.fadeLeftHandle, "fadeLeft"], [clip.fadeRightHandle, "fadeRight"]
    ];
    for (const [node, m] of pairs) {
        node.addEventListener("mousedown", e => onDown(e, m));
        node.addEventListener("touchstart", e => onDownTouch(e, m), { passive: false });
        node.addEventListener("click", e => e.stopPropagation());
    }
}
