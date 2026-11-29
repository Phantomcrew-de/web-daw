/**
 * Tastaturkürzel.
 *  Leertaste        Play/Pause          Entf/Backspace  Auswahl löschen
 *  M                Marker setzen       Shift+M         Marker an Playhead kopieren
 *  Alt+M / Alt+⇧+M  nächster/vorheriger Marker
 *  Strg/⌘+A/C/V/Z/Y Alles wählen, Kopieren, Einfügen, Undo, Redo
 *  B                Split am Playhead
 *  ←/→ 50 ms, ⇧←/⇧→ 1 Takt, ↑/↓ Clip-Grenzen, ⇧↑ Anfang, ⇧↓ Ende
 */
import { state } from "../core/state.js";
import { isTypingTarget } from "../core/dom.js";
import { isHelpOpen } from "./help.js";
import { pushUndoState, undo, redo } from "../core/undo.js";
import { togglePlayback, setPlayhead, ensurePlayheadVisibleManual, restartPlaybackFromCurrentPosition } from "../audio/playback.js";
import { deleteSelection, splitClipAtPlayhead, createClipFromParams, copyClipProps, getProjectEndTime } from "../clips/clips.js";
import { selectAllClips, selectClip } from "../clips/selection.js";
import { snap } from "../timeline/grid.js";
import {
    deleteSelectedMarkers, addMarkerAtPlayhead, copySelectedMarkersToPlayhead,
    jumpToNextMarker, jumpToPreviousMarker
} from "../markers/markers.js";

function movePlayhead(t) {
    setPlayhead(Math.max(0, t));
    ensurePlayheadVisibleManual();
    if (state.isPlaying) restartPlaybackFromCurrentPosition();
}

function copyClip() {
    const c = state.selectedClip;
    if (!c || !c.buffer) return;
    state.copiedClipData = {
        buffer: c.buffer, offset: c.offset, duration: c.duration, fadeIn: c.fadeIn, fadeOut: c.fadeOut,
        props: { ...c, eq3Settings: { ...c.eq3Settings }, linkId: null }
    };
}

function pasteClip() {
    const d = state.copiedClipData;
    if (!d) return;
    const track = state.selectedClip ? state.selectedClip.track : (state.armedTrack || state.tracks[state.tracks.length - 1]);
    if (!track) return;
    pushUndoState();
    const nc = createClipFromParams(d.buffer, snap(state.playheadPos), d.offset, d.duration, track, d.fadeIn, d.fadeOut);
    copyClipProps(d.props, nc);
    nc.linkId = null;
    selectClip(nc);
}

const MODALS = ["dialogOverlay", "settingsOverlay", "exportOverlay", "markerEditOverlay",
    "globalImportOverlay", "importModeOverlay", "loadingOverlay"];

/** Solange ein Dialog offen ist, keine Editor-Kürzel (z. B. Entf löschte sonst Clips im Hintergrund). */
function modalOpen() {
    if (isHelpOpen()) return true;
    return MODALS.some(id => {
        const n = document.getElementById(id);
        return n && n.style.display === "flex";
    });
}

function clipBoundaries() {
    const b = [];
    state.tracks.forEach(t => t.clips.forEach(c => { if (c.buffer) { b.push(c.start, c.start + c.duration); } }));
    return b.sort((a, c) => a - c);
}

export function initKeyboard() {
    window.addEventListener("keydown", e => {
        if (modalOpen()) return;
        // Bugfix: Nach einem Klick auf einen Toolbar-Button hatte dieser den Fokus und
        // alle Kürzel (Leertaste, Strg+Z …) waren bis zum nächsten Klick ins Leere tot.
        const tgt = e.target;
        const buttonLike = tgt && (tgt.tagName === "BUTTON" ||
            (tgt.tagName === "INPUT" && (tgt.type === "checkbox" || tgt.type === "radio")));
        if (buttonLike) {
            if (e.key === "Enter") return;               // Button normal auslösen
            if (e.code === "Space") e.target.blur();     // Leertaste = Play/Pause, nicht Button
        } else if (isTypingTarget(e.target)) {
            return;
        }
        const ctrl = e.ctrlKey || e.metaKey;

        if (e.code === "Space") {
            e.preventDefault();
            togglePlayback();
            return;
        }
        if (e.key === "Delete" || e.key === "Backspace") {
            e.preventDefault();
            if (state.selectedMarkers.size) deleteSelectedMarkers();
            else deleteSelection();
            return;
        }
        if (e.code === "KeyM" && !ctrl) {
            e.preventDefault();
            if (e.altKey) { if (e.shiftKey) jumpToPreviousMarker(); else jumpToNextMarker(); }
            else if (e.shiftKey) copySelectedMarkersToPlayhead();
            else addMarkerAtPlayhead();
            return;
        }
        if (ctrl && e.code === "KeyA") { e.preventDefault(); selectAllClips(); return; }
        if (ctrl && !e.shiftKey && (e.key === "z" || e.key === "Z")) { e.preventDefault(); undo(); return; }
        if (ctrl && (e.key === "y" || e.key === "Y" || (e.shiftKey && (e.key === "z" || e.key === "Z")))) {
            e.preventDefault(); redo(); return;
        }
        if (ctrl && e.code === "KeyC") { copyClip(); return; }
        if (ctrl && e.code === "KeyV") { e.preventDefault(); pasteClip(); return; }
        if (!ctrl && !e.altKey && e.code === "KeyB") { e.preventDefault(); splitClipAtPlayhead(); return; }

        if (ctrl || e.altKey) return;
        const bar = (60 / state.bpm) * 4;
        if (e.shiftKey) {
            if (e.key === "ArrowUp") { e.preventDefault(); movePlayhead(0); }
            else if (e.key === "ArrowDown") { e.preventDefault(); movePlayhead(getProjectEndTime()); }
            else if (e.key === "ArrowRight") { e.preventDefault(); movePlayhead(state.playheadPos + bar); }
            else if (e.key === "ArrowLeft") { e.preventDefault(); movePlayhead(state.playheadPos - bar); }
            return;
        }
        if (e.key === "ArrowRight") { e.preventDefault(); movePlayhead(state.playheadPos + 0.05); return; }
        if (e.key === "ArrowLeft") { e.preventDefault(); movePlayhead(state.playheadPos - 0.05); return; }
        if (e.key === "ArrowDown") {
            e.preventDefault();
            const next = clipBoundaries().find(b => b > state.playheadPos + 1e-6);
            if (next != null) movePlayhead(next);
            return;
        }
        if (e.key === "ArrowUp") {
            e.preventDefault();
            const prev = clipBoundaries().reverse().find(b => b < state.playheadPos - 1e-6);
            if (prev != null) movePlayhead(prev);
        }
    });
}
