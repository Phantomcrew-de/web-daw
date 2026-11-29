#!/usr/bin/env node
/**
 * Build der Web-Version.
 *
 *   dist/web/                    Mehrdatei-Version (Hosting, Electron, Android)
 *   dist/webdaw-standalone.html  Einzeldatei für den Offline-Start per Doppelklick (file://)
 *
 * Der Einzeldatei-Bundler ist bewusst klein und abhängigkeitsfrei (weniger Supply-Chain-Risiko).
 * Er unterstützt genau die Modul-Syntax, die dieses Projekt verwendet:
 *   import { a, b as c } from "./x.js";   export function|const|let|class …
 * und bricht bei zyklischen Imports ab (hält die Architektur sauber).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");
const WEB = path.join(DIST, "web");
const DOWNLOAD_URL = process.env.PCDAW_DOWNLOAD_URL || "https://github.com/Phantomcrew-de/web-daw/releases/latest";
/** Einzeldatei hat keine help.html daneben → Online-Handbuch (GitHub Pages) */
const HELP_URL = process.env.PCDAW_HELP_URL || "https://phantomcrew-de.github.io/web-daw/help.html";

function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }

function copyDir(from, to) {
    fs.mkdirSync(to, { recursive: true });
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        if (entry.name.startsWith(".")) continue;
        const a = path.join(from, entry.name);
        const b = path.join(to, entry.name);
        if (entry.isDirectory()) copyDir(a, b);
        else fs.copyFileSync(a, b);
    }
}

/* ---------------- Modul-Bundler ---------------- */
const IMPORT_RE = /import\s*\{([\s\S]*?)\}\s*from\s*["']([^"']+)["'];?/g;
const SIDE_IMPORT_RE = /^\s*import\s+["'][^"']+["'];?/m;
const EXPORT_FN_RE = /^export\s+(?:async\s+)?function\s*\*?\s*([A-Za-z0-9_$]+)/gm;
const EXPORT_DECL_RE = /^export\s+(?:const|let|var|class)\s+([A-Za-z0-9_$]+)/gm;

function parseModule(file) {
    const code = fs.readFileSync(file, "utf8");
    if (SIDE_IMPORT_RE.test(code)) throw new Error(`Seiteneffekt-Import nicht unterstützt: ${file}`);
    if (/^export\s+default/m.test(code) || /^export\s*\{/m.test(code) || /\bimport\s*\(/.test(code)) {
        throw new Error(`Nicht unterstützte Export-/Import-Syntax in ${file}`);
    }
    if (/^export\s+let\s/m.test(code)) throw new Error(`"export let" (Live-Binding) nicht erlaubt: ${file}`);
    const imports = [];
    const body = code.replace(IMPORT_RE, (_m, names, spec) => {
        const resolved = path.resolve(path.dirname(file), spec);
        const bindings = names.split(",").map(s => s.trim()).filter(Boolean).map(s => {
            const [orig, alias] = s.split(/\s+as\s+/);
            return { orig: orig.trim(), local: (alias || orig).trim() };
        });
        imports.push({ file: resolved, bindings });
        return "";
    });
    const exports = [];
    let m;
    while ((m = EXPORT_FN_RE.exec(body))) exports.push(m[1]);
    while ((m = EXPORT_DECL_RE.exec(body))) exports.push(m[1]);
    const stripped = body.replace(/^export\s+/gm, "");
    return { file, imports, exports, body: stripped };
}

export function bundle(entry) {
    const modules = new Map();
    const order = [];
    const visiting = new Set();
    const visit = (file, chain) => {
        if (modules.has(file)) return;
        if (visiting.has(file)) {
            throw new Error("Zyklischer Import: " + [...chain, file].map(f => path.relative(SRC, f)).join(" → "));
        }
        visiting.add(file);
        const mod = parseModule(file);
        for (const imp of mod.imports) visit(imp.file, [...chain, file]);
        visiting.delete(file);
        modules.set(file, mod);
        order.push(mod);
    };
    visit(path.resolve(entry), []);

    const ids = new Map(order.map((m, i) => [m.file, `__m${i}`]));
    let out = `(function () {\n"use strict";\n`;
    for (const mod of order) {
        const rel = path.relative(SRC, mod.file).replace(/\\/g, "/");
        out += `/* ---- ${rel} ---- */\nconst ${ids.get(mod.file)} = (function () {\n`;
        for (const imp of mod.imports) {
            const target = modules.get(imp.file);
            for (const b of imp.bindings) {
                if (!target.exports.includes(b.orig)) {
                    throw new Error(`${rel}: "${b.orig}" wird von ${path.relative(SRC, imp.file)} nicht exportiert`);
                }
            }
            out += `const { ${imp.bindings.map(b => b.orig === b.local ? b.orig : `${b.orig}: ${b.local}`).join(", ")} } = ${ids.get(imp.file)};\n`;
        }
        out += mod.body + `\nreturn { ${mod.exports.join(", ")} };\n})();\n`;
    }
    out += "})();\n";
    return { code: out, modules: order.map(m => path.relative(SRC, m.file)) };
}

/* ---------------- Standalone-HTML ---------------- */
function sha256(s) {
    return "'sha256-" + crypto.createHash("sha256").update(s, "utf8").digest("base64") + "'";
}

function buildStandalone() {
    const html = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
    const css = fs.readFileSync(path.join(SRC, "css", "daw.css"), "utf8");
    const vendors = ["jszip.min.js", "lame.min.js"]
        .map(f => path.join(SRC, "vendor", f))
        .filter(f => fs.existsSync(f))
        .map(f => fs.readFileSync(f, "utf8"));
    const { code } = bundle(path.join(SRC, "js", "main.js"));
    const icon = "data:image/svg+xml;base64," + fs.readFileSync(path.join(SRC, "assets", "icon.svg")).toString("base64");

    const scripts = [...vendors, code];
    const csp = [
        "default-src 'none'",
        `script-src ${scripts.map(sha256).join(" ")}`,
        `style-src ${sha256(css)}`,
        "img-src data: blob:",
        "media-src blob:",
        "connect-src blob: data:",
        "worker-src blob:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'"
    ].join("; ");

    let out = html
        .replace(/<meta http-equiv="Content-Security-Policy"[\s\S]*?>/, `<meta http-equiv="Content-Security-Policy" content="${csp}">`)
        .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${icon}">`)
        .replace(/<link rel="stylesheet" href="css\/daw.css">/, () => `<style>${css}</style>`)
        .replace(/href="download.html"/, `href="${DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer"`)
        .replace('id="btnHelp"', `id="btnHelp" data-external="${HELP_URL}"`)
        .replace(/<div id="helpOverlay"[\s\S]*?<\/iframe>\s*<\/div>\s*<\/div>/, "")
        .replace(/<script type="module" src="js\/main.js"><\/script>/,
            () => scripts.map(s => `<script>${s.replace(/<\/script/gi, "<\\/script")}</script>`).join("\n"));
    if (out.includes('src="js/main.js"')) throw new Error("Script-Platzhalter in index.html nicht gefunden");
    fs.writeFileSync(path.join(DIST, "webdaw-standalone.html"), out);
}

/**
 * Mehrdatei-Version: alle Module zu js/app.js bündeln (ein Request statt Import-Wasserfall
 * aus ~40 Dateien → deutlich schnellerer Start, v. a. in der Desktop-App).
 */
function bundleWeb() {
    const { code } = bundle(path.join(SRC, "js", "main.js"));
    fs.writeFileSync(path.join(WEB, "js", "app.js"), code);
    const indexPath = path.join(WEB, "index.html");
    const html = fs.readFileSync(indexPath, "utf8");
    const out = html.replace('<script type="module" src="js/main.js"></script>', '<script src="js/app.js" defer></script>');
    if (out === html) throw new Error("Script-Platzhalter in index.html nicht gefunden");
    fs.writeFileSync(indexPath, out);
    // Modul-Quellen werden in dist/web nicht gebraucht
    for (const entry of fs.readdirSync(path.join(WEB, "js"), { withFileTypes: true })) {
        if (entry.isDirectory()) rmrf(path.join(WEB, "js", entry.name));
    }
    rmrf(path.join(WEB, "js", "main.js"));
}

/** Bricht ab, wenn für die Web-Version nötige Dateien fehlen (statt 404 erst im Browser). */
function checkWebComplete() {
    const need = ["index.html", "download.html", "help.html", "js/app.js", "js/help.js", "js/rec-peaks-worklet.js",
        "css/daw.css", "css/help.css", "vendor/jszip.min.js", "vendor/lame.min.js",
        ...["Handbuch", "Manual"].flatMap(n => ["pdf", "epub", "docx", "md", "xml"]
            .map(ext => `handbook/Phantomcrew-WebDAW-${n}.${ext}`))];
    const missing = need.filter(f => !fs.existsSync(path.join(WEB, f)));
    if (missing.length) {
        const msg = `Web-Version unvollständig, es fehlt: ${missing.join(", ")} – bitte "npm install" ausführen.`;
        if (process.env.CI || process.argv.includes("--strict")) throw new Error(msg);
        console.warn("WARNUNG: " + msg);
    }
}

/** dist/web als ZIP – genau diesen Inhalt per FTP auf den Webserver laden */
async function zipWeb() {
    let JSZip;
    try { JSZip = createRequire(import.meta.url)("jszip"); } catch (_) {
        console.warn("WARNUNG: jszip nicht installiert – Phantomcrew-WebDAW-web.zip wird nicht erzeugt.");
        return;
    }
    const zip = new JSZip();
    const add = (dir, rel) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, e.name);
            const r = rel ? `${rel}/${e.name}` : e.name;
            if (e.isDirectory()) add(full, r);
            else zip.file(r, fs.readFileSync(full));
        }
    };
    add(WEB, "");
    zip.file("LIESMICH.txt",
        "Phantomcrew Web DAW – Web-Version\n\n" +
        "Den gesamten Inhalt dieses Archivs (index.html, download.html, js/, css/, vendor/, assets/ …)\n" +
        "per FTP in das gewünschte Verzeichnis des Webservers hochladen. Ordnerstruktur beibehalten.\n" +
        "Wichtig: HTTPS verwenden – sonst ist kein Mikrofonzugriff möglich.\n" +
        "Empfohlene Sicherheits-Header: siehe docs/HOSTING.md im Repository.\n");
    const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    fs.writeFileSync(path.join(DIST, "Phantomcrew-WebDAW-web.zip"), buf);
}

function ensureVendor() {
    const want = [
        ["jszip/dist/jszip.min.js", "jszip.min.js"],
        ["lamejs/lame.min.js", "lame.min.js"]
    ];
    fs.mkdirSync(path.join(SRC, "vendor"), { recursive: true });
    for (const [from, to] of want) {
        const src = path.join(ROOT, "node_modules", from);
        const dst = path.join(SRC, "vendor", to);
        if (fs.existsSync(src)) fs.copyFileSync(src, dst);
        else if (!fs.existsSync(dst)) console.warn(`WARNUNG: ${from} fehlt – bitte "npm ci" ausführen.`);
    }
}

async function main() {
    const onlyCheck = process.argv.includes("--check");
    if (onlyCheck) {
        const { modules } = bundle(path.join(SRC, "js", "main.js"));
        console.log(`Modulgraph OK (${modules.length} Module, keine Zyklen).`);
        return;
    }
    ensureVendor();
    rmrf(WEB);
    fs.mkdirSync(DIST, { recursive: true });
    copyDir(SRC, WEB);
    bundleWeb();
    checkWebComplete();
    buildStandalone();
    await zipWeb();
    console.log("Build fertig: dist/web/, dist/Phantomcrew-WebDAW-web.zip (für FTP/Webserver) und dist/webdaw-standalone.html");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch(err => { console.error(err.message || err); process.exit(1); });
}
