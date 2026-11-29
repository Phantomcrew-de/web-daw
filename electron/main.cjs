/**
 * Electron-Hauptprozess – Phantomcrew Web DAW
 *
 * Sicherheitskonzept (Electron Security Checklist, OWASP ASVS V14):
 *  - Renderer ohne Node.js (nodeIntegration: false, contextIsolation: true, sandbox: true)
 *  - Inhalte über eigenes Protokoll app://daw/ statt file:// (eigener Origin, CSP-Header,
 *    Schutz vor Path-Traversal, keine Datei-Privilegien)
 *  - Keine Navigation/neuen Fenster auf fremde Seiten; externe Links nur auf Allowlist
 *    im Standardbrowser
 *  - Nur die Berechtigung "Mikrofon" wird gewährt – alles andere wird abgelehnt
 *  - Keine Telemetrie, kein Auto-Updater, keine Netzwerkzugriffe der App selbst
 */
"use strict";

const { app, BrowserWindow, protocol, net, session, shell, systemPreferences, dialog, Menu } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const SCHEME = "app";
const HOST = "daw";
const ORIGIN = `${SCHEME}://${HOST}`;
const WEB_ROOT = path.join(__dirname, "..", "dist", "web");

const CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self' blob: data:",
    "font-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'"
].join("; ");

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".wav": "audio/wav",
    ".pdf": "application/pdf",
    ".epub": "application/epub+zip",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".md": "text/markdown; charset=utf-8",
    ".xml": "application/xml; charset=utf-8",
    ".pcdawproj": "application/octet-stream"
};

/** Externe Links, die im Standardbrowser geöffnet werden dürfen */
const EXTERNAL_ALLOW = [/^https:\/\/github\.com\/Phantomcrew-de\//, /^https:\/\/phantomcrew\.de\//];

protocol.registerSchemesAsPrivileged([{
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true }
}]);

app.enableSandbox();

// Nur eine Instanz (verhindert doppelte Audio-Geräte-Belegung)
if (!app.requestSingleInstanceLock()) {
    app.quit();
}

function isAllowedExternal(url) {
    return EXTERNAL_ALLOW.some(re => re.test(url));
}

function registerProtocol() {
    protocol.handle(SCHEME, async request => {
        try {
            const url = new URL(request.url);
            if (url.host !== HOST || request.method !== "GET") return new Response("Forbidden", { status: 403 });
            let rel = decodeURIComponent(url.pathname);
            if (rel === "/" || rel === "") rel = "/index.html";
            const file = path.normalize(path.join(WEB_ROOT, rel));
            if (!file.startsWith(WEB_ROOT + path.sep)) return new Response("Forbidden", { status: 403 });
            const res = await net.fetch(pathToFileURL(file).toString());
            if (!res.ok) return new Response("Not found", { status: 404 });
            const headers = new Headers();
            headers.set("Content-Type", MIME[path.extname(file).toLowerCase()] || "application/octet-stream");
            headers.set("Content-Security-Policy", CSP);
            headers.set("X-Content-Type-Options", "nosniff");
            headers.set("Referrer-Policy", "no-referrer");
            headers.set("Cross-Origin-Opener-Policy", "same-origin");
            return new Response(res.body, { status: 200, headers });
        } catch (_) {
            return new Response("Not found", { status: 404 });
        }
    });
}

function configureSession() {
    const ses = session.defaultSession;

    /** Stammt die Anfrage aus unserer App? (Herkunft wird je nach Chromium-Pfad unterschiedlich gemeldet) */
    const isAppOrigin = (wc, ...candidates) => {
        const urls = candidates.filter(Boolean).map(String);
        try { if (wc && !wc.isDestroyed()) urls.push(wc.getURL()); } catch (_) { /* ok */ }
        return urls.some(u => u === ORIGIN || u.startsWith(ORIGIN + "/") || u.startsWith(ORIGIN + ":"));
    };

    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
        const fromApp = isAppOrigin(wc, details.requestingUrl, details.securityOrigin);
        if (permission === "media" && fromApp) {
            const types = details.mediaTypes || [];
            const audioOnly = types.length > 0 && types.every(t => t === "audio");
            if (!audioOnly) return callback(false);
            if (process.platform === "darwin") {
                systemPreferences.askForMediaAccess("microphone").then(ok => callback(!!ok)).catch(() => callback(false));
                return;
            }
            return callback(true);
        }
        // Clipboard-Schreiben (Kopieren in Textfeldern) erlauben, alles andere ablehnen
        if (permission === "clipboard-sanitized-write" && fromApp) return callback(true);
        callback(false);
    });

    ses.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
        // Bugfix: früher strenger Vergleich requestingOrigin === "app://daw". Chromium meldet die
        // Herkunft für die Geräteliste teils anders (z. B. mit "/" oder über securityOrigin) →
        // Prüfung schlug fehl → keine Soundkarten in der Liste.
        if (!isAppOrigin(wc, requestingOrigin, details && details.securityOrigin, details && details.requestingUrl)) return false;
        // Geräteabfrage (enumerateDevices) meldet mediaType "unknown" – muss erlaubt sein,
        // sonst liefert Chromium keine Gerätenamen/-IDs und keine Soundkarte ist wählbar.
        if (permission === "media") return !details || details.mediaType !== "video";
        return permission === "clipboard-sanitized-write";
    });

    // Gerätezugriffe (USB/HID/Serial/Bluetooth) grundsätzlich ablehnen
    ses.setDevicePermissionHandler(() => false);
    ses.on("select-hid-device", (e, _d, cb) => { e.preventDefault(); cb(""); });
    ses.on("select-serial-port", (e, _p, _wc, cb) => { e.preventDefault(); cb(""); });
    ses.on("select-usb-device", (e, _d, cb) => { e.preventDefault(); cb(); });

    // Die App lädt nichts aus dem Netz – sämtliche http(s)-Anfragen blockieren
    ses.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (_d, cb) => cb({ cancel: true }));
}

function hardenWebContents(contents) {
    contents.setWindowOpenHandler(({ url }) => {
        if (isAllowedExternal(url)) shell.openExternal(url);
        return { action: "deny" };
    });
    contents.on("will-navigate", (event, url) => {
        if (!url.startsWith(ORIGIN + "/")) {
            event.preventDefault();
            if (isAllowedExternal(url)) shell.openExternal(url);
        }
    });
    contents.on("will-redirect", (event, url) => {
        if (!url.startsWith(ORIGIN + "/")) event.preventDefault();
    });
    contents.on("will-attach-webview", event => event.preventDefault());
}

function createWindow() {
    const win = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 900,
        minHeight: 560,
        backgroundColor: "#111111",
        show: false,
        autoHideMenuBar: true,
        title: "Phantomcrew Web DAW",
        icon: path.join(__dirname, "..", "build", "icon.png"),
        webPreferences: {
            preload: path.join(__dirname, "preload.cjs"),
            contextIsolation: true,
            nodeIntegration: false,
            nodeIntegrationInWorker: false,
            nodeIntegrationInSubFrames: false,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
            experimentalFeatures: false,
            webviewTag: false,
            spellcheck: false,
            devTools: !app.isPackaged,
            backgroundThrottling: false // Aufnahme-Vorschau läuft auch im Hintergrund weiter
        }
    });

    win.once("ready-to-show", () => win.show());

    // "beforeunload" im Renderer meldet ungespeicherte Änderungen → nativen Dialog zeigen
    win.webContents.on("will-prevent-unload", event => {
        const choice = dialog.showMessageBoxSync(win, {
            type: "warning",
            buttons: ["Schließen ohne Speichern", "Abbrechen"],
            defaultId: 1,
            cancelId: 1,
            title: "Ungespeicherte Änderungen",
            message: "Es gibt ungespeicherte Änderungen oder eine laufende Aufnahme.",
            detail: "Wenn du jetzt schließt, gehen diese verloren."
        });
        if (choice === 0) event.preventDefault();
    });

    win.loadURL(`${ORIGIN}/index.html`);
    return win;
}

/** Hilfe › Audio-Geräte prüfen: zeigt, was Chromium an Eingängen meldet (für Fehlersuche). */
async function runAudioDiagnosis() {
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    if (!win) return;
    const mic = process.platform === "darwin" ? systemPreferences.getMediaAccessStatus("microphone") : "n/a";
    let report;
    try {
        report = await win.webContents.executeJavaScript(`(async () => {
            const out = [];
            let s = null;
            try { s = await navigator.mediaDevices.getUserMedia({ audio: true }); out.push("getUserMedia: OK (" + s.getAudioTracks()[0].label + ")"); }
            catch (e) { out.push("getUserMedia: FEHLER " + e.name + " – " + e.message); }
            const d = await navigator.mediaDevices.enumerateDevices();
            d.filter(x => x.kind === "audioinput").forEach(x => out.push("Eingang: " + (x.label || "(ohne Namen)") + (x.deviceId ? "" : " [ohne ID]")));
            if (s) s.getTracks().forEach(t => t.stop());
            try {
                const m = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: { ideal: 8 }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
                out.push("Max. Kanäle am aktuellen Standard-Eingang: " + (m.getAudioTracks()[0].getSettings().channelCount || "unbekannt"));
                m.getTracks().forEach(t => t.stop());
            } catch (e) { /* ignorieren */ }
            return out.join("\\n");
        })()`, true);
    } catch (e) {
        report = "Diagnose fehlgeschlagen: " + e.message;
    }
    dialog.showMessageBox(win, {
        type: "info",
        title: "Audio-Geräte",
        message: `Mikrofon-Freigabe (macOS): ${mic}`,
        detail: report
    });
}

function buildMenu() {
    const isMac = process.platform === "darwin";
    const template = [
        ...(isMac ? [{ role: "appMenu" }] : []),
        { label: "Datei", submenu: [isMac ? { role: "close", label: "Fenster schließen" } : { role: "quit", label: "Beenden" }] },
        {
            label: "Bearbeiten",
            submenu: [
                { role: "cut", label: "Ausschneiden" },
                { role: "copy", label: "Kopieren" },
                { role: "paste", label: "Einfügen" },
                { role: "selectAll", label: "Alles auswählen" }
            ]
        },
        {
            label: "Ansicht",
            submenu: [
                { role: "resetZoom", label: "Originalgröße" },
                { role: "zoomIn", label: "Vergrößern" },
                { role: "zoomOut", label: "Verkleinern" },
                { type: "separator" },
                { role: "togglefullscreen", label: "Vollbild" },
                ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }])
            ]
        },
        {
            label: "Hilfe",
            submenu: [{
                label: "Audio-Geräte prüfen …",
                click: () => runAudioDiagnosis()
            }, {
                label: "Projektseite auf GitHub",
                click: () => shell.openExternal("https://github.com/Phantomcrew-de/web-daw")
            }]
        }
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on("web-contents-created", (_e, contents) => hardenWebContents(contents));

app.on("second-instance", () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.whenReady().then(() => {
    registerProtocol();
    configureSession();
    buildMenu();
    createWindow();
    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});
