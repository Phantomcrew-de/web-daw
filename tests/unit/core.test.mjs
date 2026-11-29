import test from "node:test";
import assert from "node:assert/strict";
import { formatTime, safeFileName, sanitizeCssColor, sanitizeLine, sanitizeClipColor, toNumber } from "../../src/js/core/utils.js";
import { state } from "../../src/js/core/state.js";
import { computeGridLines, getGridStepSeconds, quantizeToGrid } from "../../src/js/timeline/grid.js";

test("formatTime: unter und über einer Stunde", () => {
    assert.equal(formatTime(0), "00:00.000");
    assert.equal(formatTime(75.5), "01:15.500");
    assert.equal(formatTime(3600), "1:00:00.000");
    assert.equal(formatTime(6000.25), "1:40:00.250");
    assert.equal(formatTime(-3), "00:00.000");
    assert.equal(formatTime(NaN), "00:00.000");
});

test("safeFileName entfernt Pfadtrenner und Sonderzeichen", () => {
    assert.equal(safeFileName("../../etc/passwd"), "etc_passwd");
    assert.equal(safeFileName("Mein Song ä"), "Mein_Song");
    assert.equal(safeFileName(""), "phantomcrew_project");
});

test("sanitizeCssColor lässt nur harmlose Farben zu", () => {
    assert.equal(sanitizeCssColor("rgba(52, 152, 219, 0.95)"), "rgba(52, 152, 219, 0.95)");
    assert.equal(sanitizeCssColor("#ff5050"), "#ff5050");
    assert.equal(sanitizeCssColor("var(--pc-red)"), "var(--pc-red)");
    assert.equal(sanitizeCssColor("red; background:url(https://evil)"), "var(--pc-red)");
    assert.equal(sanitizeCssColor("expression(alert(1))"), "var(--pc-red)");
    assert.equal(sanitizeCssColor(42), "var(--pc-red)");
});

test("sanitizeLine / sanitizeClipColor / toNumber", () => {
    assert.equal(sanitizeLine("a\nb\u0000c", 10), "a bc");
    assert.equal(sanitizeLine("x".repeat(200), 64).length, 64);
    assert.equal(sanitizeClipColor("green"), "green");
    assert.equal(sanitizeClipColor("\"><img>"), null);
    assert.equal(toNumber("12.5", 0, 0, 10), 10);
    assert.equal(toNumber("abc", 7), 7);
    assert.equal(toNumber(Infinity, 3), 3);
});

test("Grid: exakte Linienpositionen auch nach Stunden (kein Drift)", () => {
    state.bpm = 123;            // ungerade BPM → gebrochene Pixelabstände
    state.gridResolution = "1/16";
    const step = getGridStepSeconds();
    const pps = 100 * 3.7;
    const t0 = 5 * 3600;        // 5 Stunden
    const scrollX = t0 * pps;
    const lines = computeGridLines(t0, t0 + 3, pps, scrollX, 1);
    assert.ok(lines.length > 10);
    for (const l of lines) {
        const t = (l.x + scrollX) / pps;
        const k = Math.round(t / step);
        assert.ok(Math.abs(t - k * step) < 1e-9, "Linie liegt exakt auf dem Raster");
    }
    // Taktlinien genau alle 16 Schritte
    const bars = lines.filter(l => l.bar);
    for (const b of bars) {
        const k = Math.round(((b.x + scrollX) / pps) / step);
        assert.equal(k % 16, 0);
    }
});

test("Grid: Ausdünnung bei starkem Herauszoomen", () => {
    state.bpm = 120;
    state.gridResolution = "1/16";
    const pps = 0.2; // 0,2 px/s
    const lines = computeGridLines(0, 3600, pps, 0, 8);
    assert.ok(lines.length < 200, "nicht tausende Linien");
    for (let i = 1; i < lines.length; i++) assert.ok(lines[i].x - lines[i - 1].x >= 8 - 1e-9);
});

test("Quantisierung", () => {
    state.bpm = 120;
    state.gridResolution = "1/4";
    state.isRecording = false;
    assert.equal(quantizeToGrid(1.26), 1.5);
    assert.equal(quantizeToGrid(1.24), 1.0);
    state.isRecording = true;
    assert.equal(quantizeToGrid(1.26), 1.26);
    state.isRecording = false;
});
