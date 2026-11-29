/**
 * Phantomcrew Web DAW – Einstiegspunkt.
 *
 * Modulübersicht:
 *  core/      Zustand, Events, Render-Takt, Undo, Plattform, Hilfsfunktionen
 *  audio/     AudioContext, Wiedergabe, Aufnahme, Metronom, Meter
 *  timeline/  Koordinaten, Grid, Peaks, Waveform, Renderer, Navigation, Layout
 *  clips/     Clip-Modell, Auswahl, Maus-/Touch-Interaktion
 *  tracks/    Spuren
 *  markers/   Marker + EDL
 *  fx/        DSP, destruktive Effekte, Effekt-Dialoge
 *  io/        Import, Export, WAV, Projektdateien, Validierung
 *  ui/        Toolbar/Einstellungen, Kontextmenü, Dialoge, Overlays, Tastatur
 */
import { state } from "./core/state.js";
import { requestRender } from "./core/scheduler.js";
import { addTrack } from "./tracks/tracks.js";
import { initProjectState, loadProjectFromUrlParam } from "./io/project.js";
import { initImport } from "./io/import.js";
import { initDialog } from "./ui/dialog.js";
import { initControls } from "./ui/controls.js";
import { initKeyboard } from "./ui/keyboard.js";
import { initContextMenu } from "./ui/contextmenu.js";
import { initMarkerEditor } from "./markers/markers.js";
import { initNavigation } from "./timeline/navigation.js";
import { initRenderer } from "./timeline/renderer.js";
import { updateViewportWidth } from "./timeline/view.js";
import { syncTrackColumnHeight } from "./timeline/layout.js";
import { initRecorder, initInputSelect } from "./audio/recorder.js";
import { initMeters } from "./audio/meters.js";
import { preloadLibsWhenIdle } from "./core/libs.js";
import { initHelp } from "./ui/help.js";

function boot() {
    initProjectState();
    initDialog();
    initMarkerEditor();
    initContextMenu();
    initImport();
    initControls();
    initKeyboard();
    initHelp();
    initNavigation();
    initRecorder();
    initInputSelect();
    initMeters();
    initRenderer();

    addTrack();
    state.dirty = false;
    updateViewportWidth();
    syncTrackColumnHeight();
    requestRender();

    // Warnung bei ungespeicherten Änderungen (lange Aufnahmen gehen sonst verloren)
    window.addEventListener("beforeunload", e => {
        if (state.isRecording || (state.dirty && state.tracks.some(t => t.clips.length))) {
            e.preventDefault();
            e.returnValue = "";
        }
    });

    loadProjectFromUrlParam();
    preloadLibsWhenIdle();
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
    boot();
}
