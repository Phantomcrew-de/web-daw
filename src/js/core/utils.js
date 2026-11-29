/**
 * Reine Hilfsfunktionen ohne DOM-Abhängigkeit (in Node testbar).
 */

export function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
}

export function isFiniteNumber(v) {
    return typeof v === "number" && Number.isFinite(v);
}

/** Zahl aus beliebigem Wert, mit Fallback und Grenzen. */
export function toNumber(v, fallback, min = -Infinity, max = Infinity) {
    const n = typeof v === "number" ? v : parseFloat(v);
    if (!Number.isFinite(n)) return fallback;
    return clamp(n, min, max);
}

/**
 * Zeitanzeige. Unter einer Stunde wie bisher "mm:ss.mmm",
 * ab einer Stunde "h:mm:ss.mmm" (früher wurde daraus z. B. "75:12.345").
 */
export function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const totalMs = Math.round(sec * 1000);
    const ms = totalMs % 1000;
    const totalS = Math.floor(totalMs / 1000);
    const s = totalS % 60;
    const totalM = Math.floor(totalS / 60);
    const m = totalM % 60;
    const h = Math.floor(totalM / 60);
    const ss = String(s).padStart(2, "0") + "." + String(ms).padStart(3, "0");
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${ss}`;
    return `${String(totalM).padStart(2, "0")}:${ss}`;
}

/** Kurzform fürs Zeitlineal. step = Abstand der Beschriftung in Sekunden. */
export function formatRulerTime(sec, step) {
    if (sec < 0) sec = 0;
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    let sStr;
    if (step < 0.1) sStr = s.toFixed(2).padStart(5, "0");
    else if (step < 1) sStr = s.toFixed(1).padStart(4, "0");
    else sStr = String(Math.round(s) % 60).padStart(2, "0");
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${sStr}`;
    return `${m}:${sStr}`;
}

export function getDateStamp(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

/** Dateinamen-sicherer Name (keine Pfadtrenner, keine Steuerzeichen). */
export function safeFileName(name, fallback = "phantomcrew_project") {
    const s = String(name == null ? "" : name)
        .normalize("NFKC")
        .replace(/[^a-z0-9_\-]+/gi, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 80);
    return s || fallback;
}

/**
 * Freitext bereinigen: Steuerzeichen entfernen, Länge begrenzen.
 * Ausgabe erfolgt im UI ausschließlich über textContent – das hier ist
 * zusätzliche Eingabevalidierung (Defense in Depth).
 */
export function sanitizeText(value, maxLen = 200) {
    return String(value == null ? "" : value)
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
        .slice(0, maxLen);
}

/** Einzeilig (für Spurnamen, Projektnamen, EDL-Felder). */
export function sanitizeLine(value, maxLen = 80) {
    return sanitizeText(value, maxLen * 2).replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen);
}

const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)|var\(--pc-red\))$/i;

/** Nur harmlose Farbangaben zulassen (Marker-Farben aus Projekt-/EDL-Dateien). */
export function sanitizeCssColor(value, fallback = "var(--pc-red)") {
    if (typeof value !== "string") return fallback;
    const v = value.trim();
    return COLOR_RE.test(v) ? v : fallback;
}

export const CLIP_COLORS = ["orange", "red", "green", "yellow", "purple", "pink", "blue"];

export function sanitizeClipColor(value) {
    return CLIP_COLORS.includes(value) ? value : null;
}

/** Kleiner Promise-Yield, damit lange Schleifen die UI nicht einfrieren. */
export function yieldToUi() {
    return new Promise(resolve => setTimeout(resolve, 0));
}
