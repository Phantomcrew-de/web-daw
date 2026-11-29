/**
 * Undo/Redo-Historie.
 *
 * Generisch gehalten: Was ein "Zustand" ist, definiert io/projectState.js über
 * setUndoAdapter({ capture, apply }). Dadurch gibt es keine Import-Zyklen.
 */
import { markDirty } from "./state.js";

const UNDO_LIMIT = 50;
const undoStack = [];
const redoStack = [];
let adapter = null;
let restoring = false;

export function setUndoAdapter(a) {
    adapter = a;
}

export function isRestoringState() {
    return restoring;
}

/**
 * Schnappschuss vor einer Änderung ablegen.
 * Gibt ein Token zurück, mit dem ein „leerer“ Schritt wieder verworfen werden kann
 * (z. B. Klick auf Clip ohne Verschieben – früher landete jeder Klick in der Historie).
 */
export function pushUndoState() {
    if (restoring || !adapter) return null;
    const snapshot = adapter.capture();
    undoStack.push(snapshot);
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    redoStack.length = 0;
    markDirty();
    return snapshot;
}

/** Verwirft den letzten Schritt, wenn er noch oben auf dem Stapel liegt. */
export function cancelUndoState(token) {
    if (token && undoStack[undoStack.length - 1] === token) {
        undoStack.pop();
    }
}

export function undo() {
    if (!adapter || undoStack.length === 0) return;
    const current = adapter.capture();
    const previous = undoStack.pop();
    redoStack.push(current);
    applySnapshot(previous);
}

export function redo() {
    if (!adapter || redoStack.length === 0) return;
    const current = adapter.capture();
    const next = redoStack.pop();
    undoStack.push(current);
    applySnapshot(next);
}

export function clearHistory() {
    undoStack.length = 0;
    redoStack.length = 0;
}

function applySnapshot(snap) {
    restoring = true;
    try {
        adapter.apply(snap);
        markDirty();
    } finally {
        restoring = false;
    }
}
