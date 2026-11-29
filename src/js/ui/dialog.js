/**
 * Generischer Dialog (EQ3, Normalisieren, Effekte) + Bausteine für Regler.
 */
import { $, el } from "../core/dom.js";

let okHandler = null;

export function showDialog(title, build, onOk) {
    $("dialogTitle").textContent = title;
    const content = $("dialogContent");
    content.replaceChildren();
    build(content);
    okHandler = onOk;
    $("dialogOverlay").style.display = "flex";
}

function close() {
    $("dialogOverlay").style.display = "none";
    okHandler = null;
}

export function initDialog() {
    $("dialogOk").addEventListener("click", () => {
        const fn = okHandler;
        close();
        if (fn) {
            try { fn(); } catch (err) { console.error("Dialog-Aktion fehlgeschlagen:", err); }
        }
    });
    $("dialogCancel").addEventListener("click", close);
    $("dialogOverlay").addEventListener("click", e => { if (e.target === $("dialogOverlay")) close(); });
    $("dialogOverlay").addEventListener("keydown", e => { if (e.key === "Escape") close(); });
}

/** Schieberegler mit Wertanzeige */
export function addSlider(container, labelText, min, max, step, value, suffix = "") {
    const valSpan = el("span", { text: ` ${value}${suffix}` });
    const slider = el("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(value) });
    slider.addEventListener("input", () => { valSpan.textContent = ` ${slider.value}${suffix}`; });
    container.appendChild(el("label", { className: "fx-row" }, [labelText, slider, valSpan]));
    return slider;
}

export function addCheckbox(container, labelText, checked) {
    const cb = el("input", { type: "checkbox", checked: !!checked });
    container.appendChild(el("label", { className: "fx-check" }, [cb, labelText]));
    return cb;
}

/** Auswahl „Nur dieser Clip / Ganze Spur“ */
export function addScopeControls(container, titleText = "Ziel") {
    const optClip = el("input", { type: "radio", name: "fxScope", checked: true });
    const optTrack = el("input", { type: "radio", name: "fxScope" });
    container.appendChild(el("div", { className: "fx-scope" }, [
        el("div", { className: "fx-scope-title", text: titleText + ":" }),
        el("label", {}, [optClip, " Nur diesen Clip"]),
        el("label", {}, [optTrack, " Ganze Spur"])
    ]));
    return { optClip, optTrack };
}
