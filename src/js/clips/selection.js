/**
 * Clip-Auswahl (Einzel-, Mehrfach-, Rahmenauswahl).
 */
import { state } from "../core/state.js";

export function clearSelection() {
    state.selectedClips.forEach(c => c.div && c.div.classList.remove("selected"));
    state.selectedClips.clear();
    state.selectedClip = null;
}

/** Clip-Auswahl hebt eine Marker-Auswahl auf (sonst löschte Entf den Marker statt des Clips). */
function clearMarkers() {
    if (!state.selectedMarkers.size) return;
    state.selectedMarkers.forEach(m => m.element && m.element.classList.remove("selected"));
    state.selectedMarkers.clear();
    state.markerSelectionAnchor = null;
}

export function selectClip(clip, add = false) {
    clearMarkers();
    if (!add) clearSelection();
    state.selectedClips.add(clip);
    state.selectedClip = clip;
    clip.div.classList.add("selected");
}

export function addToSelection(clip) {
    clearMarkers();
    state.selectedClips.add(clip);
    state.selectedClip = clip;
    clip.div.classList.add("selected");
}

export function toggleClipInSelection(clip) {
    if (state.selectedClips.has(clip)) {
        state.selectedClips.delete(clip);
        clip.div.classList.remove("selected");
        if (state.selectedClip === clip) state.selectedClip = null;
    } else {
        addToSelection(clip);
    }
}

export function selectAllClips() {
    clearSelection();
    state.tracks.forEach(t => t.clips.forEach(c => addToSelection(c)));
}

export function selectionTargets(baseClip) {
    return state.selectedClips.size ? Array.from(state.selectedClips) : [baseClip];
}
