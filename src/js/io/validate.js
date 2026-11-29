/**
 * Validierung und Normalisierung von Projektdateien (.pcdawproj / JSON).
 *
 * Projektdateien sind nicht vertrauenswürdige Eingaben (z. B. per Mail erhalten oder
 * über ?project= geladen). Alles wird auf erwartete Typen, Wertebereiche und Längen
 * begrenzt, bevor es die Anwendung erreicht (OWASP ASVS V1/V2 Input Validation).
 */
import { MAX_PROJECT_SECONDS, DEFAULT_PROJECT_NAME } from "../core/state.js";
import { toNumber, sanitizeLine, sanitizeText, sanitizeCssColor, sanitizeClipColor } from "../core/utils.js";

export const LIMITS = Object.freeze({
    projectJsonBytes: 50 * 1024 * 1024,
    zipTotalUncompressed: 8 * 1024 * 1024 * 1024,
    mediaEntries: 10000,
    tracks: 256,
    clipsPerTrack: 20000,
    markers: 20000,
    legacyBase64Chars: 1024 * 1024 * 1024
});

const GRID = ["off", "1bar", "1/2", "1/4", "1/8", "1/16"];

export class ProjectValidationError extends Error {}

function bool(v, fallback) {
    return typeof v === "boolean" ? v : fallback;
}

function intOrNull(v, min, max) {
    if (v == null) return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) return null;
    return n;
}

function fxObj(v, spec) {
    if (!v || typeof v !== "object") return null;
    const out = { enabled: v.enabled !== false };
    for (const [k, [def, min, max]] of Object.entries(spec)) out[k] = toNumber(v[k], def, min, max);
    return out;
}

const FX_SPECS = {
    fxEcho: { delayMs: [250, 1, 2000], feedback: [0.35, 0, 0.99], wet: [0.5, 0, 1] },
    fxReverb: { size: [0.5, 0, 1], wet: [0.4, 0, 1] },
    fxCompressor: { thresholdDb: [-18, -100, 0], ratio: [3, 1, 20], attackMs: [5, 0, 1000], releaseMs: [80, 1, 5000] },
    fxExpander: { thresholdDb: [-40, -100, 0], ratio: [2, 1, 20], attackMs: [5, 0, 1000], releaseMs: [100, 1, 5000] }
};

export function normalizeClip(c, mediaCount) {
    if (!c || typeof c !== "object") return null;
    const mediaIndex = intOrNull(c.mediaIndex, 0, Math.max(0, mediaCount - 1));
    if (mediaIndex == null) return null;
    const duration = toNumber(c.duration, 0, 0, MAX_PROJECT_SECONDS);
    if (!(duration > 0)) return null;
    const eq = c.eq3Settings && typeof c.eq3Settings === "object" ? c.eq3Settings : {};
    const out = {
        mediaIndex,
        start: toNumber(c.start, 0, 0, MAX_PROJECT_SECONDS),
        offset: toNumber(c.offset, 0, 0, MAX_PROJECT_SECONDS),
        duration,
        fadeIn: toNumber(c.fadeIn, 0.05, 0, MAX_PROJECT_SECONDS),
        fadeOut: toNumber(c.fadeOut, 0.05, 0, MAX_PROJECT_SECONDS),
        linkId: intOrNull(c.linkId, 0, 1e9),
        marked: !!c.marked,
        muted: !!c.muted,
        eq3Enabled: !!c.eq3Enabled,
        eq3Settings: {
            low: toNumber(eq.low, 3, -24, 24),
            mid: toNumber(eq.mid, -3, -24, 24),
            high: toNumber(eq.high, 3, -24, 24)
        },
        baseBpm: toNumber(c.baseBpm, 120, 20, 400),
        color: sanitizeClipColor(c.color)
    };
    for (const [k, spec] of Object.entries(FX_SPECS)) out[k] = fxObj(c[k], spec);
    if (out.fxCompressor) out.fxCompressor.sidechainTrackId = intOrNull(c.fxCompressor.sidechainTrackId, 0, LIMITS.tracks);
    return out;
}

/**
 * @param {any} raw  geparstes JSON
 * @returns normalisiertes Projekt
 */
export function normalizeProject(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new ProjectValidationError("Ungültiges Projektformat.");
    }
    const media = Array.isArray(raw.media) ? raw.media.slice(0, LIMITS.mediaEntries) : [];
    if (Array.isArray(raw.media) && raw.media.length > LIMITS.mediaEntries) {
        throw new ProjectValidationError("Zu viele Mediendateien im Projekt.");
    }
    const mediaNorm = media.map(m => {
        if (!m || typeof m !== "object") return { filename: null, base64: null };
        const filename = typeof m.filename === "string" && /^(media\/)?[A-Za-z0-9_\-]{1,64}\.wav$/.test(m.filename)
            ? m.filename : null;
        const base64 = typeof m.base64 === "string" && m.base64.length <= LIMITS.legacyBase64Chars
            && /^[A-Za-z0-9+/=\s]*$/.test(m.base64.slice(0, 4096)) ? m.base64 : null;
        return { filename, base64 };
    });

    const tracksRaw = Array.isArray(raw.tracks) ? raw.tracks : [];
    if (tracksRaw.length > LIMITS.tracks) throw new ProjectValidationError("Zu viele Spuren im Projekt.");
    const tracks = tracksRaw.map((t, i) => {
        const tt = t && typeof t === "object" ? t : {};
        const clipsRaw = Array.isArray(tt.clips) ? tt.clips : [];
        if (clipsRaw.length > LIMITS.clipsPerTrack) throw new ProjectValidationError("Zu viele Clips in einer Spur.");
        return {
            name: sanitizeLine(tt.name, 64) || `Spur ${i + 1}`,
            muted: !!tt.muted,
            solo: !!tt.solo,
            volume: toNumber(tt.volume, 1, 0, 2),
            pan: toNumber(tt.pan, 0, -1, 1),
            clips: clipsRaw.map(c => normalizeClip(c, mediaNorm.length)).filter(Boolean)
        };
    });

    const markersRaw = Array.isArray(raw.markers) ? raw.markers : [];
    if (markersRaw.length > LIMITS.markers) throw new ProjectValidationError("Zu viele Marker im Projekt.");
    const markers = markersRaw.filter(m => m && typeof m === "object").map(m => ({
        time: toNumber(m.time, 0, 0, MAX_PROJECT_SECONDS),
        color: sanitizeCssColor(m.color),
        comment: sanitizeText(m.comment, 1000)
    }));

    return {
        version: toNumber(raw.version, 1, 0, 1000),
        projectName: sanitizeLine(raw.projectName, 80) || DEFAULT_PROJECT_NAME,
        projectDuration: toNumber(raw.projectDuration, 300, 1, MAX_PROJECT_SECONDS),
        bpm: toNumber(raw.bpm, 120, 20, 400),
        gridResolution: GRID.includes(raw.gridResolution) ? raw.gridResolution : "1/4",
        gridVisible: bool(raw.gridVisible, true),
        snapToGrid: bool(raw.snapToGrid, true),
        media: mediaNorm,
        tracks,
        markers
    };
}
