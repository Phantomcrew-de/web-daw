/**
 * Dialoge für Normalisieren, EQ3 und Effekte.
 * Nicht-destruktive Effekte (EQ3, Echo, Hall, Kompressor, Expander) speichern nur Parameter.
 */
import { state } from "../core/state.js";
import { el } from "../core/dom.js";
import { pushUndoState } from "../core/undo.js";
import { showDialog, addSlider, addCheckbox, addScopeControls } from "../ui/dialog.js";
import { applyClipVisualState } from "../clips/clips.js";
import { restartPlaybackFromCurrentPosition } from "../audio/playback.js";
import { fxReverse, fxPhaseInvert, fxSaturation, fxDistortion, normalizeClips } from "./destructive.js";

const num = (s, d) => { const v = parseFloat(s.value); return Number.isFinite(v) ? v : d; };

function scoped(scope, clip) {
    return scope.optTrack.checked && clip.track ? clip.track.clips.slice() : [clip];
}

function afterParamChange(clips) {
    clips.forEach(c => applyClipVisualState(c));
    if (state.isPlaying) restartPlaybackFromCurrentPosition();
}

export function openNormalizeDialog(targets) {
    if (!targets.length) return;
    let slider;
    showDialog("Normalisieren", c => {
        slider = addSlider(c, "Ziel-Peak (dB, 0 = Vollaussteuerung)", -12, 0, 0.5, -0.5, " dB");
    }, () => normalizeClips(targets, num(slider, -0.5)));
}

export function openEQ3Dialog(targets) {
    if (!targets.length) return;
    const first = targets[0];
    const s = first.eq3Settings || { low: 3, mid: -3, high: 3 };
    let lo, mi, hi, en;
    showDialog("EQ3 (Low/Mid/High)", c => {
        lo = addSlider(c, "Low (dB)", -12, 12, 0.5, s.low, " dB");
        mi = addSlider(c, "Mid (dB)", -12, 12, 0.5, s.mid, " dB");
        hi = addSlider(c, "High (dB)", -12, 12, 0.5, s.high, " dB");
        en = addCheckbox(c, " EQ3 aktiv", first.eq3Enabled);
    }, () => {
        pushUndoState();
        const v = { low: num(lo, 0), mid: num(mi, 0), high: num(hi, 0) };
        targets.forEach(t => { t.eq3Settings = { ...v }; t.eq3Enabled = en.checked; });
        afterParamChange(targets);
    });
}

function simpleDialog(title, info, onOk) {
    let scope;
    showDialog(title, c => {
        scope = addScopeControls(c);
        c.appendChild(el("div", { text: info }));
    }, () => onOk(scope));
}

export function openReverseDialog(clip) {
    simpleDialog("Reverse", "Das Audio wird rückwärts abgespielt (destruktiv).", sc => fxReverse(scoped(sc, clip)));
}

export function openPhaseDialog(clip) {
    simpleDialog("Phase invertieren", "Invertiert die Wellenform (180° Phasendrehung).", sc => fxPhaseInvert(scoped(sc, clip)));
}

export function openSaturationDialog(clip) {
    let scope, drive;
    showDialog("Saturation", c => {
        scope = addScopeControls(c);
        drive = addSlider(c, "Drive:", 1, 6, 0.1, 2.5);
    }, () => fxSaturation(scoped(scope, clip), num(drive, 2.5)));
}

export function openDistortionDialog(clip) {
    let scope, drive;
    showDialog("Distortion", c => {
        scope = addScopeControls(c);
        drive = addSlider(c, "Drive:", 1, 12, 0.5, 6);
    }, () => fxDistortion(scoped(scope, clip), num(drive, 6)));
}

export function openEchoDialog(clip) {
    let scope, d, fb, wet, bypass;
    const cur = clip.fxEcho || { enabled: true, delayMs: 250, feedback: 0.35, wet: 0.5 };
    showDialog("Echo / Delay", c => {
        scope = addScopeControls(c);
        d = addSlider(c, "Delay (ms):", 50, 1000, 10, cur.delayMs);
        fb = addSlider(c, "Feedback (0–0.9):", 0, 0.9, 0.05, cur.feedback);
        wet = addSlider(c, "Wet (0–1):", 0, 1, 0.05, cur.wet);
        bypass = addCheckbox(c, "Bypass (Echo deaktivieren)", cur.enabled === false);
    }, () => {
        pushUndoState();
        const params = { enabled: !bypass.checked, delayMs: num(d, 250), feedback: num(fb, 0.35), wet: num(wet, 0.5) };
        const targets = scoped(scope, clip);
        targets.forEach(t => { t.fxEcho = { ...params }; });
        afterParamChange(targets);
    });
}

export function openReverbDialog(clip) {
    let scope, size, wet, bypass;
    const cur = clip.fxReverb || { enabled: true, size: 0.5, wet: 0.4 };
    showDialog("Hall", c => {
        scope = addScopeControls(c);
        size = addSlider(c, "Größe (0–1):", 0, 1, 0.05, cur.size);
        wet = addSlider(c, "Wet (0–1):", 0, 1, 0.05, cur.wet);
        bypass = addCheckbox(c, "Bypass (Hall deaktivieren)", cur.enabled === false);
    }, () => {
        pushUndoState();
        const params = { enabled: !bypass.checked, size: num(size, 0.5), wet: num(wet, 0.4) };
        const targets = scoped(scope, clip);
        targets.forEach(t => { t.fxReverb = { ...params }; });
        afterParamChange(targets);
    });
}

export function openCompressorDialog(clip) {
    let th, ra, at, re, bypass, sc;
    const cur = clip.fxCompressor || { enabled: true, thresholdDb: -18, ratio: 3, attackMs: 5, releaseMs: 80, sidechainTrackId: null };
    showDialog("Compressor", c => {
        th = addSlider(c, "Threshold (dB)", -60, 0, 1, cur.thresholdDb);
        ra = addSlider(c, "Ratio", 1, 10, 0.1, cur.ratio);
        at = addSlider(c, "Attack (ms)", 0, 50, 1, cur.attackMs);
        re = addSlider(c, "Release (ms)", 10, 500, 5, cur.releaseMs);
        sc = el("select", {}, [el("option", { value: "", text: "(kein Sidechain)" })]);
        state.tracks.forEach((t, i) => sc.appendChild(el("option", { value: String(i), text: t.name || `Spur ${i + 1}` })));
        if (cur.sidechainTrackId != null) sc.value = String(cur.sidechainTrackId);
        c.appendChild(el("label", { className: "fx-row" }, ["Sidechain-Track: ", sc]));
        bypass = addCheckbox(c, "Bypass (Compressor deaktivieren)", cur.enabled === false);
    }, () => {
        pushUndoState();
        clip.fxCompressor = {
            enabled: !bypass.checked,
            thresholdDb: num(th, -18), ratio: num(ra, 3), attackMs: num(at, 5), releaseMs: num(re, 80),
            sidechainTrackId: sc.value !== "" ? parseInt(sc.value, 10) : null
        };
        afterParamChange([clip]);
    });
}

export function openExpanderDialog(clip) {
    let th, ra, at, re, bypass;
    const cur = clip.fxExpander || { enabled: true, thresholdDb: -40, ratio: 2, attackMs: 5, releaseMs: 100 };
    showDialog("Expander / Gate", c => {
        th = addSlider(c, "Threshold (dB)", -80, 0, 1, cur.thresholdDb);
        ra = addSlider(c, "Ratio", 1, 8, 0.1, cur.ratio);
        at = addSlider(c, "Attack (ms)", 0, 50, 1, cur.attackMs);
        re = addSlider(c, "Release (ms)", 10, 500, 5, cur.releaseMs);
        bypass = addCheckbox(c, "Bypass (Expander deaktivieren)", cur.enabled === false);
    }, () => {
        pushUndoState();
        clip.fxExpander = {
            enabled: !bypass.checked,
            thresholdDb: num(th, -40), ratio: num(ra, 2), attackMs: num(at, 5), releaseMs: num(re, 100)
        };
        afterParamChange([clip]);
    });
}
