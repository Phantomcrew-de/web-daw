/**
 * Audio-Import (Datei-Dialog & Drag&Drop) und EDL-Marker-Import.
 * Die früher viermal kopierte Logik für die Import-Modi ist hier zusammengeführt.
 */
import { state } from "../core/state.js";
import { $ } from "../core/dom.js";
import { on } from "../core/events.js";
import { pushUndoState } from "../core/undo.js";
import { audioCtx, ensureAudioRunning, extractChannel } from "../audio/context.js";
import { addTrack, nextTrackAfter } from "../tracks/tracks.js";
import { createClip } from "../clips/clips.js";
import { snap } from "../timeline/grid.js";
import { ensureTimelineCovers } from "../timeline/view.js";
import { createTimelineMarker } from "../markers/markers.js";
import { parseEdlMarkers, EDL_MAX_BYTES } from "../markers/edl.js";
import { showLoading, setLoadingProgress, hideLoading, reportError, userError } from "../ui/overlays.js";

const AUDIO_EXT = /\.(wav|mp3|ogg|oga|opus|flac|aac|m4a|aif|aiff|webm)$/i;

export function isAudioFile(f) {
    return !!f && ((f.type && f.type.startsWith("audio/")) || AUDIO_EXT.test(f.name || ""));
}

/** Buffer an Position einsetzen – je nach Import-Modus 1 Clip oder 2 verlinkte Mono-Clips. */
function placeBuffer(buf, start, track) {
    if (state.importMode === "stereoTwo" && buf.numberOfChannels >= 2) {
        const second = nextTrackAfter(track);
        const c1 = createClip(extractChannel(buf, 0), start, track);
        const c2 = createClip(extractChannel(buf, 1), start, second);
        const id = state.linkCounter++;
        c1.linkId = id;
        c2.linkId = id;
        return [c1, c2];
    }
    return [createClip(buf, start, track)];
}

/* -----------------------------------------------------------
   Dialog „Importmodus wählen“ (mehrere Dateien)
----------------------------------------------------------- */
let modeResolve = null;

function showImportModeDialog() {
    const overlay = $("importModeOverlay");
    const first = overlay.querySelector('input[name="importModeChoice"]');
    if (first) first.checked = true;
    overlay.style.display = "flex";
    return new Promise(resolve => { modeResolve = resolve; });
}

function closeImportModeDialog(value) {
    $("importModeOverlay").style.display = "none";
    if (modeResolve) { modeResolve(value); modeResolve = null; }
}

async function decodeFiles(files) {
    const out = [];
    const failed = [];
    for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setLoadingProgress(i, files.length, `Importiere ${f.name} …`);
        try {
            const buf = await audioCtx.decodeAudioData(await f.arrayBuffer());
            out.push({ file: f, buf });
        } catch (err) {
            console.warn("Dekodieren fehlgeschlagen:", f.name, err);
            failed.push(f.name);
        }
        setLoadingProgress(i + 1, files.length);
    }
    return { decoded: out, failed };
}

/**
 * @param {File[]} fileList
 * @param {number} startTime
 * @param {object} targetTrack
 */
export async function importAudioFiles(fileList, startTime, targetTrack) {
    const files = Array.from(fileList || []).filter(isAudioFile);
    if (!files.length) return;
    await ensureAudioRunning();

    let mode = "1";
    if (files.length > 1) {
        mode = await showImportModeDialog();
        if (!mode) return;
    }

    showLoading("Importiere Clips …", files.length, 0);
    try {
        const { decoded, failed } = await decodeFiles(files);
        if (!decoded.length) throw userError("Keine der Dateien konnte als Audio gelesen werden.");

        pushUndoState();
        const base = Math.max(0, snap(Math.max(0, startTime)));
        const track = targetTrack || state.tracks[state.tracks.length - 1] || addTrack();

        if (mode === "1") {
            let t = base;
            for (const { buf } of decoded) { placeBuffer(buf, t, track); t += buf.duration; }
        } else if (mode === "2") {
            for (const { buf } of decoded) placeBuffer(buf, base, track);
        } else if (mode === "3") {
            let tr = track;
            decoded.forEach(({ buf }, i) => {
                if (i > 0) tr = nextTrackAfter(tr);
                const placed = placeBuffer(buf, base, tr);
                // Bei Stereo→2-Mono liegt der rechte Kanal schon in der nächsten Spur
                if (placed.length > 1) tr = placed[1].track;
            });
        }
        decoded.forEach(({ buf }) => ensureTimelineCovers(base + buf.duration));
        if (failed.length) alert(`Nicht importiert (Format nicht unterstützt oder beschädigt):\n${failed.join("\n")}`);
    } catch (err) {
        reportError("Import fehlgeschlagen.", err);
    } finally {
        hideLoading();
    }
}

function openFileImport() {
    const input = $("fileInputHidden");
    input.onchange = async e => {
        const files = Array.from(e.target.files || []);
        input.value = "";
        if (!files.length) return;
        await importAudioFiles(files, state.playheadPos, state.tracks[state.tracks.length - 1]);
    };
    input.click();
}

async function importEdlFile(file, fps) {
    if (file.size > EDL_MAX_BYTES) throw userError("Die EDL-Datei ist zu groß (max. 5 MB).");
    const markers = parseEdlMarkers(await file.text(), fps);
    if (!markers.length) { alert("In der EDL wurden keine Marker gefunden."); return; }
    pushUndoState();
    let maxT = 0;
    markers.forEach(m => { createTimelineMarker(m.time, m.color, m.comment); maxT = Math.max(maxT, m.time); });
    ensureTimelineCovers(maxT);
}

export function initImport() {
    const overlay = $("globalImportOverlay");
    const close = () => { overlay.style.display = "none"; };

    $("btnImportAudio").addEventListener("click", () => { overlay.style.display = "flex"; });
    $("btnGlobalImportClose").addEventListener("click", close);
    overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
    $("btnImportAudioLegacy").addEventListener("click", () => { close(); openFileImport(); });

    $("edlFileInput").addEventListener("change", async e => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            await importEdlFile(file, $("edlFpsSelect").value || "25");
        } catch (err) {
            reportError("Fehler beim EDL-Import.", err);
        } finally {
            e.target.value = "";
            close();
        }
    });

    $("importModeOk").addEventListener("click", () => {
        const sel = $("importModeOverlay").querySelector('input[name="importModeChoice"]:checked');
        closeImportModeDialog(sel ? sel.value : null);
    });
    $("importModeCancel").addEventListener("click", () => closeImportModeDialog(null));

    on("lane:drop", ({ files, time, track }) => importAudioFiles(files, time, track));

    // Dateien, die neben eine Lane fallen, nicht als Seite öffnen lassen
    window.addEventListener("dragover", e => e.preventDefault());
    window.addEventListener("drop", e => e.preventDefault());
}
