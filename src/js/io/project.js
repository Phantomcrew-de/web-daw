/**
 * Projektzustand: Undo-Snapshots, Speichern (.pcdawproj = ZIP mit project.json + media/*.wav),
 * Laden (mit Validierung und Größenlimits) und Laden per URL-Parameter.
 */
import { state, DEFAULT_PROJECT_NAME } from "../core/state.js";
import { $ } from "../core/dom.js";
import { getDateStamp, safeFileName, sanitizeLine } from "../core/utils.js";
import { saveBlob } from "../core/platform.js";
import { setUndoAdapter, clearHistory } from "../core/undo.js";
import { requestRender } from "../core/scheduler.js";
import { audioCtx } from "../audio/context.js";
import { pausePlayback } from "../audio/playback.js";
import { addTrack, removeAllTracks, updateTrackControls, recomputeTrackGains, setTrackArmed } from "../tracks/tracks.js";
import { createClipFromParams, copyClipProps, prunePhantomClips, getProjectEndTime } from "../clips/clips.js";
import { clearSelection } from "../clips/selection.js";
import { createTimelineMarker, clearAllMarkers } from "../markers/markers.js";
import { ensureTimelineCovers, setScrollX } from "../timeline/view.js";
import { invalidateAll } from "../timeline/renderer.js";
import { encodeAudioBufferWav } from "./wav.js";
import { normalizeProject, LIMITS, ProjectValidationError } from "./validate.js";
import { showLoading, setLoadingProgress, hideLoading, reportError, userError } from "../ui/overlays.js";

export const PROJECT_FORMAT_VERSION = 11;

/* -----------------------------------------------------------
   Undo-Snapshots
----------------------------------------------------------- */
function captureClip(c) {
    return {
        buffer: c.buffer, start: c.start, offset: c.offset, duration: c.duration,
        fadeIn: c.fadeIn, fadeOut: c.fadeOut, linkId: c.linkId, marked: !!c.marked, muted: !!c.muted,
        eq3Enabled: !!c.eq3Enabled, eq3Settings: { ...c.eq3Settings }, baseBpm: c.baseBpm, color: c.color,
        fxEcho: c.fxEcho ? { ...c.fxEcho } : null, fxReverb: c.fxReverb ? { ...c.fxReverb } : null,
        fxCompressor: c.fxCompressor ? { ...c.fxCompressor } : null, fxExpander: c.fxExpander ? { ...c.fxExpander } : null
    };
}

export function captureProjectState() {
    return {
        projectDuration: state.projectDuration,
        bpm: state.bpm,
        playheadPos: state.playheadPos,
        linkCounter: state.linkCounter,
        tracks: state.tracks.map(t => ({
            name: t.name,
            muted: !!t.muted,
            solo: !!t.solo,
            armed: !!t.armed,
            // Bugfix: früher gain.value → bei gemuteten Spuren wurde Lautstärke 0 gespeichert
            volume: t.volumeValue,
            pan: t.panNode ? t.panNode.pan.value : 0,
            clips: t.clips.filter(c => c.buffer).map(captureClip)
        })),
        markers: state.markers.map(m => ({ time: m.time, color: m.color, comment: m.comment }))
    };
}

export function clearProject() {
    pausePlayback();
    clearSelection();
    clearAllMarkers();
    removeAllTracks();
}

function restoreTrack(tData) {
    const track = addTrack(tData.name || "Spur");
    track.muted = !!tData.muted;
    track.solo = !!tData.solo;
    track.volumeValue = tData.volume != null ? tData.volume : 1;
    if (track.panNode) track.panNode.pan.value = tData.pan != null ? tData.pan : 0;
    if (tData.armed) setTrackArmed(track, true);
    updateTrackControls(track);
    return track;
}

export function applyProjectState(snap) {
    if (!snap) return;
    const scroll = state.scrollX;
    clearProject();
    state.projectDuration = Math.max(snap.projectDuration || 0, 60);
    state.bpm = snap.bpm || state.bpm;
    state.playheadPos = snap.playheadPos || 0;
    state.linkCounter = Math.max(state.linkCounter, snap.linkCounter || 1);

    snap.tracks.forEach(tData => {
        const track = restoreTrack(tData);
        (tData.clips || []).forEach(cd => {
            if (!cd.buffer) return;
            const clip = createClipFromParams(cd.buffer, cd.start, cd.offset, cd.duration, track, cd.fadeIn, cd.fadeOut);
            copyClipProps(cd, clip);
        });
    });
    (snap.markers || []).forEach(m => createTimelineMarker(m.time, m.color, m.comment));
    recomputeTrackGains();
    $("bpmInput").value = String(state.bpm);
    state.scrollX = scroll;
    setScrollX(scroll);
    invalidateAll();
}

export function initProjectState() {
    setUndoAdapter({ capture: captureProjectState, apply: applyProjectState });
}

/* -----------------------------------------------------------
   Speichern
----------------------------------------------------------- */
export async function exportProject() {
    if (typeof window.JSZip === "undefined") {
        reportError("JSZip konnte nicht geladen werden.");
        return;
    }
    showLoading("Projekt wird gespeichert …");
    try {
        prunePhantomClips();
        const zip = new window.JSZip();
        const media = [];
        const mediaMap = new Map();
        const tracksData = [];
        const total = state.tracks.length || 1;

        for (let ti = 0; ti < state.tracks.length; ti++) {
            const track = state.tracks[ti];
            const tData = {
                name: track.name,
                muted: !!track.muted,
                solo: !!track.solo,
                volume: track.volumeValue,
                pan: track.panNode ? track.panNode.pan.value : 0,
                clips: []
            };
            for (const clip of track.clips) {
                if (!clip.buffer) continue;
                let mediaIndex = mediaMap.get(clip.buffer);
                if (mediaIndex == null) {
                    mediaIndex = media.length;
                    const filename = `media_${String(mediaIndex).padStart(4, "0")}.wav`;
                    media.push({ filename });
                    mediaMap.set(clip.buffer, mediaIndex);
                    zip.file(`media/${filename}`, await encodeAudioBufferWav(clip.buffer));
                }
                tData.clips.push({
                    start: clip.start, offset: clip.offset || 0, duration: clip.duration,
                    fadeIn: clip.fadeIn, fadeOut: clip.fadeOut, mediaIndex, linkId: clip.linkId,
                    marked: !!clip.marked, muted: !!clip.muted, eq3Enabled: !!clip.eq3Enabled,
                    eq3Settings: { ...clip.eq3Settings }, baseBpm: clip.baseBpm || state.bpm, color: clip.color || null,
                    fxEcho: clip.fxEcho ? { ...clip.fxEcho } : null, fxReverb: clip.fxReverb ? { ...clip.fxReverb } : null,
                    fxCompressor: clip.fxCompressor ? { ...clip.fxCompressor } : null,
                    fxExpander: clip.fxExpander ? { ...clip.fxExpander } : null
                });
            }
            tracksData.push(tData);
            setLoadingProgress(ti + 1, total, "Projekt wird gespeichert …");
        }

        const project = {
            version: PROJECT_FORMAT_VERSION,
            projectName: state.projectName,
            projectDuration: state.projectDuration,
            bpm: state.bpm,
            gridResolution: state.gridResolution,
            gridVisible: state.gridVisible,
            snapToGrid: state.snapToGrid,
            tracks: tracksData,
            media,
            markers: state.markers.map(m => ({ time: m.time, color: m.color, comment: m.comment }))
        };
        zip.file("project.json", JSON.stringify(project, null, 2));
        setLoadingProgress(total, total, "Datei wird erstellt …");
        const blob = await zip.generateAsync({ type: "blob", mimeType: "application/octet-stream", compression: "STORE" });
        await saveBlob(blob, `${safeFileName(state.projectName)}_${getDateStamp()}.pcdawproj`);
        state.dirty = false;
    } catch (err) {
        reportError("Projekt konnte nicht gespeichert werden.", err);
    } finally {
        hideLoading();
    }
}

/* -----------------------------------------------------------
   Laden
----------------------------------------------------------- */
function zipEntrySize(entry) {
    // JSZip 3 legt die unkomprimierte Größe aus dem Central Directory hier ab
    const d = entry && entry._data;
    return d && Number.isFinite(d.uncompressedSize) ? d.uncompressedSize : 0;
}

async function readProjectZip(arrayBuffer) {
    const zip = await window.JSZip.loadAsync(arrayBuffer);
    let total = 0;
    let count = 0;
    zip.forEach((_path, entry) => { total += zipEntrySize(entry); count++; });
    if (count > LIMITS.mediaEntries + 10) throw userError("Die Projektdatei enthält zu viele Dateien.");
    if (total > LIMITS.zipTotalUncompressed) throw userError("Die Projektdatei ist zu groß (entpackt > 8 GB).");
    const projFile = zip.file("project.json");
    if (!projFile) throw userError("Die Projektdatei ist beschädigt oder enthält keine project.json.");
    if (zipEntrySize(projFile) > LIMITS.projectJsonBytes) throw userError("project.json ist zu groß.");
    const text = await projFile.async("text");
    return { zip, text };
}

function base64ToArrayBuffer(b64) {
    const bin = atob(b64.replace(/\s+/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
}

async function decodeMedia(project, zip) {
    const buffers = [];
    const total = project.media.length;
    for (let i = 0; i < total; i++) {
        const m = project.media[i];
        let buf = null;
        try {
            if (m.base64) {
                buf = await audioCtx.decodeAudioData(base64ToArrayBuffer(m.base64));
            } else if (m.filename && zip) {
                const name = m.filename.startsWith("media/") ? m.filename : `media/${m.filename}`;
                const entry = zip.file(name);
                if (entry) buf = await audioCtx.decodeAudioData(await entry.async("arraybuffer"));
                else console.warn("Mediendatei fehlt im ZIP:", name);
            }
        } catch (err) {
            console.warn("Mediendatei konnte nicht dekodiert werden:", m.filename, err);
        }
        buffers.push(buf);
        setLoadingProgress(i + 1, total, "Projekt wird geladen …");
    }
    return buffers;
}

export async function loadProjectData(text, zip) {
    if (typeof text === "string" && text.length > LIMITS.projectJsonBytes) throw userError("Projektdatei ist zu groß.");
    let raw;
    try {
        raw = typeof text === "string" ? JSON.parse(text) : text;
    } catch (_) {
        throw userError("Die Projektdatei ist kein gültiges JSON.");
    }
    let project;
    try {
        project = normalizeProject(raw);
    } catch (err) {
        if (err instanceof ProjectValidationError) throw userError(err.message);
        throw err;
    }

    showLoading("Projekt wird geladen …", project.media.length || null, 0);
    const buffers = await decodeMedia(project, zip);

    clearProject();
    clearHistory();
    state.projectDuration = project.projectDuration;
    state.projectName = project.projectName || DEFAULT_PROJECT_NAME;
    state.bpm = project.bpm;
    state.gridResolution = project.gridResolution;
    state.gridVisible = project.gridVisible;
    state.snapToGrid = project.snapToGrid;
    state.playheadPos = 0;
    $("projectNameInput").value = state.projectName;
    $("bpmInput").value = String(state.bpm);
    $("gridResolution").value = state.gridResolution;
    $("gridVisibleToggle").checked = state.gridVisible;
    $("snapToggle").checked = state.snapToGrid;

    let maxLink = 0;
    let missing = 0;
    for (const tData of project.tracks) {
        const track = restoreTrack(tData);
        for (const cd of tData.clips) {
            const buffer = buffers[cd.mediaIndex];
            if (!buffer) { missing++; continue; }
            const clip = createClipFromParams(buffer, cd.start, cd.offset, cd.duration, track, cd.fadeIn, cd.fadeOut);
            copyClipProps(cd, clip);
            if (clip.linkId != null) maxLink = Math.max(maxLink, clip.linkId);
        }
    }
    state.linkCounter = maxLink + 1;
    if (!state.tracks.length) addTrack();

    let maxMarker = 0;
    for (const m of project.markers) {
        createTimelineMarker(m.time, m.color, m.comment);
        maxMarker = Math.max(maxMarker, m.time);
    }
    ensureTimelineCovers(Math.max(maxMarker, getProjectEndTime()));
    recomputeTrackGains();
    setScrollX(0);
    invalidateAll();
    requestRender();
    state.dirty = false;
    if (missing) alert(`${missing} Clip(s) konnten nicht geladen werden (Audiodaten fehlen oder sind beschädigt).`);
}

/** Datei aus dem Datei-Dialog laden (.pcdawproj oder altes JSON) */
export async function loadProjectFile(file) {
    if (!file) return;
    if (state.dirty && state.tracks.some(t => t.clips.length) &&
        !confirm("Ungespeicherte Änderungen gehen verloren. Trotzdem laden?")) return;
    try {
        showLoading("Projekt wird geöffnet …");
        if (file.name.toLowerCase().endsWith(".pcdawproj")) {
            if (typeof window.JSZip === "undefined") throw userError("JSZip konnte nicht geladen werden.");
            const { zip, text } = await readProjectZip(await file.arrayBuffer());
            await loadProjectData(text, zip);
        } else {
            if (file.size > LIMITS.projectJsonBytes) throw userError("Projektdatei ist zu groß.");
            await loadProjectData(await file.text(), null);
        }
    } catch (err) {
        reportError("Projekt konnte nicht geladen werden.", err);
    } finally {
        hideLoading();
    }
}

/**
 * ?project=… lädt ein Projekt beim Start.
 * Sicherheit: nur gleiche Herkunft (Same-Origin) und nur .pcdawproj/.json –
 * früher konnten beliebige fremde URLs angegeben werden (Datenabfluss/Untergeschobene Projekte).
 */
export async function loadProjectFromUrlParam() {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("project") || params.get("proj") || params.get("load");
    if (!raw) return;
    let url;
    try {
        url = new URL(raw, window.location.href);
    } catch (_) {
        alert("Ungültige Projekt-URL in der Adresszeile.");
        return;
    }
    const path = url.pathname.toLowerCase();
    if (url.origin !== window.location.origin || !(path.endsWith(".pcdawproj") || path.endsWith(".json"))) {
        console.warn("Projekt-URL abgelehnt (nur gleiche Herkunft, .pcdawproj/.json):", url.href);
        alert("Projekte können nur von derselben Adresse wie die DAW geladen werden.");
        return;
    }
    try {
        showLoading("Projekt wird geladen …");
        const res = await fetch(url.href, { credentials: "same-origin", cache: "no-store", redirect: "error" });
        if (!res.ok) throw userError(`Server antwortete mit HTTP ${res.status}.`);
        const len = Number(res.headers.get("content-length") || 0);
        if (len && len > LIMITS.zipTotalUncompressed) throw userError("Projektdatei ist zu groß.");
        if (path.endsWith(".pcdawproj")) {
            const { zip, text } = await readProjectZip(await res.arrayBuffer());
            await loadProjectData(text, zip);
        } else {
            await loadProjectData(await res.text(), null);
        }
    } catch (err) {
        reportError("Projekt konnte nicht über die URL geladen werden.", err);
    } finally {
        hideLoading();
    }
}

export function setProjectName(name) {
    state.projectName = sanitizeLine(name, 80) || DEFAULT_PROJECT_NAME;
}
