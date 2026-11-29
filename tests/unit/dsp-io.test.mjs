import test from "node:test";
import assert from "node:assert/strict";
import {
    applyGainAndPan, applyFades, readClipSegment, echoOnArrays, biquadPeaking, biquadProcessInPlace, reverseInPlace
} from "../../src/js/fx/dsp.js";
import { wavHeader, encodePcm16, encodeWav } from "../../src/js/io/wav.js";
import { parseEdlMarkers, buildEdl, secondsToTimecode, timecodeToSeconds, mapCssToEdlColorName } from "../../src/js/markers/edl.js";
import { normalizeProject, ProjectValidationError } from "../../src/js/io/validate.js";

test("Pan: Equal-Power wie StereoPannerNode (Mono und Stereo)", () => {
    const L = new Float32Array([1]), R = new Float32Array([1]);
    applyGainAndPan(L, R, 1, 0, true);
    assert.ok(Math.abs(L[0] - Math.SQRT1_2) < 1e-6 && Math.abs(R[0] - Math.SQRT1_2) < 1e-6);
    const L2 = new Float32Array([0.5]), R2 = new Float32Array([0.25]);
    applyGainAndPan(L2, R2, 1, 0, false);
    assert.equal(L2[0], 0.5);
    assert.ok(Math.abs(R2[0] - 0.25) < 1e-6, "Stereo bei Pan 0 unverändert");
    const L3 = new Float32Array([1]), R3 = new Float32Array([1]);
    applyGainAndPan(L3, R3, 2, -1, false);
    assert.ok(Math.abs(L3[0] - 4) < 1e-6 && Math.abs(R3[0]) < 1e-6, "hart links");
});

test("Fades: linear, Ende bei 0", () => {
    const a = new Float32Array(1000).fill(1);
    applyFades(a, a, 0.1, 0.1, 1000);
    assert.equal(a[0], 0);
    assert.ok(Math.abs(a[50] - 0.5) < 0.02);
    assert.equal(a[500], 1);
    assert.equal(a[999], 0);
});

test("readClipSegment: Resampling bei abweichender Samplerate (Bugfix 96-kHz-Export)", () => {
    const src = new Float32Array(48000);
    for (let i = 0; i < src.length; i++) src[i] = i / 48000;
    const buf = { numberOfChannels: 1, length: src.length, sampleRate: 48000, getChannelData: () => src };
    const { segL, mono } = readClipSegment(buf, 0.25, 0.5, 96000);
    assert.equal(mono, true);
    assert.equal(segL.length, 48000);
    assert.ok(Math.abs(segL[0] - 0.25) < 1e-6);
    assert.ok(Math.abs(segL[24000] - 0.5) < 1e-4);
});

test("Echo: Impuls erscheint nach Delay mit Wet-Gain", () => {
    const L = new Float32Array(2000), R = new Float32Array(2000);
    L[0] = 1; R[0] = 1;
    echoOnArrays(L, R, 100, 0.5, 0.5, 10000);
    assert.equal(L[0], 0.5);
    assert.ok(Math.abs(L[1000] - 0.5) < 1e-6);
});

test("Biquad Peaking 0 dB ist neutral, Reverse funktioniert", () => {
    const x = Float32Array.from({ length: 64 }, (_, i) => Math.sin(i));
    const y = x.slice();
    biquadProcessInPlace(y, biquadPeaking(48000, 1000, 1, 0));
    for (let i = 0; i < x.length; i++) assert.ok(Math.abs(x[i] - y[i]) < 1e-6);
    const r = Float32Array.from([1, 2, 3]);
    reverseInPlace(r);
    assert.deepEqual([...r], [3, 2, 1]);
});

test("WAV: Header und PCM-Kodierung", async () => {
    const h = new DataView(wavHeader(2, 48000, 10));
    assert.equal(String.fromCharCode(h.getUint8(0), h.getUint8(1), h.getUint8(2), h.getUint8(3)), "RIFF");
    assert.equal(h.getUint32(40, true), 40);
    const pcm = encodePcm16([Float32Array.from([1, -1, 0, 2]), Float32Array.from([0.5, -0.5, 0, -2])], 0, 4);
    assert.deepEqual([...pcm], [32767, 16383, -32768, -16384, 0, 0, 32767, -32768]);
    const blob = await encodeWav([new Float32Array(300000)], 44100);
    assert.equal(blob.size, 44 + 600000);
});

test("EDL: Roundtrip Export → Import (Resolve-Format, Record-In = 3. Timecode)", () => {
    const markers = [
        { time: 12.5, color: "rgba(46, 204, 113, 0.95)", comment: "Chorus | Take 2" },
        { time: 3725.04, color: "var(--pc-red)", comment: "Ende" }
    ];
    const text = buildEdl(markers, 25, "Test");
    const parsed = parseEdlMarkers(text, 25);
    assert.equal(parsed.length, 2);
    assert.ok(Math.abs(parsed[0].time - 12.52) < 0.05);
    assert.equal(parsed[0].color, "rgba(46, 204, 113, 0.95)");
    assert.equal(parsed[0].comment, "Chorus / Take 2");
    assert.ok(Math.abs(parsed[1].time - 3725.04) < 0.05);
    assert.equal(secondsToTimecode(3661.48, 25), "01:01:01:12");
    assert.equal(timecodeToSeconds("01:00:00:12", 24), 3600.5);
    assert.equal(mapCssToEdlColorName("#00bcd4"), "ResolveColorCyan");
});

test("Projekt-Validierung: Begrenzung, Bereinigung, Ablehnung", () => {
    const p = normalizeProject({
        projectName: "<img src=x onerror=alert(1)>\nX",
        bpm: 99999,
        gridResolution: "evil",
        media: [{ filename: "../../etc/passwd" }, { filename: "media_0001.wav" }],
        tracks: [{
            name: "A".repeat(500), volume: 50, pan: -9,
            clips: [
                { mediaIndex: 1, start: -5, offset: 0, duration: 10, color: "javascript:x", fxEcho: { feedback: 5 } },
                { mediaIndex: 99, start: 0, duration: 1 },
                { mediaIndex: 1, start: 0, duration: -1 }
            ]
        }],
        markers: [{ time: 5, color: "url(javascript:alert(1))", comment: "ok" }]
    });
    assert.equal(p.media[0].filename, null, "Pfad-Traversal im Dateinamen abgelehnt");
    assert.equal(p.media[1].filename, "media_0001.wav");
    assert.equal(p.bpm, 400);
    assert.equal(p.gridResolution, "1/4");
    assert.equal(p.tracks[0].name.length, 64);
    assert.equal(p.tracks[0].volume, 2);
    assert.equal(p.tracks[0].pan, -1);
    assert.equal(p.tracks[0].clips.length, 1, "ungültige Clips verworfen");
    assert.equal(p.tracks[0].clips[0].start, 0);
    assert.equal(p.tracks[0].clips[0].color, null);
    assert.equal(p.tracks[0].clips[0].fxEcho.feedback, 0.99);
    assert.equal(p.markers[0].color, "var(--pc-red)");
    assert.ok(!p.projectName.includes("\n"));
    assert.throws(() => normalizeProject(null), ProjectValidationError);
    assert.throws(() => normalizeProject({ tracks: new Array(300).fill({}) }), ProjectValidationError);
});
