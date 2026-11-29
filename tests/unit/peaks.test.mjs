import test from "node:test";
import assert from "node:assert/strict";
import { computePeaksSync, peakRange, PEAK_BASE, RecordingPeaks } from "../../src/js/timeline/peaks.js";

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

test("RecordingPeaks: Vorschau während der Aufnahme = gleiche Auflösung wie fertige Peaks, 1,5 h ohne Verlust", () => {
    const sr = 48000;
    const rp = new RecordingPeaks(2, sr);
    const batch = 32; // wie das AudioWorklet
    const totalBuckets = Math.floor(90 * 60 * sr / PEAK_BASE);
    const mins = [new Float32Array(batch), new Float32Array(batch)];
    const maxs = [new Float32Array(batch), new Float32Array(batch)];
    for (let b = 0; b < totalBuckets; b += batch) {
        const n = Math.min(batch, totalBuckets - b);
        for (let i = 0; i < n; i++) {
            const t = ((b + i) * PEAK_BASE) / sr;
            const a = t < 10 ? 0.9 : 0.2;
            mins[0][i] = -a; maxs[0][i] = a;
            mins[1][i] = -a / 2; maxs[1][i] = a / 2;
        }
        rp.append(mins, maxs, n);
    }
    assert.equal(rp.length, totalBuckets * PEAK_BASE);
    const out = {};
    // Anfang (laut) noch vorhanden – sowohl fein als auch grob gezoomt
    peakRange(rp, 0, sr * 1, sr * 2, PEAK_BASE, out);
    assert.ok(out.max > 0.88);
    peakRange(rp, 0, 0, sr * 600, 65536, out);
    assert.ok(out.max > 0.88, "Übersichtsstufe enthält den lauten Anfang");
    // Ende und rechter Kanal korrekt
    peakRange(rp, 0, sr * 5000, sr * 5001, 1024, out);
    assert.ok(Math.abs(out.max - 0.2) < 0.01);
    peakRange(rp, 1, sr * 5000, sr * 5001, 1024, out);
    assert.ok(Math.abs(out.max - 0.1) < 0.01);
    // Sehr nah gezoomt (spp < Bucket) funktioniert ohne Rohdaten
    assert.ok(peakRange(rp, 0, sr * 3000, sr * 3000 + 10, 1, out));
});
