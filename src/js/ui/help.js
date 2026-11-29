/**
 * Handbuch: „?“-Button oben rechts öffnet help.html als Overlay über der DAW
 * (die laufende Sitzung bleibt erhalten – wichtig in der Desktop- und Android-App).
 * In der Einzeldatei-Version (file://) gibt es keine help.html daneben → Online-Handbuch im neuen Tab.
 */
import { $ } from "../core/dom.js";

let lastFocus = null;

export function isHelpOpen() {
    const ov = $("helpOverlay");
    return !!(ov && !ov.hidden);
}

export function openHelp() {
    const btn = $("btnHelp");
    const external = btn && btn.dataset.external;
    if (external) {
        window.open(external, "_blank", "noopener,noreferrer");
        return;
    }
    const ov = $("helpOverlay");
    const frame = $("helpFrame");
    if (!ov || !frame) return;
    const theme = document.body.classList.contains("dark-mode") ? "dark" : "light";
    const lang = (navigator.language || "de").toLowerCase().startsWith("de") ? "de" : "en";
    const url = `help.html?embed=1&theme=${theme}&lang=${lang}`;
    if (frame.dataset.theme !== theme) {          // erst beim ersten Öffnen laden, danach behalten (Scrollposition)
        frame.dataset.theme = theme;
        frame.src = url;
    }
    lastFocus = document.activeElement;
    ov.hidden = false;
    setTimeout(() => { try { frame.focus(); } catch (_) { /* ok */ } }, 0);
}

export function closeHelp() {
    const ov = $("helpOverlay");
    if (!ov || ov.hidden) return;
    ov.hidden = true;
    const back = lastFocus && document.contains(lastFocus) ? lastFocus : $("btnHelp");
    if (back && back.focus) back.focus();
    lastFocus = null;
}

export function initHelp() {
    const btn = $("btnHelp");
    if (!btn) return;
    btn.addEventListener("click", openHelp);
    const ov = $("helpOverlay");
    if (ov) {
        $("btnHelpClose").addEventListener("click", closeHelp);
        ov.addEventListener("click", e => { if (e.target === e.currentTarget) closeHelp(); });
    }

    window.addEventListener("keydown", e => {
        if (e.key === "Escape" && isHelpOpen()) { e.preventDefault(); closeHelp(); }
        else if (e.key === "F1") { e.preventDefault(); isHelpOpen() ? closeHelp() : openHelp(); }
    });
    // Esc innerhalb des Handbuchs: nur Nachrichten aus dem eigenen iframe und vom eigenen Ursprung annehmen
    window.addEventListener("message", e => {
        const frame = $("helpFrame");
        if (!frame || e.source !== frame.contentWindow) return;
        if (location.origin !== "null" && e.origin !== location.origin) return;
        if (e.data && e.data.type === "pc-help-close") closeHelp();
    });
}
