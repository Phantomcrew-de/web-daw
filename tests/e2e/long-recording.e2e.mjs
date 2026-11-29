#!/usr/bin/env node
/**
 * E2E-Regressionstest für das ursprüngliche Problem:
 * „Bei Aufnahmen über einer Stunde spinnt die Anzeige, es ruckelt, die Waveform
 *  verschwindet und das Grid stimmt hinten raus nicht mehr.“
 *
 * Ablauf: 100-Minuten-WAV erzeugen → importieren → ans Ende springen →
 * Waveform-Pixel prüfen (Start, Ende, max. Zoom) → Wiedergabe mit Mitlauf bei 1:35 h
 * messen (Frame-Zeiten) → Grid-Linien gegen Sollpositionen prüfen → Fake-Mikrofon-Aufnahme.
 *
 *   node tests/e2e/long-recording.e2e.mjs        (vorher: npm run build)
 * Optional: PLAYWRIGHT_MODULE=/pfad/zu/playwright CHROME_PATH=/usr/bin/google-chrome
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WEB = path.join(ROOT, "dist", "web");
const OUT = path.join(ROOT, "test-results");
fs.mkdirSync(OUT, { recursive: true });

const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const chromium = pw.chromium || (pw.default && pw.default.chromium);

/* ---------- Test-WAV erzeugen (100 min, mono, 16 kHz) ---------- */
function makeWav(file, minutes, sr) {
    const n = minutes * 60 * sr;
    const header = Buffer.alloc(44);
    header.write("RIFF", 0); header.writeUInt32LE(36 + n * 2, 4); header.write("WAVE", 8);
    header.write("fmt ", 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
    header.writeUInt32LE(sr, 24); header.writeUInt32LE(sr * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
    header.write("data", 36); header.writeUInt32LE(n * 2, 40);
    const fd = fs.openSync(file, "w");
    fs.writeSync(fd, header);
    const chunk = new Int16Array(sr * 10);
    for (let s = 0; s < n; s += chunk.length) {
        const len = Math.min(chunk.length, n - s);
        for (let i = 0; i < len; i++) {
            const t = (s + i) / sr;
            const amp = (t % 30) < 2 ? 0 : 0.15 + 0.6 * ((t % 60) / 60);
            chunk[i] = Math.round(Math.sin(2 * Math.PI * 220 * t) * amp * 32767);
        }
        fs.writeSync(fd, Buffer.from(chunk.buffer, 0, len * 2));
    }
    fs.closeSync(fd);
}

/* ---------- statischer Server ---------- */
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = path.normalize(path.join(WEB, rel === "/" ? "index.html" : rel));
    if (!file.startsWith(WEB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const wav = path.join(os.tmpdir(), "pcdaw-e2e-100min.wav");
if (!fs.existsSync(wav)) makeWav(wav, 100, 16000);

const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"]
});
const ctx = await browser.newContext({ viewport: { width: 1400, height: 850 }, permissions: ["microphone"] });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
page.on("console", m => { if (m.type() === "error" && !/404/.test(m.text())) errors.push(m.text()); });

const redPixels = () => page.evaluate(() => {
    let count = 0;
    document.querySelectorAll(".clip:not(.offscreen) canvas.clip-waveform").forEach(c => {
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 120) count++;
    });
    return count;
});

try {
    await page.goto(`${base}/index.html`);
    await page.click("#btnImportAudio");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#btnImportAudioLegacy")]);
    await chooser.setFiles(wav);
    await page.waitForFunction(() => document.querySelector(".clip") && document.getElementById("loadingOverlay").style.display === "none", null, { timeout: 180000 });
    await page.waitForTimeout(4000);
    assert.ok(await redPixels() > 1000, "Waveform am Anfang sichtbar");

    await page.keyboard.press("Shift+ArrowDown");
    await page.waitForTimeout(400);
    assert.equal(await page.textContent("#timecode"), "1:40:00.000");
    assert.ok(await redPixels() > 1000, "Waveform am Ende (1:40 h) sichtbar");
    await page.screenshot({ path: path.join(OUT, "end-100min.png") });

    // Grid: bei 120 BPM liegt alle 2 s eine Taktlinie – Pixel an der Sollposition prüfen
    const gridOk = await page.evaluate(() => {
        const ruler = document.getElementById("timelineCanvas");
        const grid = document.getElementById("lanesGrid");
        const g = grid.getContext("2d");
        const ratio = grid.width / parseFloat(grid.style.width);
        // aus dem Lineal: 1 s ≙ 100 px bei Zoom 1; Playhead steht bei 6000 s
        const ph = document.getElementById("playhead");
        const phX = parseFloat(ph.style.transform.replace(/[^0-9.\-]/g, ""));
        // Grid-Canvas ist um den Raster-Ausschnitt verschoben (translate(x, y))
        const gx = parseFloat((/translate\((-?[\d.]+)px/.exec(grid.style.transform) || [0, 0])[1]);
        let hits = 0;
        for (let k = 1; k <= 4; k++) {
            const x = Math.round((phX - gx - k * 200) * ratio); // 2 s = 200 px
            const px = g.getImageData(x, 5, 2, 1).data;
            if (px[3] > 0) hits++;
        }
        return { hits, rulerW: ruler.width };
    });
    assert.equal(gridOk.hits, 4, "Taktlinien liegen exakt 2 s vor dem Ende");

    for (let i = 0; i < 60; i++) { await page.keyboard.down("Control"); await page.mouse.move(800, 300); await page.mouse.wheel(0, -120); await page.keyboard.up("Control"); }
    await page.waitForTimeout(300);
    assert.ok(await redPixels() > 200, "Waveform bei maximalem Zoom sichtbar");
    await page.screenshot({ path: path.join(OUT, "end-maxzoom.png") });

    for (let i = 0; i < 60; i++) { await page.keyboard.down("Control"); await page.mouse.wheel(0, 120); await page.keyboard.up("Control"); }
    for (let i = 0; i < 6; i++) { await page.keyboard.down("Control"); await page.mouse.wheel(0, -120); await page.keyboard.up("Control"); }
    for (let i = 0; i < 150; i++) await page.keyboard.press("Shift+ArrowLeft");
    const frames = await page.evaluate(async () => {
        document.getElementById("btnPlay").click();
        await new Promise(r => setTimeout(r, 400));
        const t = []; let last = performance.now();
        await new Promise(res => { const f = ts => { t.push(ts - last); last = ts; if (t.length < 240) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
        document.getElementById("btnStop").click();
        t.sort((a, b) => a - b);
        return { median: t[120], p95: t[228] };
    });
    console.log("Frame-Zeiten bei Wiedergabe mit Mitlauf (ms):", frames);
    assert.ok(frames.p95 < 34, "kein Ruckeln (p95 < 34 ms)");

    // Aufnahme mit Fake-Mikrofon
    await page.click("#btnAddTrack");
    await page.locator(".recBtn").nth(1).click();
    await page.keyboard.press("Shift+ArrowUp");
    await page.click("#btnRecord");
    await page.waitForTimeout(4000);
    await page.click("#btnRecord");
    await page.waitForFunction(() => document.getElementById("btnRecord").textContent === "●" &&
        !document.querySelector(".clip.recording-preview") &&
        document.getElementById("loadingOverlay").style.display === "none", null, { timeout: 30000 });
    const label = await page.evaluate(() => document.querySelectorAll(".clip-label")[1].textContent);
    assert.match(label, /^[34]\.\d\d s/, "Aufnahme ca. 4 s lang");
    await page.screenshot({ path: path.join(OUT, "recording.png") });

    assert.deepEqual(errors, [], "keine JavaScript-Fehler");
    console.log("E2E OK");
} finally {
    await browser.close();
    server.close();
}
