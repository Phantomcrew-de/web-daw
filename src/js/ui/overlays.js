/**
 * Lade-Overlay, Export-Fortschritt und einheitliche Fehlermeldungen.
 */
import { $ } from "../core/dom.js";

const ls = { total: null, current: 0 };

function renderLoading() {
    const wrap = $("loadingProgressWrap");
    const bar = $("loadingProgressBar");
    const label = $("loadingProgressLabel");
    if (!wrap || !bar || !label) return;
    if (ls.total != null) {
        wrap.style.display = "block";
        label.style.display = "block";
        const pct = Math.max(0, Math.min(100, (ls.current / ls.total) * 100));
        bar.style.width = pct + "%";
        label.textContent = ls.total === 100 && ls.percent
            ? `${Math.round(pct)} %`
            : `${Math.min(ls.current, ls.total)} / ${ls.total}`;
    } else {
        wrap.style.display = "none";
        label.style.display = "none";
        bar.style.width = "0%";
        label.textContent = "";
    }
}

export function showLoading(message = "Bitte warten …", total = null, current = 0, percent = false) {
    ls.total = Number.isFinite(total) && total > 0 ? total : null;
    ls.current = Number.isFinite(current) ? current : 0;
    ls.percent = percent;
    $("loadingText").textContent = message || "Bitte warten …";
    renderLoading();
    $("loadingOverlay").style.display = "flex";
}

export function setLoadingProgress(current, total = null, message = null) {
    if ($("loadingOverlay").style.display !== "flex") {
        showLoading(message || "Bitte warten …", total, current);
        return;
    }
    if (message != null) $("loadingText").textContent = message;
    if (Number.isFinite(total) && total > 0) ls.total = total;
    if (Number.isFinite(current)) ls.current = current;
    renderLoading();
}

/** Fortschritt 0..1 in Prozent anzeigen */
export function setLoadingFraction(frac, message = null) {
    ls.percent = true;
    setLoadingProgress(Math.round(Math.max(0, Math.min(1, frac)) * 100), 100, message);
}

export function hideLoading() {
    ls.total = null;
    ls.current = 0;
    ls.percent = false;
    $("loadingOverlay").style.display = "none";
}

export function setExportProgress(enabled, percent, text) {
    const c = $("exportProgressContainer");
    if (!c) return;
    if (!enabled) {
        c.style.display = "none";
        $("exportProgressFill").style.width = "0%";
        return;
    }
    c.style.display = "block";
    if (typeof percent === "number") $("exportProgressFill").style.width = Math.max(0, Math.min(100, percent)) + "%";
    if (text) $("exportProgressLabel").textContent = text;
}

/**
 * Fehler anzeigen, ohne interne Details/Stacktraces im UI preiszugeben
 * (Details nur in der Konsole). OWASP A10:2025 Mishandling of Exceptional Conditions.
 */
export function reportError(userMessage, err) {
    if (err) console.error(userMessage, err);
    const detail = err && err.userFacing ? `\n\n${err.message}` : "";
    alert(userMessage + detail);
}

/** Fehler mit einer für Nutzer bestimmten Meldung */
export function userError(message) {
    const e = new Error(message);
    e.userFacing = true;
    return e;
}
