/**
 * Spuren: Audio-Routing, Sidebar (Mute/Solo/Rec/Löschen, Volume/Pan), Drag&Drop-Ziel.
 */
import { state, markDirty } from "../core/state.js";
import { $, el } from "../core/dom.js";
import { emit } from "../core/events.js";
import { sanitizeLine } from "../core/utils.js";
import { pushUndoState } from "../core/undo.js";
import { requestRender } from "../core/scheduler.js";
import { audioCtx, masterGain } from "../audio/context.js";
import { clientXToTime } from "../timeline/view.js";
import { syncTrackColumnHeight } from "../timeline/layout.js";

const BTN_DEFAULT = "var(--pc-standard)";

export function recomputeTrackGains() {
    const soloExists = state.tracks.some(t => t.solo);
    const now = audioCtx.currentTime;
    state.tracks.forEach(track => {
        const audible = !track.muted && (!soloExists || track.solo);
        const target = audible ? track.volumeValue : 0;
        // kurzer Übergang statt hartem Sprung → kein Knacksen beim Muten
        track.gainNode.gain.cancelScheduledValues(now);
        track.gainNode.gain.setTargetAtTime(target, now, 0.01);
    });
}

export function updateTrackControls(track) {
    const sb = track.sidebar;
    sb.querySelector(".muteBtn").style.background = track.muted ? "gray" : BTN_DEFAULT;
    sb.querySelector(".soloBtn").style.background = track.solo ? "orange" : BTN_DEFAULT;
    sb.querySelector(".recBtn").style.background = track.armed ? "var(--pc-red)" : BTN_DEFAULT;
    sb.querySelector(".volSlider").value = String(track.volumeValue);
    sb.querySelector(".panSlider").value = String(track.panNode ? track.panNode.pan.value : 0);
    const nameEl = sb.querySelector(".track-name");
    if (nameEl.textContent !== track.name) nameEl.textContent = track.name;
}

export function setTrackArmed(track, armed) {
    track.armed = !!armed;
    if (track.armed) {
        state.armedTrack = track;
    } else if (state.armedTrack === track) {
        // Bugfix: Entschärfen ließ armedTrack früher stehen → Aufnahme landete trotzdem dort
        state.armedTrack = [...state.tracks].reverse().find(t => t.armed) || null;
    }
    updateTrackControls(track);
}

function buildSidebar(track) {
    const nameEl = el("h3", { className: "track-name", text: track.name, spellcheck: false });
    // plaintext-only verhindert eingefügtes HTML; Fallback auf "true"
    try { nameEl.contentEditable = "plaintext-only"; } catch (_) { nameEl.contentEditable = "true"; }
    if (nameEl.contentEditable !== "plaintext-only") nameEl.contentEditable = "true";

    const muteBtn = el("button", { className: "muteBtn", text: "M", title: "Mute" });
    const soloBtn = el("button", { className: "soloBtn", text: "S", title: "Solo" });
    const recBtn = el("button", { className: "recBtn", text: "R", title: "Aufnahme-Spur" });
    const delBtn = el("button", { className: "delBtn", text: "X", title: "Spur löschen" });

    const volSlider = el("input", { type: "range", className: "volSlider", min: "0", max: "2", step: "0.01", value: "1" });
    const panSlider = el("input", { type: "range", className: "panSlider", min: "-1", max: "1", step: "0.01", value: "0" });

    const peakL = el("div", { className: "track-peak-fill track-peak-fill-L" });
    const peakR = el("div", { className: "track-peak-fill track-peak-fill-R" });

    const sidebar = el("div", { className: "track" }, [
        nameEl,
        el("div", { className: "track-buttons" }, [muteBtn, soloBtn, recBtn, delBtn]),
        el("div", { className: "track-faders" }, [
            el("label", {}, ["Vol", volSlider]),
            el("label", {}, ["Pan", panSlider]),
            el("div", { className: "track-peak" }, [peakL, peakR])
        ])
    ]);

    track.peakFillL = peakL;
    track.peakFillR = peakR;

    nameEl.addEventListener("input", () => {
        const v = sanitizeLine(nameEl.textContent, 64);
        track.name = v || track.name;
        markDirty();
    });
    nameEl.addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); nameEl.blur(); }
    });
    nameEl.addEventListener("blur", () => { nameEl.textContent = track.name; });

    muteBtn.onclick = () => {
        pushUndoState();
        track.muted = !track.muted;
        updateTrackControls(track);
        recomputeTrackGains();
    };
    soloBtn.onclick = () => {
        pushUndoState();
        track.solo = !track.solo;
        updateTrackControls(track);
        recomputeTrackGains();
    };
    recBtn.onclick = () => setTrackArmed(track, !track.armed);
    delBtn.onclick = () => {
        if (!confirm(`Spur "${track.name}" wirklich löschen?`)) return;
        pushUndoState();
        removeTrack(track);
    };

    let volUndo = false;
    volSlider.addEventListener("pointerdown", () => { volUndo = false; });
    volSlider.oninput = () => {
        if (!volUndo) { pushUndoState(); volUndo = true; }
        track.volumeValue = parseFloat(volSlider.value) || 0;
        recomputeTrackGains();
    };
    let panUndo = false;
    panSlider.addEventListener("pointerdown", () => { panUndo = false; });
    panSlider.oninput = () => {
        if (!panUndo) { pushUndoState(); panUndo = true; }
        if (track.panNode) track.panNode.pan.value = parseFloat(panSlider.value) || 0;
        markDirty();
    };

    return sidebar;
}

function attachLaneDrop(track) {
    const lane = track.lane;
    lane.addEventListener("dragenter", e => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        lane.classList.add("drag-over");
    });
    lane.addEventListener("dragover", e => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    });
    lane.addEventListener("dragleave", e => {
        if (e.target === lane) lane.classList.remove("drag-over");
    });
    lane.addEventListener("drop", e => {
        e.preventDefault();
        lane.classList.remove("drag-over");
        const dt = e.dataTransfer;
        if (!dt || !dt.files || !dt.files.length) return;
        emit("lane:drop", { files: dt.files, time: Math.max(0, clientXToTime(e.clientX)), track });
    });
}

export function addTrack(name) {
    const track = {
        name: sanitizeLine(name || ("Spur " + (state.tracks.length + 1)), 64) || "Spur",
        clips: [],
        muted: false,
        solo: false,
        armed: false,
        volumeValue: 1,
        lane: el("div", { className: "tracklane" }),
        gainNode: audioCtx.createGain(),
        panNode: audioCtx.createStereoPanner ? audioCtx.createStereoPanner() : null,
        splitter: audioCtx.createChannelSplitter(2),
        analyserL: audioCtx.createAnalyser(),
        analyserR: audioCtx.createAnalyser(),
        peakFillL: null,
        peakFillR: null
    };
    track.analyserL.fftSize = 256;
    track.analyserR.fftSize = 256;

    const out = track.panNode || track.gainNode;
    if (track.panNode) track.gainNode.connect(track.panNode);
    out.connect(masterGain);
    out.connect(track.splitter);
    track.splitter.connect(track.analyserL, 0);
    track.splitter.connect(track.analyserR, 1);

    track.sidebar = buildSidebar(track);
    attachLaneDrop(track);

    $("lanes").appendChild(track.lane);
    $("tracks").appendChild(track.sidebar);
    state.tracks.push(track);

    recomputeTrackGains();
    syncTrackColumnHeight();
    markDirty();
    requestRender();
    return track;
}

/** Audio-Nodes trennen (früher blieben sie nach dem Löschen/Undo im Graph). */
function disposeTrackAudio(track) {
    for (const n of [track.gainNode, track.panNode, track.splitter, track.analyserL, track.analyserR]) {
        if (n) { try { n.disconnect(); } catch (_) { /* ok */ } }
    }
}

export function removeTrack(track) {
    track.clips.forEach(c => {
        state.selectedClips.delete(c);
        if (state.selectedClip === c) state.selectedClip = null;
    });
    if (track.lane.parentNode) track.lane.parentNode.removeChild(track.lane);
    if (track.sidebar.parentNode) track.sidebar.parentNode.removeChild(track.sidebar);
    const idx = state.tracks.indexOf(track);
    if (idx >= 0) state.tracks.splice(idx, 1);
    if (state.armedTrack === track) state.armedTrack = state.tracks.find(t => t.armed) || null;
    disposeTrackAudio(track);
    recomputeTrackGains();
    syncTrackColumnHeight();
    markDirty();
    requestRender();
}

export function removeAllTracks() {
    [...state.tracks].forEach(t => {
        if (t.lane.parentNode) t.lane.parentNode.removeChild(t.lane);
        if (t.sidebar.parentNode) t.sidebar.parentNode.removeChild(t.sidebar);
        disposeTrackAudio(t);
    });
    state.tracks = [];
    state.armedTrack = null;
    syncTrackColumnHeight();
}

/** Nächste Spur unterhalb (oder neu), z. B. für Stereo → 2 Mono. */
export function nextTrackAfter(track) {
    const idx = state.tracks.indexOf(track);
    if (idx >= 0 && idx < state.tracks.length - 1) return state.tracks[idx + 1];
    return addTrack("Spur " + (state.tracks.length + 1));
}

export function trackIndex(track) {
    return state.tracks.indexOf(track);
}
