#!/usr/bin/env node
/**
 * Minimaler statischer Server für Entwicklung und E2E-Tests (keine Abhängigkeiten).
 * Setzt dieselben Sicherheits-Header, die auch für das Hosting empfohlen werden.
 *
 *   node scripts/serve.mjs [verzeichnis] [port]
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] || "src");
const port = Number(process.argv[3] || process.env.PORT || 8080);

const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".wav": "audio/wav",
    ".pcdawproj": "application/octet-stream",
    ".webmanifest": "application/manifest+json",
    ".txt": "text/plain; charset=utf-8",
    ".pdf": "application/pdf",
    ".epub": "application/epub+zip",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".md": "text/markdown; charset=utf-8",
    ".xml": "application/xml; charset=utf-8"
};

export const SECURITY_HEADERS = {
    "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; " +
        "media-src 'self' blob:; connect-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; " +
        "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "microphone=(self), camera=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Frame-Options": "SAMEORIGIN"
};

const server = http.createServer((req, res) => {
    try {
        const url = new URL(req.url, "http://localhost");
        let rel = decodeURIComponent(url.pathname);
        if (rel.endsWith("/")) rel += "index.html";
        const file = path.normalize(path.join(root, rel));
        // Path-Traversal verhindern
        if (file !== root && !file.startsWith(root + path.sep)) {
            res.writeHead(403).end("Forbidden");
            return;
        }
        fs.stat(file, (err, st) => {
            if (err || !st.isFile()) {
                res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
                return;
            }
            res.writeHead(200, {
                "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
                "Content-Length": st.size,
                "Cache-Control": "no-store",
                ...SECURITY_HEADERS
            });
            fs.createReadStream(file).pipe(res);
        });
    } catch (_) {
        res.writeHead(400).end("Bad request");
    }
});

server.listen(port, "127.0.0.1", () => {
    console.log(`Serving ${root} on http://127.0.0.1:${port}`);
});
