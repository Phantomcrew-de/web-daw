/**
 * DOM-Zugriffe gebündelt. Elemente werden beim ersten Zugriff gecacht.
 */
const cache = new Map();

export function $(id) {
    let el = cache.get(id);
    if (!el || !el.isConnected) {
        el = document.getElementById(id);
        if (el) cache.set(id, el);
    }
    return el;
}

/** Element erzeugen, ohne innerHTML (XSS-sicher). */
export function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (v == null) continue;
        if (k === "className") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "dataset") Object.assign(node.dataset, v);
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
        else if (k in node) node[k] = v;
        else node.setAttribute(k, String(v));
    }
    for (const c of children) {
        if (c == null) continue;
        node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return node;
}

export function isTypingTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON" || tag === "SELECT" || target.isContentEditable;
}
