/**
 * EDL-Marker (DaVinci-Resolve-kompatibel): Parsen und Erzeugen. Rein, ohne DOM.
 */
import { sanitizeText, sanitizeLine } from "../core/utils.js";

export const EDL_MAX_BYTES = 5 * 1024 * 1024;
export const EDL_MAX_MARKERS = 20000;

const EDL_COLORS = {
    ResolveColorBlue: "rgba(52, 152, 219, 0.95)",
    ResolveColorCyan: "rgba(0, 188, 212, 0.95)",
    ResolveColorGreen: "rgba(46, 204, 113, 0.95)",
    ResolveColorYellow: "rgba(241, 196, 15, 0.95)",
    ResolveColorRed: "var(--pc-red)",
    ResolveColorPink: "rgba(255, 105, 180, 0.95)",
    ResolveColorFuchsia: "rgba(255, 0, 255, 0.95)",
    ResolveColorLavender: "rgba(181, 126, 220, 0.95)",
    ResolveColorSky: "rgba(135, 206, 235, 0.95)",
    ResolveColorSand: "rgba(212, 180, 131, 0.95)",
    ResolveColorCocoa: "rgba(121, 85, 72, 0.95)",
    ResolveColorPurple: "rgba(155, 89, 182, 0.95)",
    ResolveColorRose: "rgba(255, 138, 128, 0.95)",
    ResolveColorMint: "rgba(152, 255, 182, 0.95)",
    ResolveColorLemon: "rgba(255, 241, 118, 0.95)",
    ResolveColorCream: "rgba(255, 250, 220, 0.95)"
};

const PALETTE = [
    ["ResolveColorBlue", [52, 152, 219]], ["ResolveColorCyan", [0, 188, 212]],
    ["ResolveColorGreen", [46, 204, 113]], ["ResolveColorYellow", [241, 196, 15]],
    ["ResolveColorRed", [255, 80, 80]], ["ResolveColorPink", [255, 105, 180]],
    ["ResolveColorFuchsia", [255, 0, 255]], ["ResolveColorLavender", [181, 126, 220]],
    ["ResolveColorSky", [135, 206, 235]], ["ResolveColorSand", [212, 180, 131]],
    ["ResolveColorCocoa", [121, 85, 72]], ["ResolveColorPurple", [155, 89, 182]],
    ["ResolveColorRose", [255, 138, 128]], ["ResolveColorMint", [152, 255, 182]],
    ["ResolveColorLemon", [255, 241, 118]], ["ResolveColorCream", [255, 250, 220]]
];

export function mapEdlColorToCss(name) {
    return EDL_COLORS[name] || "var(--pc-red)";
}

export function mapCssToEdlColorName(css) {
    const n = String(css || "").toLowerCase().replace(/\s+/g, "");
    if (!n || n.includes("var(--pc-red)") || n.includes("#ff5050")) return "ResolveColorRed";
    let rgb = null;
    const m = n.match(/^rgba?\((\d+),(\d+),(\d+)/);
    if (m) rgb = [+m[1], +m[2], +m[3]];
    const hex = n.match(/^#([0-9a-f]{6})/);
    if (hex) rgb = [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16));
    if (!rgb) return "ResolveColorRed";
    let best = "ResolveColorRed", bestD = Infinity;
    for (const [name, c] of PALETTE) {
        const d = (rgb[0] - c[0]) ** 2 + (rgb[1] - c[1]) ** 2 + (rgb[2] - c[2]) ** 2;
        if (d < bestD) { bestD = d; best = name; }
    }
    return best;
}

export function timecodeToSeconds(tc, fps) {
    const m = /^(\d{2}):(\d{2}):(\d{2})[:;](\d{2})$/.exec(String(tc).trim());
    if (!m) return 0;
    const f = parseFloat(fps) || 25;
    return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / f;
}

export function secondsToTimecode(seconds, fps) {
    const f = Math.max(1, Math.round(parseFloat(fps) || 25));
    const total = Math.max(0, Math.round((seconds || 0) * f));
    const hh = Math.floor(total / (f * 3600));
    const mm = Math.floor((total % (f * 3600)) / (f * 60));
    const ss = Math.floor((total % (f * 60)) / f);
    const ff = total % f;
    const p = n => String(n).padStart(2, "0");
    return `${p(hh)}:${p(mm)}:${p(ss)}:${p(ff)}`;
}

/** EDL-Text → Marker [{time, color, comment}] */
export function parseEdlMarkers(text, fps) {
    const lines = String(text).split(/\r?\n/);
    const out = [];
    for (let i = 0; i < lines.length && out.length < EDL_MAX_MARKERS; i++) {
        const line = lines[i];
        if (!/^\d{3,6}\s+/.test(line)) continue;
        const tcs = line.match(/\d{2}:\d{2}:\d{2}[:;]\d{2}/g);
        if (!tcs || !tcs.length) continue;
        // In Resolve-Marker-EDLs ist das 3. Timecode-Feld Record-In
        const recIn = tcs.length >= 4 ? tcs[2] : tcs[tcs.length - 1];
        const time = timecodeToSeconds(recIn, fps);

        let colorName = null;
        let comment = "";
        for (let j = i + 1; j < lines.length; j++) {
            const meta = lines[j].trim();
            if (!meta) continue;
            if (/^\d{3,6}\s+/.test(meta)) break;
            if (meta.startsWith("|") || meta.startsWith("* |") || meta.startsWith("*|")) {
                const c = meta.match(/C:([^|]+)/);
                if (c) colorName = c[1].trim();
                const mm = meta.match(/M:([^|]*)/);
                if (mm) comment = mm[1].trim();
            } else if (/^\*\s*FROM CLIP NAME:/i.test(meta) && !comment) {
                comment = meta.replace(/^\*\s*FROM CLIP NAME:\s*/i, "");
            }
            break;
        }
        out.push({ time, color: mapEdlColorToCss(colorName), comment: sanitizeText(comment, 1000) });
    }
    return out;
}

/** Marker → EDL-Text */
export function buildEdl(markers, fps, title) {
    const lines = [`TITLE: ${sanitizeLine(title, 80) || "Phantomcrew_Markers"}`, "FCM: NON-DROP FRAME", ""];
    [...markers].sort((a, b) => (a.time || 0) - (b.time || 0)).forEach((m, idx) => {
        const num = String(idx + 1).padStart(3, "0");
        const tc = secondsToTimecode(m.time || 0, fps);
        const tcOut = secondsToTimecode((m.time || 0) + 1 / (parseFloat(fps) || 25), fps);
        lines.push(`${num}  001      V     C        ${tc} ${tcOut} ${tc} ${tcOut} `);
        // "|" würde die Felder zerstören
        const comment = sanitizeLine(m.comment || "", 500).replace(/\|/g, "/");
        lines.push(` |C:${mapCssToEdlColorName(m.color)} |M:${comment} |D:1`);
        lines.push("");
    });
    return lines.join("\n");
}
