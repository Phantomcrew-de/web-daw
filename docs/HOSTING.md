# Web-Version hosten

**Kurz:** Nicht den Ordner `src/` hochladen, sondern den Inhalt von `dist/web/` (entsteht bei
`npm run build` bzw. beim Veröffentlichungs-Skript) – oder `Phantomcrew-WebDAW-web.zip` aus dem
GitHub-Release entpacken und per FTP hochladen. Ordnerstruktur beibehalten (`js/`, `css/`, `vendor/`, `assets/`).

`npm run build` erzeugt `dist/web/` (Editor `index.html`, Download-Seite `download.html`,
`privacy.html`, `imprint.html`). Der Ordner kann auf jedem statischen Webserver liegen.
Der Workflow `.github/workflows/pages.yml` veröffentlicht ihn automatisch auf GitHub Pages.

## Empfohlene HTTP-Header

GitHub Pages erlaubt keine eigenen Header – dort greift die CSP aus den `<meta>`-Tags.
Auf eigenem Server (nginx/Apache/Caddy) zusätzlich setzen:

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: microphone=(self), camera=(), geolocation=(), payment=(), usb=()
Cross-Origin-Opener-Policy: same-origin
Strict-Transport-Security: max-age=31536000; includeSubDomains
```

Beispiel nginx:

```nginx
location / {
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header Permissions-Policy "microphone=(self), camera=(), geolocation=()" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
}
types { application/octet-stream pcdawproj; application/epub+zip epub; text/markdown md; }
```

Server-Logs: IP-Adressen nur so lange wie nötig speichern (z. B. 7 Tage) oder kürzen.

Mikrofonzugriff funktioniert nur über **HTTPS** (oder `localhost`).
