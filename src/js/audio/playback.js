/**
 * Wiedergabe: Clips mit FX-Kette planen, Transport, Playhead-Mitlauf.
 */
import { state } from "../core/state.js";
import { emit } from "../core/events.js";
import { addTicker, removeTicker, requestRender } from "../core/scheduler.js";
import { audioCtx, ensureAudioRunning } from "./context.js";
import { timeToX, setScrollX, ensureTimelineCovers } from "../timeline/view.js";
import { startMetronome, stopMetronome, isMetronomeRunning } from "./metronome.js";
import { EQ3_FREQ, REVERB_TAPS, REVERB_GAINS } from "../fx/dsp.js";

let playStartTime = 0;
let currentSources = [];

/* -----------------------------------------------------------
   FX-Kette pro Clip (nicht-destruktiv, nur Audio-Nodes)
   Parameter identisch zum Offline-Export (fx/dsp.js), damit Export = Gehörtes.
----------------------------------------------------------- */

function buildFxChain(clip, input, nodes) {
    let out = input;
    const add = n => { nodes.push(n); return n; };

    if (clip.eq3Enabled) {
        const s = clip.eq3Settings || {};
        const low = add(audioCtx.createBiquadFilter());
        low.type = "lowshelf"; low.frequency.value = EQ3_FREQ.low; low.gain.value = s.low || 0;
        const mid = add(audioCtx.createBiquadFilter());
        mid.type = "peaking"; mid.frequency.value = EQ3_FREQ.mid; mid.Q.value = 1; mid.gain.value = s.mid || 0;
        const high = add(audioCtx.createBiquadFilter());
        high.type = "highshelf"; high.frequency.value = EQ3_FREQ.high; high.gain.value = s.high || 0;
        out.connect(low); low.connect(mid); mid.connect(high);
        out = high;
    }

    if (clip.fxCompressor && clip.fxCompressor.enabled) {
        const fx = clip.fxCompressor;
        const comp = add(audioCtx.createDynamicsCompressor());
        comp.threshold.value = fx.thresholdDb ?? -18;
        comp.ratio.value = Math.max(1, Math.min(20, fx.ratio ?? 3));
        comp.knee.value = 0; // harte Kennlinie wie im Offline-Export (Default war 30 dB)
        comp.attack.value = Math.max(0, (fx.attackMs ?? 5) / 1000);
        comp.release.value = Math.max(0.01, (fx.releaseMs ?? 80) / 1000);
        out.connect(comp);
        out = comp;
    }

    if (clip.fxEcho && clip.fxEcho.enabled) {
        const fx = clip.fxEcho;
        const wet = Math.max(0, Math.min(1, fx.wet ?? 0.5));
        const delay = add(audioCtx.createDelay(2.0));
        delay.delayTime.value = Math.max(0.001, Math.min(2, (fx.delayMs ?? 250) / 1000));
        const fb = add(audioCtx.createGain());
        fb.gain.value = Math.max(0, Math.min(0.99, fx.feedback ?? 0.35));
        const wetG = add(audioCtx.createGain()); wetG.gain.value = wet;
        const dryG = add(audioCtx.createGain()); dryG.gain.value = 1 - wet;
        const sum = add(audioCtx.createGain());
        out.connect(dryG); out.connect(delay);
        delay.connect(fb); fb.connect(delay); delay.connect(wetG);
        dryG.connect(sum); wetG.connect(sum);
        out = sum;
    }

    if (clip.fxReverb && clip.fxReverb.enabled) {
        const fx = clip.fxReverb;
        const size = Math.max(0, Math.min(1, fx.size ?? 0.5));
        const wet = Math.max(0, Math.min(1, fx.wet ?? 0.4));
        const sum = add(audioCtx.createGain());
        const dry = add(audioCtx.createGain()); dry.gain.value = 1 - wet;
        const wetG = add(audioCtx.createGain()); wetG.gain.value = wet;
        out.connect(dry); dry.connect(sum);
        for (let i = 0; i < REVERB_TAPS.length; i++) {
            const d = add(audioCtx.createDelay(1.0));
            d.delayTime.value = REVERB_TAPS[i] * (0.5 + size);
            const g = add(audioCtx.createGain());
            g.gain.value = REVERB_GAINS[i] * (0.5 + 0.5 * size);
            out.connect(d); d.connect(g); g.connect(wetG);
        }
        wetG.connect(sum);
        out = sum;
    }
    // Expander wirkt (wie bisher) nur im Offline-Export.
    return out;
}

/**
 * Fade-Hüllkurve ab der aktuellen Position im Clip.
 * Bugfix: Früher startete jede Wiedergabe – auch mitten im Clip und nach jedem
 * Verschieben/Trimmen (Restart) – mit einem neuen Fade-In von 0.
 */
function scheduleEnvelope(param, clip, relOffset, when) {
    const dur = clip.duration;
    const fi = Math.min(clip.fadeIn || 0, dur / 2);
    const fo = Math.min(clip.fadeOut || 0, dur / 2);
    const gainAt = r => {
        let g = 1;
        if (fi > 0 && r < fi) g = Math.min(g, r / fi);
        if (fo > 0 && r > dur - fo) g = Math.min(g, (dur - r) / fo);
        return Math.max(0, Math.min(1, g));
    };
    const endTime = when + (dur - relOffset);
    param.setValueAtTime(gainAt(relOffset), when);
    if (fi > 0 && relOffset < fi) {
        param.linearRampToValueAtTime(1, when + (fi - relOffset));
    }
    const foStart = dur - fo;
    if (fo > 0) {
        if (relOffset < foStart) param.setValueAtTime(1, when + (foStart - relOffset));
        param.linearRampToValueAtTime(0, endTime);
    }
}

function stopAllSources() {
    currentSources.forEach(s => { try { s.src.stop(); } catch (_) { /* schon gestoppt */ } });
    currentSources = [];
}

function schedulePlayback() {
    stopAllSources();
    const now = audioCtx.currentTime + 0.01;
    const pos = state.playheadPos;

    // Alle Spuren planen – Mute/Solo wird über die Spur-Gains gesteuert und wirkt
    // dadurch sofort (früher erst nach erneutem Start).
    state.tracks.forEach(track => {
        track.clips.forEach(clip => {
            if (!clip.div || !clip.div.isConnected) return;
            if (clip.muted || !clip.buffer) return;
            const clipEnd = clip.start + clip.duration;
            if (clipEnd <= pos) return;

            const relOffset = Math.max(0, pos - clip.start);
            const remaining = clip.duration - relOffset;
            if (remaining <= 0) return;
            const bufferOffset = clip.offset + relOffset;
            if (bufferOffset >= clip.buffer.duration) return;

            const nodes = [];
            const src = audioCtx.createBufferSource();
            src.buffer = clip.buffer;
            nodes.push(src);

            const fxOut = buildFxChain(clip, src, nodes);
            const clipGain = audioCtx.createGain();
            nodes.push(clipGain);
            fxOut.connect(clipGain);
            clipGain.connect(track.gainNode);

            const when = now + Math.max(0, clip.start - pos);
            scheduleEnvelope(clipGain.gain, clip, relOffset, when);

            // Nodes nach dem Ende trennen – sonst bleiben z. B. Echo-Rückkopplungen
            // als Speicherleck im Audiograph hängen.
            src.onended = () => nodes.forEach(n => { try { n.disconnect(); } catch (_) { /* ok */ } });
            src.start(when, bufferOffset, Math.min(remaining, clip.buffer.duration - bufferOffset));
            currentSources.push({ src, clip });
        });
    });
}

/* -----------------------------------------------------------
   Playhead
----------------------------------------------------------- */
function followPlayhead() {
    const x = timeToX(state.playheadPos);
    const vw = state.viewportWidth;
    if (state.isRecording) {
        setScrollX(x - vw / 2);
    } else if (state.isPlaying) {
        if (x > state.scrollX + vw / 2) setScrollX(x - vw / 2);
    }
}

function tick() {
    if (!state.isPlaying) return;
    state.playheadPos = Math.max(0, audioCtx.currentTime - playStartTime);
    ensureTimelineCovers(state.playheadPos);
    followPlayhead();
}

/** Nach manuellem Setzen des Playheads (Klick, Pfeiltasten). */
export function setPlayhead(t) {
    state.playheadPos = Math.max(0, t);
    ensureTimelineCovers(state.playheadPos);
    requestRender();
}

export function ensurePlayheadVisibleManual() {
    const vw = state.viewportWidth;
    if (!vw) return;
    const x = timeToX(state.playheadPos);
    const left = state.scrollX;
    const right = left + vw;
    const padding = Math.max(40, vw * 0.1);
    if (x < left) setScrollX(x - padding);
    else if (x > right) setScrollX(x - vw + padding);
}

/* -----------------------------------------------------------
   Transport
----------------------------------------------------------- */
export async function startPlayback() {
    if (state.isPlaying) return;
    await ensureAudioRunning();
    if (state.isPlaying) return;
    state.isPlaying = true;
    // gleiche 10 ms Vorlauf wie in schedulePlayback → Playhead und Audio exakt synchron
    playStartTime = audioCtx.currentTime + 0.01 - state.playheadPos;
    schedulePlayback();
    addTicker(tick);
    if (state.metronomeEnabled && !isMetronomeRunning()) startMetronome();
}

export function pausePlayback() {
    if (!state.isPlaying) return;
    state.isPlaying = false;
    removeTicker(tick);
    stopAllSources();
    stopMetronome();
    requestRender();
}

export function stopPlayback() {
    pausePlayback();
    state.playheadPos = 0;
    emit("transport:stop");
    requestRender();
}

export function togglePlayback() {
    if (state.isPlaying) pausePlayback();
    else startPlayback();
}

export function restartPlaybackFromCurrentPosition() {
    if (!state.isPlaying) return;
    state.playheadPos = Math.max(0, audioCtx.currentTime - playStartTime);
    playStartTime = audioCtx.currentTime + 0.01 - state.playheadPos;
    schedulePlayback();
    if (isMetronomeRunning()) { stopMetronome(); startMetronome(); }
}

/** Startzeit (Audio-Uhr) der aktuellen Wiedergabe, für die Aufnahme-Synchronisation. */
export function getPlayStartTime() {
    return playStartTime;
}
