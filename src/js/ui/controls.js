/**
 * Toolbar, Einstellungen, Export-Popup, Dark Mode, Mobile-Menü, Download-Hinweis.
 */
import { state } from "../core/state.js";
import { $ } from "../core/dom.js";
import { toNumber } from "../core/utils.js";
import { isApp } from "../core/platform.js";
import { pushUndoState, undo, redo } from "../core/undo.js";
import { requestRender } from "../core/scheduler.js";
import { audioCtx } from "../audio/context.js";
import { startPlayback, stopPlayback } from "../audio/playback.js";
import { startMetronome, stopMetronome, isMetronomeRunning, restartMetronomeIfRunning } from "../audio/metronome.js";
import { addTrack } from "../tracks/tracks.js";
import { splitClipAtPlayhead } from "../clips/clips.js";
import { invalidateAll } from "../timeline/renderer.js";
import { exportProject, loadProjectFile, setProjectName } from "../io/project.js";
import { exportMixdownWav, exportStemsWavZip, exportMixdownMp3, exportMarkersAsEdl } from "../io/export.js";

function bindTransport() {
    $("btnPlay").addEventListener("click", () => startPlayback());
    $("btnStop").addEventListener("click", () => stopPlayback());
    $("btnUndo").addEventListener("click", () => undo());
    $("btnRedo").addEventListener("click", () => redo());
    $("btnSplit").addEventListener("click", () => splitClipAtPlayhead());
    $("btnAddTrack").addEventListener("click", () => { pushUndoState(); addTrack(); });

    const metro = $("btnMetronome");
    const update = () => metro.classList.toggle("active", state.metronomeEnabled);
    metro.addEventListener("click", () => {
        state.metronomeEnabled = !state.metronomeEnabled;
        update();
        if (!state.metronomeEnabled) stopMetronome();
        else if (!isMetronomeRunning() && (state.isPlaying || state.isRecording)) startMetronome();
    });
    update();
}

function bindToolbarFields() {
    const bpm = $("bpmInput");
    bpm.addEventListener("change", () => {
        const v = toNumber(bpm.value, NaN, 20, 400);
        if (Number.isFinite(v)) {
            state.bpm = v;
            bpm.value = String(v);
            restartMetronomeIfRunning();
            requestRender();
        } else {
            bpm.value = String(state.bpm);
        }
    });
    $("snapToggle").addEventListener("change", e => { state.snapToGrid = e.target.checked; });
    $("linkLogicToggle").addEventListener("change", e => { state.linkLogicEnabled = e.target.checked; });

    const name = $("projectNameInput");
    name.value = state.projectName;
    name.addEventListener("input", () => { setProjectName(name.value); });

    const dark = $("darkModeToggle");
    dark.checked = document.body.classList.contains("dark-mode");
    dark.addEventListener("change", () => {
        document.body.classList.toggle("dark-mode", dark.checked);
        invalidateAll();
    });

    $("btnSaveProject").addEventListener("click", () => exportProject());
    $("btnLoadProject").addEventListener("click", () => $("projectFileInput").click());
    $("projectFileInput").addEventListener("change", async e => {
        const file = e.target.files[0];
        e.target.value = "";
        if (file) await loadProjectFile(file);
    });
}

function bindSettings() {
    const overlay = $("settingsOverlay");
    const open = () => { overlay.style.display = "flex"; };
    const close = () => { overlay.style.display = "none"; };
    $("btnSettings").addEventListener("click", open);
    $("btnSettingsClose").addEventListener("click", close);
    $("btnSettingsApply").addEventListener("click", close);
    overlay.addEventListener("mousedown", e => { if (e.target === overlay) close(); });
    overlay.addEventListener("keydown", e => { if (e.key === "Escape") close(); });

    const recMode = $("recordMode");
    const indicator = $("twoTrackIndicator");
    const updateRec = () => {
        state.recordMode = recMode.value;
        const multi = /^multi(\d+)$/.exec(recMode.value);
        if (recMode.value === "monoTwo") indicator.textContent = "2‑Spur‑Recording aktiv";
        else if (multi) indicator.textContent = `${multi[1]}‑Spur‑Recording aktiv – Spur mit R + die ${multi[1] - 1} Spuren darunter (werden bei Bedarf angelegt)`;
        indicator.style.display = (recMode.value === "monoTwo" || multi) ? "inline" : "none";
    };
    recMode.addEventListener("change", updateRec);
    updateRec();

    $("importMode").addEventListener("change", e => { state.importMode = e.target.value; });
    $("pitchCorrectToggle").addEventListener("change", e => { state.pitchCorrect = e.target.checked; });

    const sr = $("sampleRateSelect");
    if ([...sr.options].some(o => o.value === String(audioCtx.sampleRate))) sr.value = String(audioCtx.sampleRate);
    state.projectSampleRate = parseInt(sr.value, 10) || audioCtx.sampleRate;
    sr.addEventListener("change", () => { state.projectSampleRate = parseInt(sr.value, 10) || audioCtx.sampleRate; });

    const off = $("recordOffsetInput");
    off.addEventListener("change", () => {
        state.recordOffsetMs = toNumber(off.value, 0, -2000, 2000);
        off.value = String(state.recordOffsetMs);
    });

    $("gridResolution").addEventListener("change", e => {
        state.gridResolution = e.target.value;
        restartMetronomeIfRunning();
        requestRender();
    });
    $("gridVisibleToggle").addEventListener("change", e => {
        state.gridVisible = e.target.checked;
        requestRender();
    });
}

function bindExportDialog() {
    const overlay = $("exportOverlay");
    const close = () => { overlay.style.display = "none"; };
    $("btnExport").addEventListener("click", () => { overlay.style.display = "flex"; });
    $("btnExportClose").addEventListener("click", close);
    overlay.addEventListener("click", e => { if (e.target === overlay) close(); });

    const stem = $("stemModeSelect");
    state.stemMode = stem.value;
    stem.addEventListener("change", () => { state.stemMode = stem.value; });
    const mp3 = $("mp3BitrateSelect");
    state.mp3Bitrate = parseInt(mp3.value, 10) || 192;
    mp3.addEventListener("change", () => { state.mp3Bitrate = parseInt(mp3.value, 10) || 192; });

    const busy = new Set();
    const run = (btn, fn, closeAfter = true) => btn.addEventListener("click", async () => {
        if (busy.has(btn)) return;
        busy.add(btn);
        btn.disabled = true;
        try { await fn(); } finally {
            btn.disabled = false;
            busy.delete(btn);
            if (closeAfter) close();
        }
    });
    run($("btnExportMixWav"), exportMixdownWav);
    run($("btnExportStemsWav"), exportStemsWavZip);
    run($("btnExportMixMp3"), exportMixdownMp3);
    run($("btnExportMarkersEdl"), () => exportMarkersAsEdl($("edlExportFpsSelect").value || "25"));
}

function bindMobileMenu() {
    const btn = $("btnMobileMenu");
    if (!btn) return;
    const setCollapsed = collapsed => {
        document.body.classList.toggle("mobile-menu-collapsed", collapsed);
        btn.setAttribute("aria-expanded", String(!collapsed));
        btn.textContent = collapsed ? "☰ Menü" : "✕ Menü";
    };
    const mq = window.matchMedia("(max-width: 600px)");
    const apply = () => {
        if (mq.matches) {
            if (!document.body.classList.contains("mobile-menu-collapsed") && btn.getAttribute("data-touched") !== "1") {
                setCollapsed(true);
            } else {
                btn.setAttribute("aria-expanded", String(!document.body.classList.contains("mobile-menu-collapsed")));
            }
        } else {
            document.body.classList.remove("mobile-menu-collapsed");
            btn.setAttribute("aria-expanded", "true");
            btn.textContent = "☰ Menü";
            btn.removeAttribute("data-touched");
        }
    };
    btn.addEventListener("click", () => {
        btn.setAttribute("data-touched", "1");
        setCollapsed(!document.body.classList.contains("mobile-menu-collapsed"));
    });
    if (mq.addEventListener) mq.addEventListener("change", apply); else mq.addListener(apply);
    apply();
}

/**
 * Kleiner Hinweis auf die Desktop-/Android-Apps – nur in der Browser-Version.
 * Das Ausblenden wird bewusst NICHT gespeichert (keine Cookies/Storage → keine
 * Einwilligung nach § 25 TDDDG nötig).
 */
function bindDownloadBanner() {
    const banner = $("downloadBanner");
    if (!banner) return;
    if (isApp()) {
        document.body.classList.add("is-app");
        banner.remove();
        return;
    }
    $("btnDownloadBannerClose").addEventListener("click", () => {
        banner.remove();
        requestRender();
    });
}

export function initControls() {
    bindTransport();
    bindToolbarFields();
    bindSettings();
    bindExportDialog();
    bindMobileMenu();
    bindDownloadBanner();
}
