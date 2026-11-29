/**
 * Metronom mit Lookahead-Scheduler (Klicks auf dem Grid, Akzent auf der "1").
 */
import { state } from "../core/state.js";
import { audioCtx, masterGain } from "./context.js";
import { getGridStepSeconds } from "../timeline/grid.js";

const LOOKAHEAD = 0.1;   // s
const INTERVAL = 25;     // ms

let timerId = null;
let running = false;
let nextTime = 0;
let stepInBar = 0;
let stepsPerBar = 4;

function createClickBuffer(freq, duration) {
    const sr = audioCtx.sampleRate;
    const length = Math.floor(sr * duration);
    const buf = audioCtx.createBuffer(1, length, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
        const t = i / sr;
        data[i] = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 60) * 0.9;
    }
    return buf;
}

const clickStrong = createClickBuffer(3000, 0.04);
const clickWeak = createClickBuffer(900, 0.03);

function playClick(accent, when) {
    const src = audioCtx.createBufferSource();
    src.buffer = accent ? clickStrong : clickWeak;
    const g = audioCtx.createGain();
    g.gain.value = accent ? 0.9 : 0.7;
    src.connect(g);
    g.connect(masterGain);
    src.onended = () => { src.disconnect(); g.disconnect(); };
    src.start(when);
}

export function isMetronomeRunning() {
    return running;
}

export function startMetronome() {
    if (running) return;
    const stepSec = getGridStepSeconds();
    if (!stepSec) return;
    const bar = (60 / state.bpm) * 4;
    stepsPerBar = Math.max(1, Math.round(bar / stepSec));
    running = true;

    const now = audioCtx.currentTime;
    const nextStepIndex = Math.ceil(state.playheadPos / stepSec - 1e-6);
    nextTime = now + Math.max(0, nextStepIndex * stepSec - state.playheadPos);
    stepInBar = nextStepIndex % stepsPerBar;

    timerId = setInterval(() => {
        if (!state.isPlaying && !state.isRecording) { stopMetronome(); return; }
        const t = audioCtx.currentTime;
        while (nextTime < t + LOOKAHEAD) {
            playClick(stepInBar === 0, nextTime);
            nextTime += stepSec;
            stepInBar = (stepInBar + 1) % stepsPerBar;
        }
    }, INTERVAL);
}

export function stopMetronome() {
    if (timerId) clearInterval(timerId);
    timerId = null;
    running = false;
}

export function restartMetronomeIfRunning() {
    if (!running) return;
    stopMetronome();
    if (state.metronomeEnabled && (state.isPlaying || state.isRecording)) startMetronome();
}
