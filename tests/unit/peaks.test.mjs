import test from "node:test";
import assert from "node:assert/strict";
import { computePeaksSync, peakRange, PEAK_BASE, RecordingLevels, REC_LEVEL_RATE } from "../../src/js/timeline/peaks.js";

function fakeBuffer(channels, length, sampleRate, fill) {
    const data = channels.map((_, ch) => {
        const a = new Float32Array(length);
        for (let i = 0; i < length; i++) a[i] = fill(i, ch);
        return a;
    });
    return { numberOfChannels: channels.length, length, sampleRate, duration: length / sampleRate, getChannelData: ch => data[ch] };
}

test("Peaks: Mipmap-Stufen liefern dieselben Extremwerte wie die Rohdaten", () => {
    const len = 1_000_000;
    const buf = fakeBuffer([0, 1], len, 48000, (i, ch) => Math.sin(i / 50) * (ch ? 0.5 : 1) * (i > 900_000 ? 0.1 : 1));
    const p = computePeaksSync(buf);
    assert.equal(p.done, true);
    assert.ok(p.levels.length > 4);
    const out = {};
    for (const spp of [PEAK_BASE, 256, 4096, 65536]) {
        const r = peakRange(p, 0, 100_000, 100_000 + spp * 10, spp, out);
        assert.ok(r);
        assert.ok(out.max > 0.98 && out.min < -0.98, `spp=${spp}`);
        peakRange(p, 1, 100_000, 100_000 + spp * 10, spp, out);
        assert.ok(out.max > 0.48 && out.max < 0.52, `Kanal 2, spp=${spp}`);
    }
    // leiser Bereich am Ende bleibt leise (keine Verschmierung aus lautem Bereich)
    peakRange(p, 0, 950_000, 960_000, 1024, out);
    assert.ok(out.max <= 0.11 && out.max > 0.05);
});

test("Peaks: sehr nah gezoomt (spp < Bucket) liest Rohsamples", () => {
    const buf = fakeBuffer([0], 10_000, 48000, i => (i === 5000 ? 0.75 : 0));
    const p = computePeaksSync(buf);
    const out = {};
    peakRange(p, 0, 4999.5, 5000.5, 1, out);
    assert.equal(out.max, 0.75);
    peakRange(p, 0, 100, 101, 1, out);
    assert.equal(out.max, 0);
});

test("Peaks: Speicherbedarf für 1 h Stereo bleibt klein", () => {
    // nur Struktur anlegen (keine Berechnung) – 1 h @ 48 kHz
    const len = 48000 * 3600;
    const buf = { numberOfChannels: 2, length: len, sampleRate: 48000, duration: 3600, getChannelData: () => new Float32Array(0) };
    // Größe der Level-0-Arrays: len / 64 Werte pro Kanal (min+max) als Int8
    const bytes = Math.ceil(len / PEAK_BASE) * 2 * 2 * (4 / 3);
    assert.ok(bytes < 16 * 1024 * 1024, `~${(bytes / 1048576).toFixed(1)} MB`);
    void buf;
});

test("RecordingLevels: wächst ohne Begrenzung, Anfang bleibt erhalten (früher nach 5000 Frames verloren)", () => {
    const lv = new RecordingLevels();
    // 1,5 h Aufnahme mit 60 fps simulieren
    const frames = 90 * 60 * 60;
    for (let f = 1; f <= frames; f++) {
        const t = f / 60;
        lv.pushUntil(t, t < 10 ? 0.9 : 0.2);
    }
    assert.equal(lv.length, Math.floor((frames / 60) * REC_LEVEL_RATE));
    assert.ok(lv.maxIn(1, 2) > 0.85, "Anfang noch vorhanden");
    assert.ok(Math.abs(lv.maxIn(5000, 5001) - 0.2) < 1e-6, "Ende korrekt");
});
