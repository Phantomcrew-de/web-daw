/**
 * Zentraler, veränderlicher Anwendungszustand.
 *
 * Module lesen und schreiben ausschließlich über dieses Objekt, damit es keine
 * versteckten Kopien von Zustand gibt (früher: >60 globale `let`-Variablen).
 */

/** Pixel pro Sekunde bei Zoom 1 */
export const BASE_PPS = 100;
/** Zoom-Grenzen (virtuelles Rendering erlaubt deutlich weiteres Herauszoomen als früher) */
export const ZOOM_MIN = 0.002;   // 0,2 px/s → 1 h ≈ 720 px
export const ZOOM_MAX = 40;      // 4000 px/s → feines Schneiden
/** Höhe einer Spur in px (muss zu .track / .tracklane im CSS passen) */
export const TRACK_HEIGHT = 140;
/** Höhe des Zeitlineals in px */
export const RULER_HEIGHT = 30;
/** Maximale Projektlänge, die beim Laden akzeptiert wird (48 h) */
export const MAX_PROJECT_SECONDS = 48 * 3600;
export const DEFAULT_PROJECT_NAME = "phantomcrew_project";

export const state = {
    // Projekt
    tracks: [],
    projectName: DEFAULT_PROJECT_NAME,
    projectDuration: 4 * 60 * 60, // virtuelle Länge der Timeline in Sekunden
    bpm: 120,
    gridResolution: "1/4",
    gridVisible: true,
    snapToGrid: true,
    linkLogicEnabled: true,
    linkCounter: 1,
    importMode: "original",
    pitchCorrect: false,
    projectSampleRate: 48000,
    recordOffsetMs: 0,
    recordMode: "stereoOne",
    stemMode: "raw",
    mp3Bitrate: 192,

    // Ansicht
    zoom: 1,
    scrollX: 0,          // horizontaler Scroll in px (virtuell)
    viewportWidth: 800,  // wird beim Resize aktualisiert

    // Transport
    playheadPos: 0,
    isPlaying: false,
    isRecording: false,
    metronomeEnabled: false,

    // Auswahl
    armedTrack: null,
    selectedClips: new Set(),
    selectedClip: null,
    markers: [],
    selectedMarkers: new Set(),
    markerSelectionAnchor: null,
    copiedClipData: null,

    // Sonstiges
    dirty: false,               // ungespeicherte Änderungen
    selectedInputId: null
};

/** Projekt als „geändert“ markieren (für die Warnung beim Schließen). */
export function markDirty() {
    state.dirty = true;
}
