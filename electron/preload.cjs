/**
 * Preload (läuft isoliert im Renderer-Sandbox-Kontext).
 * Gibt dem Web-Code bewusst KEINE Node-/IPC-Funktionen – nur eine Plattform-Kennung,
 * damit die Web-Version z. B. den Download-Hinweis ausblenden kann.
 */
"use strict";
const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("pcDaw", Object.freeze({
    platform: "electron",
    os: process.platform
}));
