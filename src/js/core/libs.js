/**
 * Bibliotheken erst bei Bedarf laden (schnellerer Programmstart).
 * JSZip wird nur zum Speichern/Laden von Projekten und für Stems gebraucht,
 * lamejs nur für den MP3-Export. In der Offline-Einzeldatei sind beide bereits eingebettet.
 */
const pending = new Map();

function loadScript(src) {
    if (pending.has(src)) return pending.get(src);
    const p = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = src;
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => {
            pending.delete(src);
            const err = new Error(`Die Datei „${src}“ fehlt auf dem Server. Bitte die komplette Web-Version ` +
                `hochladen (Inhalt von dist/web bzw. Phantomcrew-WebDAW-web.zip aus dem GitHub-Release).`);
            err.userFacing = true;
            reject(err);
        };
        document.head.appendChild(s);
    });
    pending.set(src, p);
    return p;
}

export async function ensureJSZip() {
    if (!window.JSZip) await loadScript("vendor/jszip.min.js");
    return window.JSZip;
}

export async function ensureLame() {
    if (!(window.lamejs && window.lamejs.Mp3Encoder)) await loadScript("vendor/lame.min.js");
    return window.lamejs;
}

/** Im Leerlauf vorladen, damit der erste Speichern-Klick nicht wartet. */
export function preloadLibsWhenIdle() {
    const idle = window.requestIdleCallback || (fn => setTimeout(fn, 2500));
    idle(() => { ensureJSZip().catch(() => {}); }, { timeout: 5000 });
}
