/**
 * Timeline-Marker: Modell, Darstellung (virtualisiert), Auswahl, Ziehen, Tooltip, Editor.
 */
import { state, markDirty } from "../core/state.js";
import { $, el } from "../core/dom.js";
import { sanitizeCssColor, sanitizeText } from "../core/utils.js";
import { pushUndoState, cancelUndoState } from "../core/undo.js";
import { requestRender } from "../core/scheduler.js";
import { timeToViewX, clientXToTime, ensureTimelineCovers } from "../timeline/view.js";
import { snap } from "../timeline/grid.js";
import { setPlayhead, ensurePlayheadVisibleManual, restartPlaybackFromCurrentPosition } from "../audio/playback.js";

export const MARKER_COLOR_PRESETS = [
    { key: "red", label: "Rot", css: "var(--pc-red)" },
    { key: "blue", label: "Blau", css: "rgba(52, 152, 219, 0.95)" },
    { key: "cyan", label: "Cyan", css: "rgba(0, 188, 212, 0.95)" },
    { key: "green", label: "Grün", css: "rgba(46, 204, 113, 0.95)" },
    { key: "mint", label: "Mint", css: "rgba(152, 255, 182, 0.95)" },
    { key: "yellow", label: "Gelb", css: "rgba(241, 196, 15, 0.95)" },
    { key: "lemon", label: "Lemon", css: "rgba(255, 241, 118, 0.95)" },
    { key: "sand", label: "Sand", css: "rgba(212, 180, 131, 0.95)" },
    { key: "cream", label: "Cream", css: "rgba(255, 250, 220, 0.95)" },
    { key: "cocoa", label: "Cocoa", css: "rgba(121, 85, 72, 0.95)" },
    { key: "pink", label: "Pink", css: "rgba(255, 105, 180, 0.95)" },
    { key: "rose", label: "Rose", css: "rgba(255, 138, 128, 0.95)" },
    { key: "fuchsia", label: "Fuchsia", css: "rgba(255, 0, 255, 0.95)" },
    { key: "lavender", label: "Lavender", css: "rgba(181, 126, 220, 0.95)" },
    { key: "purple", label: "Lila", css: "rgba(155, 89, 182, 0.95)" },
    { key: "sky", label: "Sky", css: "rgba(135, 206, 235, 0.95)" }
];

const norm = s => String(s || "").toLowerCase().replace(/\s+/g, "");
let tooltip = null;
let drag = null;
let editing = null;

/* -----------------------------------------------------------
   Tooltip
----------------------------------------------------------- */
function ensureTooltip() {
    if (!tooltip) {
        tooltip = el("div", { className: "marker-tooltip" });
        document.body.appendChild(tooltip);
    }
    return tooltip;
}

function positionTooltip(e) {
    const t = ensureTooltip();
    const margin = 8;
    let x = e.clientX + margin;
    let y = e.clientY + margin;
    t.style.left = x + "px";
    t.style.top = y + "px";
    const r = t.getBoundingClientRect();
    if (r.right + margin > window.innerWidth) x = window.innerWidth - r.width - margin;
    if (r.bottom + margin > window.innerHeight) y = window.innerHeight - r.height - margin;
    t.style.left = x + "px";
    t.style.top = y + "px";
}

function showTooltip(marker, e) {
    if (!marker.comment) return;
    const t = ensureTooltip();
    t.textContent = marker.comment;
    t.style.display = "block";
    positionTooltip(e);
}

export function hideMarkerTooltip() {
    if (tooltip) tooltip.style.display = "none";
}

/* -----------------------------------------------------------
   Auswahl
----------------------------------------------------------- */
export function setMarkerSelected(marker, selected) {
    if (!marker) return;
    if (selected) state.selectedMarkers.add(marker);
    else state.selectedMarkers.delete(marker);
    marker.element.classList.toggle("selected", !!selected);
}

export function clearMarkerSelection() {
    state.selectedMarkers.forEach(m => m.element.classList.remove("selected"));
    state.selectedMarkers.clear();
    state.markerSelectionAnchor = null;
}

function sortedMarkers() {
    return [...state.markers].sort((a, b) => a.time - b.time);
}

function handleMarkerClick(e, marker) {
    if (e.ctrlKey || e.metaKey) {
        const was = state.selectedMarkers.has(marker);
        setMarkerSelected(marker, !was);
        if (!was && !state.markerSelectionAnchor) state.markerSelectionAnchor = marker;
        return;
    }
    if (e.shiftKey && state.markerSelectionAnchor) {
        const sorted = sortedMarkers();
        const a = sorted.indexOf(state.markerSelectionAnchor);
        const b = sorted.indexOf(marker);
        const anchor = state.markerSelectionAnchor;
        clearMarkerSelection();
        state.markerSelectionAnchor = anchor;
        if (a !== -1 && b !== -1) {
            for (let i = Math.min(a, b); i <= Math.max(a, b); i++) setMarkerSelected(sorted[i], true);
        } else {
            setMarkerSelected(marker, true);
        }
        return;
    }
    clearMarkerSelection();
    setMarkerSelected(marker, true);
    state.markerSelectionAnchor = marker;
}

/* -----------------------------------------------------------
   Ziehen
----------------------------------------------------------- */
function startMarkerDrag(e, marker) {
    e.preventDefault();
    e.stopPropagation();
    if (!state.selectedMarkers.has(marker)) {
        clearMarkerSelection();
        setMarkerSelected(marker, true);
        state.markerSelectionAnchor = marker;
    }
    const list = Array.from(state.selectedMarkers);
    drag = {
        markers: list,
        baseTimes: list.map(m => m.time),
        refBase: marker.time,
        grab: clientXToTime(e.clientX) - marker.time,
        undo: pushUndoState(),
        moved: false
    };
    window.addEventListener("mousemove", onDragMove);
    window.addEventListener("mouseup", onDragUp);
}

function onDragMove(e) {
    if (!drag) return;
    let t = Math.max(0, clientXToTime(e.clientX) - drag.grab);
    t = Math.max(0, snap(t));
    const delta = t - drag.refBase;
    drag.markers.forEach((m, i) => {
        const nt = Math.max(0, drag.baseTimes[i] + delta);
        if (nt !== m.time) { m.time = nt; drag.moved = true; }
    });
    requestRender();
}

function onDragUp() {
    window.removeEventListener("mousemove", onDragMove);
    window.removeEventListener("mouseup", onDragUp);
    if (drag && !drag.moved) cancelUndoState(drag.undo);
    else markDirty();
    drag = null;
}

/* -----------------------------------------------------------
   Erzeugen / Löschen
----------------------------------------------------------- */
export function createTimelineMarker(timeSeconds, colorCss, comment) {
    const layer = $("markerLayer");
    const color = sanitizeCssColor(colorCss || "var(--pc-red)");
    const div = el("div", { className: "timeline-marker offscreen" });
    div.style.backgroundColor = color;
    const head = el("div", { className: "marker-head" });
    div.appendChild(head);

    const marker = {
        time: Math.max(0, Number(timeSeconds) || 0),
        color,
        comment: sanitizeText(comment || "", 1000),
        element: div
    };

    head.addEventListener("mousedown", e => {
        if (e.button !== 0) return;
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
            // Auswahl schon auf mousedown, sonst zerstört der folgende click die Range-Auswahl
            e.preventDefault();
            e.stopPropagation();
            marker.__suppressClick = true;
            handleMarkerClick(e, marker);
            return;
        }
        startMarkerDrag(e, marker);
    });
    const onClick = e => {
        e.stopPropagation();
        if (marker.__suppressClick) { marker.__suppressClick = false; return; }
        handleMarkerClick(e, marker);
    };
    head.addEventListener("click", onClick);
    div.addEventListener("click", onClick);
    div.addEventListener("mouseenter", e => showTooltip(marker, e));
    div.addEventListener("mousemove", e => { if (tooltip && tooltip.style.display === "block") positionTooltip(e); });
    div.addEventListener("mouseleave", hideMarkerTooltip);
    div.addEventListener("dblclick", e => { e.stopPropagation(); openMarkerEditor(marker); });

    layer.appendChild(div);
    state.markers.push(marker);
    ensureTimelineCovers(marker.time);
    markDirty();
    requestRender();
    return marker;
}

function removeMarkerDom(m) {
    if (m.element && m.element.parentNode) m.element.parentNode.removeChild(m.element);
}

export function clearAllMarkers() {
    state.markers.forEach(removeMarkerDom);
    state.markers.length = 0;
    clearMarkerSelection();
    hideMarkerTooltip();
}

export function deleteSelectedMarkers() {
    if (!state.selectedMarkers.size) return;
    pushUndoState();
    const del = new Set(state.selectedMarkers);
    clearMarkerSelection();
    hideMarkerTooltip();
    del.forEach(removeMarkerDom);
    state.markers = state.markers.filter(m => !del.has(m));
    requestRender();
}

export function addMarkerAtPlayhead() {
    pushUndoState();
    const t = Math.max(0, snap(state.playheadPos));
    const m = createTimelineMarker(t, null, "");
    clearMarkerSelection();
    setMarkerSelected(m, true);
    state.markerSelectionAnchor = m;
}

export function copySelectedMarkersToPlayhead() {
    if (!state.selectedMarkers.size) return;
    const sorted = Array.from(state.selectedMarkers).sort((a, b) => a.time - b.time);
    const offset = state.playheadPos - sorted[0].time;
    pushUndoState();
    const created = sorted.map(m => createTimelineMarker(Math.max(0, snap(m.time + offset)), m.color, m.comment));
    clearMarkerSelection();
    created.forEach(m => setMarkerSelected(m, true));
    state.markerSelectionAnchor = created[created.length - 1] || null;
}

/** Alt+M / Alt+Shift+M (Funktionen fehlten bisher → ReferenceError) */
export function jumpToNextMarker() {
    const next = sortedMarkers().find(m => m.time > state.playheadPos + 1e-6);
    if (next) jumpTo(next.time);
}

export function jumpToPreviousMarker() {
    const prev = sortedMarkers().reverse().find(m => m.time < state.playheadPos - 1e-6);
    if (prev) jumpTo(prev.time);
}

function jumpTo(t) {
    setPlayhead(t);
    ensurePlayheadVisibleManual();
    if (state.isPlaying) restartPlaybackFromCurrentPosition();
}

/* -----------------------------------------------------------
   Darstellung (nur sichtbare Marker im DOM anzeigen)
----------------------------------------------------------- */
export function renderMarkers(vw) {
    for (const m of state.markers) {
        const x = timeToViewX(m.time);
        const visible = x >= -12 && x <= vw + 12;
        if (visible) {
            if (m.__hidden !== false) { m.element.classList.remove("offscreen"); m.__hidden = false; }
            const px = Math.round(x);
            if (m.__x !== px) { m.element.style.transform = `translateX(${px}px)`; m.__x = px; }
            if (m.__color !== m.color) { m.element.style.backgroundColor = m.color; m.__color = m.color; }
        } else if (m.__hidden !== true) {
            m.element.classList.add("offscreen");
            m.__hidden = true;
        }
    }
}

/* -----------------------------------------------------------
   Marker-Editor (Popup)
----------------------------------------------------------- */
function renderColorRow(selectedCss) {
    const row = $("markerColorRow");
    row.replaceChildren();
    const sel = norm(selectedCss);
    MARKER_COLOR_PRESETS.forEach(p => {
        const sw = el("div", { className: "marker-swatch", title: p.label, role: "button", tabIndex: 0 });
        sw.style.background = p.css;
        if (norm(p.css) === sel) sw.classList.add("selected");
        const choose = () => {
            row.querySelectorAll(".marker-swatch").forEach(x => x.classList.remove("selected"));
            sw.classList.add("selected");
            if (editing) editing.pendingColor = p.css;
        };
        sw.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); choose(); });
        sw.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(); } });
        row.appendChild(sw);
    });
}

export function openMarkerEditor(marker) {
    if (!marker) return;
    clearMarkerSelection();
    setMarkerSelected(marker, true);
    state.markerSelectionAnchor = marker;
    const preset = MARKER_COLOR_PRESETS.find(p => norm(p.css) === norm(marker.color)) || MARKER_COLOR_PRESETS[0];
    editing = { marker, pendingColor: marker.color };
    const input = $("markerEditNameInput");
    input.value = marker.comment || "";
    renderColorRow(preset.css);
    $("markerEditOverlay").style.display = "flex";
    setTimeout(() => { try { input.focus(); input.select(); } catch (_) { /* ok */ } }, 0);
}

export function closeMarkerEditor() {
    $("markerEditOverlay").style.display = "none";
    editing = null;
}

function saveMarkerEditor() {
    if (!editing) return closeMarkerEditor();
    const { marker, pendingColor } = editing;
    const newName = sanitizeText($("markerEditNameInput").value, 1000);
    const newColor = sanitizeCssColor(pendingColor);
    if (newName !== marker.comment || norm(newColor) !== norm(marker.color)) {
        pushUndoState();
        marker.comment = newName;
        marker.color = newColor;
        if (tooltip && tooltip.style.display === "block") tooltip.textContent = marker.comment;
        requestRender();
    }
    closeMarkerEditor();
}

export function initMarkerEditor() {
    const overlay = $("markerEditOverlay");
    $("btnMarkerEditClose").addEventListener("click", e => { e.preventDefault(); closeMarkerEditor(); });
    $("btnMarkerEditCancel").addEventListener("click", e => { e.preventDefault(); closeMarkerEditor(); });
    $("btnMarkerEditSave").addEventListener("click", e => { e.preventDefault(); saveMarkerEditor(); });
    overlay.addEventListener("mousedown", e => { if (e.target === overlay) closeMarkerEditor(); });
    overlay.addEventListener("keydown", e => {
        if (e.key === "Escape") { e.preventDefault(); closeMarkerEditor(); }
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveMarkerEditor(); }
    });
    $("markerEditNameInput").addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); saveMarkerEditor(); }
        if (e.key === "Escape") { e.preventDefault(); closeMarkerEditor(); }
    });
}
