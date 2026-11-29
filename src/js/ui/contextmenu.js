/**
 * Kontextmenü für Clips (Rechtsklick / Longpress).
 */
import { state } from "../core/state.js";
import { el } from "../core/dom.js";
import { on } from "../core/events.js";
import { pushUndoState } from "../core/undo.js";
import { deleteSelection, duplicateClip, setClipColorOnTargets, toggleClipFlag } from "../clips/clips.js";
import { selectionTargets } from "../clips/selection.js";
import { downloadClipWav } from "../io/export.js";
import {
    openNormalizeDialog, openEQ3Dialog, openReverseDialog, openPhaseDialog, openSaturationDialog,
    openDistortionDialog, openEchoDialog, openReverbDialog, openCompressorDialog, openExpanderDialog
} from "../fx/dialogs.js";

let menu = null;
let subMenu = null;

export function hideContextMenu() {
    if (subMenu) subMenu.remove();
    subMenu = null;
    if (menu) menu.remove();
    menu = null;
}

function keepInViewport(node) {
    requestAnimationFrame(() => {
        if (!node.isConnected) return;
        const r = node.getBoundingClientRect();
        let left = r.left, top = r.top;
        if (r.right > window.innerWidth) left = Math.max(0, window.innerWidth - r.width - 5);
        if (r.bottom > window.innerHeight) top = Math.max(0, window.innerHeight - r.height - 5);
        node.style.left = left + "px";
        node.style.top = top + "px";
    });
}

export function showContextMenu(x, y, clip) {
    hideContextMenu();
    menu = el("div", { id: "contextMenu", role: "menu" });

    const addItem = (label, handler, visible = true) => {
        if (!visible) return;
        const item = el("div", { text: label, role: "menuitem" });
        item.addEventListener("click", e => {
            e.stopPropagation();
            hideContextMenu();
            handler();
        });
        menu.appendChild(item);
    };

    const addSubmenu = (label, entries) => {
        const item = el("div", { text: label + " ▸", role: "menuitem" });
        const open = () => {
            if (subMenu) subMenu.remove();
            subMenu = el("div", { className: "contextSubMenu", role: "menu" });
            entries.forEach(en => {
                const sub = el("div", { text: en.label, role: "menuitem" });
                sub.addEventListener("click", e => { e.stopPropagation(); hideContextMenu(); en.handler(); });
                subMenu.appendChild(sub);
            });
            document.body.appendChild(subMenu);
            const r = item.getBoundingClientRect();
            subMenu.style.left = r.right + "px";
            subMenu.style.top = r.top + "px";
            keepInViewport(subMenu);
        };
        item.addEventListener("mouseenter", open);
        item.addEventListener("click", e => { e.stopPropagation(); open(); });
        item.addEventListener("touchstart", e => { e.stopPropagation(); open(); }, { passive: true });
        menu.appendChild(item);
    };

    const multiple = state.selectedClips.size > 1;
    const othersSelected = multiple || (!state.selectedClips.has(clip) && state.selectedClips.size > 0);
    const targets = selectionTargets(clip);

    addItem("Löschen", () => deleteSelection());
    addItem("Duplizieren", () => { pushUndoState(); duplicateClip(clip, clip.start, clip.track); });
    addItem(clip.muted ? "Unmute (Clip)" : "Mute (Clip)", () => toggleClipFlag(clip, "muted"));
    addItem(clip.marked ? "Markierung entfernen" : "Markieren", () => toggleClipFlag(clip, "marked"));
    addItem("Normalisieren…", () => openNormalizeDialog(targets));
    addItem("EQ3…", () => openEQ3Dialog(targets));
    addItem("Clip downloaden", () => downloadClipWav(clip));
    addItem("Link mit Auswahl", () => {
        const group = new Set(state.selectedClips.size ? state.selectedClips : [clip]);
        group.add(clip);
        if (group.size < 2) return;
        pushUndoState();
        const id = state.linkCounter++;
        group.forEach(c => { c.linkId = id; });
    }, othersSelected);
    addItem("Unlink", () => {
        pushUndoState();
        (multiple ? Array.from(state.selectedClips) : [clip]).forEach(c => { c.linkId = null; });
    }, clip.linkId != null);

    addSubmenu("Farbe", [
        { label: "Standard", handler: () => setClipColorOnTargets(clip, null) },
        { label: "Orange", handler: () => setClipColorOnTargets(clip, "orange") },
        { label: "Rot", handler: () => setClipColorOnTargets(clip, "red") },
        { label: "Grün", handler: () => setClipColorOnTargets(clip, "green") },
        { label: "Gelb", handler: () => setClipColorOnTargets(clip, "yellow") },
        { label: "Lila", handler: () => setClipColorOnTargets(clip, "purple") },
        { label: "Rosa", handler: () => setClipColorOnTargets(clip, "pink") },
        { label: "Blau", handler: () => setClipColorOnTargets(clip, "blue") }
    ]);

    addItem("Reverse…", () => openReverseDialog(clip));
    addItem("Phase invertieren…", () => openPhaseDialog(clip));
    addItem("Saturation…", () => openSaturationDialog(clip));
    addItem("Distortion…", () => openDistortionDialog(clip));
    addItem("Echo…", () => openEchoDialog(clip));
    addItem("Hall…", () => openReverbDialog(clip));
    addItem("Compressor…", () => openCompressorDialog(clip));
    addItem("Expander…", () => openExpanderDialog(clip));

    document.body.appendChild(menu);
    menu.style.left = x + "px";
    menu.style.top = y + "px";
    keepInViewport(menu);
}

export function initContextMenu() {
    on("clip:contextmenu", ({ x, y, clip }) => showContextMenu(x, y, clip));
    on("ui:hide-contextmenu", hideContextMenu);
    window.addEventListener("click", hideContextMenu);
    window.addEventListener("keydown", e => { if (e.key === "Escape") hideContextMenu(); });
    window.addEventListener("blur", hideContextMenu);
}
