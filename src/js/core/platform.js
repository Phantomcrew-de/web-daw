/**
 * Plattform-Erkennung und Dateiablage.
 *
 *  - Browser / Electron: Download über <a download> (Electron zeigt nativen Speichern-Dialog)
 *  - Android (Capacitor): Datei wird in Dokumente geschrieben und über das Teilen-Menü angeboten,
 *    weil WebViews Blob-Downloads nicht unterstützen.
 */

export function isElectron() {
    return !!(typeof window !== "undefined" && window.pcDaw && window.pcDaw.platform === "electron");
}

export function isCapacitor() {
    const cap = typeof window !== "undefined" ? window.Capacitor : null;
    return !!(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform());
}

export function isApp() {
    return isElectron() || isCapacitor();
}

export function isIOSLike() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isTouchDevice() {
    return ("ontouchstart" in window) || (navigator.maxTouchPoints > 0);
}

function capPlugin(name) {
    const cap = window.Capacitor;
    if (!cap) return null;
    if (cap.Plugins && cap.Plugins[name]) return cap.Plugins[name];
    if (typeof cap.registerPlugin === "function") return cap.registerPlugin(name);
    return null;
}

function blobChunkToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onloadend = () => {
            const s = String(reader.result || "");
            resolve(s.slice(s.indexOf(",") + 1));
        };
        reader.readAsDataURL(blob);
    });
}

async function saveBlobCapacitor(blob, filename) {
    const Filesystem = capPlugin("Filesystem");
    const Share = capPlugin("Share");
    if (!Filesystem) throw new Error("Filesystem-Plugin nicht verfügbar");

    const dir = "Phantomcrew WebDAW";
    const path = `${dir}/${filename}`;
    const directory = "DOCUMENTS";
    try {
        await Filesystem.mkdir({ path: dir, directory, recursive: true });
    } catch (_) { /* existiert bereits */ }

    // In Stücken schreiben – große WAVs würden sonst als ein Base64-String den Speicher sprengen
    const CHUNK = 3 * 1024 * 1024; // Vielfaches von 3 → keine Base64-Padding-Probleme
    let first = true;
    for (let pos = 0; pos < blob.size || first; pos += CHUNK) {
        const data = await blobChunkToBase64(blob.slice(pos, pos + CHUNK));
        if (first) {
            await Filesystem.writeFile({ path, data, directory, recursive: true });
            first = false;
        } else {
            await Filesystem.appendFile({ path, data, directory });
        }
        if (blob.size === 0) break;
    }

    if (Share) {
        try {
            const { uri } = await Filesystem.getUri({ path, directory });
            await Share.share({ title: filename, url: uri, dialogTitle: "Datei teilen / speichern" });
        } catch (_) { /* Nutzer hat Teilen abgebrochen – Datei liegt trotzdem in Dokumente */ }
    }
}

/**
 * Blob als Datei speichern. Objekt-URLs werden wieder freigegeben
 * (früher blieben große WAV-Blobs dauerhaft im Speicher).
 */
export async function saveBlob(blob, filename) {
    if (isCapacitor()) {
        await saveBlobCapacitor(blob, filename);
        return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Großzügige Verzögerung: Browser lesen große Blobs asynchron
    setTimeout(() => URL.revokeObjectURL(url), 120000);
}
