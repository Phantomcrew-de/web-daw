#!/usr/bin/env node
/**
 * Erzeugt die Download-Fassungen des Handbuchs aus src/help.html:
 *   src/handbook/Phantomcrew-WebDAW-Handbuch.{pdf,epub,docx,md,xml}  (Deutsch)
 *   src/handbook/Phantomcrew-WebDAW-Manual.{pdf,epub,docx,md,xml}    (English)
 *
 * Benötigt: Playwright-Chromium (devDependency; einmalig "npx playwright install chromium")
 * und pandoc (https://pandoc.org, macOS: "brew install pandoc").
 * Die erzeugten Dateien liegen im Repository – der normale Build braucht keines der beiden Werkzeuge.
 *
 *   npm run handbook
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const OUT = path.join(SRC, "handbook");
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;

const LANGS = {
    de: { file: "Phantomcrew-WebDAW-Handbuch", title: "Phantomcrew Web DAW", subtitle: "Benutzerhandbuch",
        toc: "Inhalt", version: "Version", page: "Seite" },
    en: { file: "Phantomcrew-WebDAW-Manual", title: "Phantomcrew Web DAW", subtitle: "User Manual",
        toc: "Contents", version: "Version", page: "Page" }
};

function need(cmd, args) {
    try { execFileSync(cmd, args, { stdio: "ignore" }); return true; } catch (_) { return false; }
}

async function loadPlaywright() {
    try { return await import("playwright"); } catch (_) { /* weiter */ }
    if (process.env.PLAYWRIGHT_MODULE) return import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
    throw new Error("Playwright fehlt – bitte \"npm install\" und \"npx playwright install chromium\" ausführen.");
}

const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const PRINT_CSS = `
@page { size: A4; margin: 18mm 18mm 20mm; }
* { box-sizing: border-box; }
body { font: 10.5pt/1.55 "Helvetica Neue", Arial, sans-serif; color: #10153f; margin: 0; }
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: flex-end;
  padding: 0 0 30mm; border-bottom: 3mm solid #FF5050; break-after: page; }
.cover .brand { font: 700 30pt/1.1 "Avenir Next Condensed", "Arial Narrow", Arial, sans-serif; color: #000436; margin: 0; }
.cover .brand span { color: #FF5050; }
.cover .sub { font: 400 20pt/1.2 "Avenir Next Condensed", "Arial Narrow", Arial, sans-serif; color: #000436; margin: 4mm 0 10mm; }
.cover .meta { color: #4a5078; margin: 0; }
h1 { font: 700 21pt/1.15 "Avenir Next Condensed", "Arial Narrow", Arial, sans-serif; color: #000436;
  break-before: page; margin: 0 0 4mm; padding-bottom: 2mm; border-bottom: 0.6mm solid #FF5050; }
h2 { font: 700 14pt/1.25 "Avenir Next Condensed", "Arial Narrow", Arial, sans-serif; color: #000436; margin: 7mm 0 2mm; break-after: avoid; }
h3 { font-size: 11.5pt; margin: 5mm 0 1.5mm; break-after: avoid; }
nav.toc h1 { break-before: auto; }
nav.toc ol { list-style: none; padding: 0; columns: 1; }
nav.toc li { margin: 1.4mm 0; }
nav.toc a { color: #10153f; text-decoration: none; }
nav.toc li.l2 { padding-left: 6mm; color: #4a5078; font-size: 9.5pt; }
ul, ol { padding-left: 5mm; }
li { margin: 0.8mm 0; break-inside: avoid; }
li::marker { color: #FF5050; }
code { font: 9pt "SF Mono", Menlo, Consolas, monospace; background: #eef0f6; padding: 0.3mm 1mm; border-radius: 1mm; }
.example { background: #f4f5fa; border-left: 1.2mm solid #FF5050; padding: 3mm 5mm; margin: 4mm 0; break-inside: avoid; }
a { color: inherit; }
`;

const EPUB_CSS = `
body { font-family: sans-serif; line-height: 1.5; }
h1, h2, h3 { color: #000436; }
h1 { border-bottom: 2px solid #FF5050; padding-bottom: 0.2em; }
code { font-family: monospace; background: #eef0f6; padding: 0 0.2em; }
.example { border-left: 4px solid #FF5050; background: #f4f5fa; padding: 0.6em 1em; margin: 1em 0; }
`;

async function extract(page, lang) {
    await page.goto(pathToFileURL(path.join(SRC, "help.html")).href + `?lang=${lang}&theme=light`);
    return page.evaluate(() => {
        const src = document.getElementById("content");
        // Ausgeblendete (andere Sprache) entfernen, solange Styles noch gelten
        src.querySelectorAll("*").forEach(el => { if (getComputedStyle(el).display === "none") el.dataset.drop = "1"; });
        const c = src.cloneNode(true);
        c.querySelectorAll("[data-drop]").forEach(el => el.remove());
        c.querySelectorAll("span").forEach(s => { if (!s.attributes.length || s.className.startsWith("lang-")) s.replaceWith(...s.childNodes); });
        c.querySelectorAll("[class]").forEach(el => {
            const keep = el.classList.contains("example");
            el.removeAttribute("class");
            if (keep) el.className = "example";
        });
        c.querySelectorAll("h1, h2, h3").forEach(h => { h.textContent = h.textContent.replace(/\s+/g, " ").trim(); });
        const toc = [...c.querySelectorAll("h1[id], h2[id]")].map(h => ({ level: h.tagName === "H1" ? 1 : 2, id: h.id, text: h.textContent }));
        return { html: c.innerHTML, toc };
    });
}

async function main() {
    if (!need("pandoc", ["--version"])) throw new Error("pandoc fehlt – macOS: \"brew install pandoc\", Linux: Paketmanager.");
    const { chromium } = await loadPlaywright();
    const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
    const page = await browser.newPage();       // lädt help.html (mit dessen CSP)
    const printPage = await browser.newPage();  // eigene Seite ohne CSP für die Druckfassung
    fs.mkdirSync(OUT, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pcdaw-handbook-"));
    const epubCss = path.join(tmp, "epub.css");
    fs.writeFileSync(epubCss, EPUB_CSS);

    for (const [lang, L] of Object.entries(LANGS)) {
        const { html, toc } = await extract(page, lang);
        const date = new Date().toISOString().slice(0, 10);

        /* PDF (Chromium, mit Titelseite, Inhaltsverzeichnis und Seitenzahlen) */
        const tocHtml = `<nav class="toc"><h1>${L.toc}</h1><ol>${toc.map(t =>
            `<li class="l${t.level}"><a href="#${t.id}">${esc(t.text)}</a></li>`).join("")}</ol></nav>`;
        const printDoc = `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><title>${L.title} – ${L.subtitle}</title>
<style>${PRINT_CSS}</style></head><body>
<section class="cover"><p class="brand">Phantomcrew <span>Web DAW</span></p><p class="sub">${L.subtitle}</p>
<p class="meta">${L.version} ${VERSION} · ${date}</p></section>
${tocHtml}
<main>${html}</main></body></html>`;
        await printPage.setContent(printDoc, { waitUntil: "load" });
        await printPage.pdf({
            path: path.join(OUT, `${L.file}.pdf`), format: "A4", printBackground: true, preferCSSPageSize: true,
            displayHeaderFooter: true, headerTemplate: "<span></span>",
            footerTemplate: `<div style="font:8px Arial,sans-serif;color:#667;width:100%;padding:0 18mm;display:flex;justify-content:space-between">
<span>Phantomcrew Web DAW · ${L.subtitle}</span><span>${L.page} <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
            outline: true, tagged: true
        });

        /* Pandoc-Formate aus einer schlanken HTML-Fassung */
        const plain = path.join(tmp, `${lang}.html`);
        fs.writeFileSync(plain, `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><title>${L.title} – ${L.subtitle}</title></head><body>${html}</body></html>`);
        const meta = ["--metadata", `title=${L.title} – ${L.subtitle}`, "--metadata", `lang=${lang}`,
            "--metadata", "author=Phantomcrew", "--metadata", `date=${L.version} ${VERSION}, ${date}`];
        const pandoc = (to, out, extra = []) =>
            execFileSync("pandoc", [plain, "-f", "html", "-t", to, "-s", ...meta, ...extra, "-o", path.join(OUT, out)]);

        pandoc("epub3", `${L.file}.epub`, ["--css", epubCss, "--split-level=1", "--toc", "--toc-depth=2"]);
        pandoc("docx", `${L.file}.docx`, ["--toc", "--toc-depth=2"]);
        pandoc("docbook5", `${L.file}.xml`);
        pandoc("gfm", `${L.file}.md`, ["--wrap=none"]);
        // Markdown: Titel als Überschrift voranstellen (gfm kennt keinen Titelblock)
        const mdPath = path.join(OUT, `${L.file}.md`);
        const md = fs.readFileSync(mdPath, "utf8").replace(/^---[\s\S]*?---\s*/, "");
        fs.writeFileSync(mdPath, `# ${L.title} – ${L.subtitle}\n\n${L.version} ${VERSION}\n\n${md.replace(/^(#+) /gm, "#$1 ")}`);
        console.log(`Handbuch (${lang}): pdf, epub, docx, xml, md`);
    }
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
