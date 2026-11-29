/**
 * Clip-Modell: Erzeugen, Duplizieren, Löschen, Splitten, Farben.
 *
 * Das Zeichnen übernimmt timeline/renderer.js – Clips melden Änderungen nur über
 * touchClip(), dadurch wird pro Frame höchstens einmal gezeichnet.
 */
import { state, markDirty } from "../core/state.js";
import { requestRender } from "../core/scheduler.js";
import { el } from "../core/dom.js";
import { emit } from "../core/events.js";
import { sanitizeClipColor } from "../core/utils.js";
import { pushUndoState } from "../core/undo.js";
import { ensureTimelineCovers } from "../timeline/view.js";
import { clearSelection, selectClip, toggleClipInSelection } from "./selection.js";
import { attachClipInteractions } from "./interaction.js";
import { restartPlaybackFromCurrentPosition } from "../audio/playback.js";

let clipIdCounter = 1;

export const DEFAULT_EQ3 = Object.freeze({ low: 3, mid: -3, high: 3 });

/** Alle Eigenschaften außer Position/Buffer von einem Clip auf einen anderen übertragen. */
export function copyClipProps(src, dst) {
    dst.linkId = src.linkId != null ? src.linkId : null;
    dst.muted = !!src.muted;
    dst.marked = !!src.marked;
    dst.eq3Enabled = !!src.eq3Enabled;
    dst.eq3Settings = { ...(src.eq3Settings || DEFAULT_EQ3) };
    dst.baseBpm = src.baseBpm || state.bpm;
    dst.color = sanitizeClipColor(src.color);
    dst.fxEcho = src.fxEcho ? { ...src.fxEcho } : null;
    dst.fxReverb = src.fxReverb ? { ...src.fxReverb } : null;
    dst.fxCompressor = src.fxCompressor ? { ...src.fxCompressor } : null;
    dst.fxExpander = src.fxExpander ? { ...src.fxExpander } : null;
    applyClipVisualState(dst);
}

export function applyClipVisualState(clip) {
    const d = clip.div;
    if (!d) return;
    if (clip.color) d.dataset.color = clip.color; else delete d.dataset.color;
    d.classList.toggle("muted", !!clip.muted);
    d.classList.toggle("marked", !!clip.marked);
    d.classList.toggle("recording-preview", !!clip.isRecordingPreview);
    updateClipLabel(clip);
    touchClip(clip);
}

export function updateClipLabel(clip) {
    if (!clip.label) return;
    let text = clip.duration.toFixed(2) + " s";
    if (clip.eq3Enabled) text += " [EQ3]";
    if (clip.fxEcho && clip.fxEcho.enabled) text += " [ECHO]";
    if (clip.fxReverb && clip.fxReverb.enabled) text += " [HALL]";
    if (clip.fxCompressor && clip.fxCompressor.enabled) text += " [COMP]";
    if (clip.fxExpander && clip.fxExpander.enabled) text += " [EXP]";
    if (clip.label.textContent !== text) clip.label.textContent = text;
}

/** Clip-Daten geändert → beim nächsten Frame neu zeichnen. */
export function touchClip(clip) {
    clip.__rev = (clip.__rev || 0) + 1;
    requestRender();
}

export function createClipFromParams(buffer, start, offset, duration, track, fadeIn = 0.05, fadeOut = 0.05) {
    const clip = {
        id: clipIdCounter++,
        buffer,
        track,
        start: Math.max(0, start || 0),
        offset: Math.max(0, offset || 0),
        duration: Math.max(0.001, duration || 0),
        fadeIn: Math.max(0, fadeIn || 0),
        fadeOut: Math.max(0, fadeOut || 0),
        recordPeaks: null,
        previewPeaks: null,
        isRecordingPreview: false,
        linkId: null,
        marked: false,
        muted: false,
        eq3Enabled: false,
        eq3Settings: { ...DEFAULT_EQ3 },
        baseBpm: state.bpm || 120,
        color: null,
        fxEcho: null,
        fxReverb: null,
        fxCompressor: null,
        fxExpander: null,
        __rev: 0,
        __r: { shown: false, key: "" }
    };

    clip.label = el("div", { className: "clip-label" });
    clip.waveCanvas = el("canvas", { className: "clip-waveform" });
    clip.fadeInOverlay = el("div", { className: "fade-curve-overlay fade-in" });
    clip.fadeOutOverlay = el("div", { className: "fade-curve-overlay fade-out" });
    clip.hLeft = el("div", { className: "clip-handle left" });
    clip.hRight = el("div", { className: "clip-handle right" });
    clip.fadeLeftHandle = el("div", { className: "fade-handle fade-left" });
    clip.fadeRightHandle = el("div", { className: "fade-handle fade-right" });

    clip.div = el("div", { className: "clip offscreen" }, [
        clip.label, clip.waveCanvas, clip.fadeInOverlay, clip.fadeOutOverlay,
        clip.hLeft, clip.hRight, clip.fadeLeftHandle, clip.fadeRightHandle
    ]);
    clip.div.__clip = clip;

    clip.div.addEventListener("click", e => {
        e.stopPropagation();
        emit("ui:hide-contextmenu");
        // Auswahl wurde bereits im mousedown behandelt (früher doppelt → Shift-Klick
        // hob sich selbst auf und eine Gruppenauswahl ging nach dem Ziehen verloren)
        if (clip.__suppressClick) { clip.__suppressClick = false; return; }
        if (e.shiftKey) toggleClipInSelection(clip);
        else selectClip(clip);
    });
    clip.div.addEventListener("contextmenu", e => {
        e.preventDefault();
        e.stopPropagation();
        if (!state.selectedClips.has(clip)) selectClip(clip, e.shiftKey);
        emit("clip:contextmenu", { x: e.clientX, y: e.clientY, clip });
    });

    track.lane.appendChild(clip.div);
    track.clips.push(clip);
    attachClipInteractions(clip, { duplicateClip, moveClipToTrack, updateClipLabel });

    updateClipLabel(clip);
    ensureTimelineCovers(clip.start + clip.duration);
    markDirty();
    requestRender();
    return clip;
}

export function createClip(buffer, startTime, track) {
    return createClipFromParams(buffer, startTime, 0, buffer.duration, track, 0.05, 0.05);
}

export function createRecordingClip(track, startTime) {
    const clip = createClipFromParams(null, startTime, 0, 0.1, track, 0.01, 0.01);
    clip.isRecordingPreview = true;
    applyClipVisualState(clip);
    return clip;
}

/** Fertige Aufnahme in den Vorschau-Clip übernehmen. */
export function finalizeRecordingClip(clip, buffer) {
    clip.buffer = buffer;
    clip.offset = 0;
    clip.duration = buffer.duration;
    // Vorschau-Peaks weiter anzeigen, bis die Peaks der fertigen Aufnahme berechnet sind
    clip.previewPeaks = clip.recordPeaks;
    clip.recordPeaks = null;
    clip.isRecordingPreview = false;
    applyClipVisualState(clip);
    ensureTimelineCovers(clip.start + clip.duration);
}

export function moveClipToTrack(clip, destTrack) {
    if (!destTrack || destTrack === clip.track) return;
    const old = clip.track;
    const idx = old.clips.indexOf(clip);
    if (idx >= 0) old.clips.splice(idx, 1);
    clip.track = destTrack;
    destTrack.clips.push(clip);
    destTrack.lane.appendChild(clip.div);
    touchClip(clip);
}

export function duplicateClip(clip, start = null, track = null) {
    if (!clip || !clip.buffer) return null;
    const dup = createClipFromParams(
        clip.buffer,
        start !== null ? start : clip.start,
        clip.offset,
        clip.duration,
        track || clip.track,
        clip.fadeIn,
        clip.fadeOut
    );
    copyClipProps(clip, dup);
    return dup;
}

/** Clip vollständig entfernen (Daten, DOM, laufende Wiedergabe, Auswahl). */
export function deleteClipSingle(clip) {
    if (!clip) return;
    state.tracks.forEach(t => {
        t.clips = t.clips.filter(c => c && c !== clip);
    });
    if (clip.div && clip.div.parentNode) clip.div.parentNode.removeChild(clip.div);
    state.selectedClips.delete(clip);
    if (state.selectedClip === clip) state.selectedClip = null;
    markDirty();
    requestRender();
}

export function deleteSelection() {
    const toDelete = new Set(state.selectedClips);
    state.tracks.forEach(t => t.clips.forEach(c => { if (c.marked) toDelete.add(c); }));
    if (!toDelete.size) return;
    pushUndoState();
    toDelete.forEach(c => deleteClipSingle(c));
    if (state.isPlaying) restartPlaybackFromCurrentPosition();
}

export function setClipColorOnTargets(baseClip, colorName) {
    const targets = state.selectedClips.size ? Array.from(state.selectedClips) : [baseClip];
    pushUndoState();
    targets.forEach(c => {
        c.color = sanitizeClipColor(colorName);
        applyClipVisualState(c);
    });
}

export function toggleClipFlag(baseClip, flag) {
    const targets = state.selectedClips.size > 1 ? Array.from(state.selectedClips) : [baseClip];
    pushUndoState();
    targets.forEach(c => {
        c[flag] = !c[flag];
        applyClipVisualState(c);
    });
    if (flag === "muted" && state.isPlaying) restartPlaybackFromCurrentPosition();
}

/* -----------------------------------------------------------
   SPLIT
----------------------------------------------------------- */
export function splitClipInternal(track, c, time) {
    const rel = time - c.start;
    if (rel <= 0 || rel >= c.duration) return null;

    const secondOffset = c.offset + rel;
    const secondDuration = c.duration - rel;
    c.duration = rel;
    c.fadeIn = Math.min(c.fadeIn, c.duration / 2);
    c.fadeOut = Math.min(c.fadeOut, c.duration / 2);
    updateClipLabel(c);
    touchClip(c);

    const newClip = createClipFromParams(c.buffer, time, secondOffset, secondDuration, track, c.fadeIn, c.fadeOut);
    copyClipProps(c, newClip);
    newClip.fadeIn = Math.min(newClip.fadeIn, secondDuration / 2);
    newClip.fadeOut = Math.min(newClip.fadeOut, secondDuration / 2);

    // Reihenfolge in der Spur beibehalten (createClipFromParams hat hinten angehängt)
    track.clips.pop();
    const idx = track.clips.indexOf(c);
    track.clips.splice(idx + 1, 0, newClip);
    return newClip;
}

export function splitClipAtPlayhead() {
    const pos = state.playheadPos;
    const hits = c => c.buffer && pos > c.start && pos < c.start + c.duration;
    const marked = Array.from(state.selectedClips).filter(hits);
    const any = marked.length > 0 || state.tracks.some(t => t.clips.some(hits));
    if (!any) return;

    pushUndoState();
    let didSplit = false;

    if (marked.length > 0) {
        // Nur die markierten Clips – keine Link-Propagation (wie bisher)
        marked.forEach(c => { if (splitClipInternal(c.track, c, pos)) didSplit = true; });
    } else {
        const handledLinks = new Set();
        state.tracks.forEach(track => {
            for (const c of track.clips.slice()) {
                if (!hits(c)) continue;
                if (state.linkLogicEnabled && c.linkId != null) {
                    if (handledLinks.has(c.linkId)) continue;
                    handledLinks.add(c.linkId);
                    const oldId = c.linkId;
                    const newId = state.linkCounter++;
                    state.tracks.forEach(t => {
                        t.clips.slice().forEach(other => {
                            if (other.linkId === oldId && hits(other)) {
                                const nc = splitClipInternal(t, other, pos);
                                if (nc) { nc.linkId = newId; didSplit = true; }
                            }
                        });
                    });
                } else if (splitClipInternal(track, c, pos)) {
                    didSplit = true;
                }
                // Früher wurde pro Spur nur der erste Clip geteilt – überlappende Clips blieben ganz.
            }
        });
    }

    if (didSplit && state.isPlaying) restartPlaybackFromCurrentPosition();
}

/* -----------------------------------------------------------
   Aufräumen / Projektende
----------------------------------------------------------- */

/** Entfernt Clips, deren DOM nicht mehr existiert oder deren Daten ungültig sind. */
export function prunePhantomClips() {
    let removed = 0;
    state.tracks.forEach(track => {
        const before = track.clips.length;
        track.clips = track.clips.filter(c => {
            if (!c || !c.div || !c.div.isConnected) return false;
            if (c.track !== track) c.track = track;
            if (typeof c.duration !== "number" || !(c.duration > 0)) {
                if (c.div.parentNode) c.div.parentNode.removeChild(c.div);
                return false;
            }
            if (!(c.start >= 0)) c.start = 0;
            if (!(c.offset >= 0)) c.offset = 0;
            return true;
        });
        removed += before - track.clips.length;
    });
    if (removed > 0) console.warn("Pruned phantom clips:", removed);
    return removed;
}

export function getProjectEndTime() {
    prunePhantomClips();
    let maxEnd = 0;
    state.tracks.forEach(track => track.clips.forEach(clip => {
        if (!clip.buffer) return;
        const end = clip.start + clip.duration;
        if (end > maxEnd) maxEnd = end;
    }));
    return maxEnd;
}

export function allClips() {
    const out = [];
    state.tracks.forEach(t => t.clips.forEach(c => out.push(c)));
    return out;
}

export function deselectAll() {
    clearSelection();
}
