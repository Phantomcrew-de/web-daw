/**
 * Minimaler Event-Bus zur Entkopplung von Modulen (verhindert zyklische Imports).
 *
 * Verwendete Events:
 *  - "clip:contextmenu"  {x, y, clip}
 *  - "ui:hide-contextmenu"
 *  - "lane:drop"         {files, time, track}
 *  - "transport:stop"
 *  - "project:changed"
 */
const listeners = new Map();

export function on(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => listeners.get(name).delete(fn);
}

export function emit(name, payload) {
    const set = listeners.get(name);
    if (!set) return;
    for (const fn of [...set]) {
        try {
            fn(payload);
        } catch (err) {
            console.error(`[events] Fehler in Listener für "${name}":`, err);
        }
    }
}
