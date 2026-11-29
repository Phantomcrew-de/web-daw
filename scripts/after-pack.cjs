/**
 * electron-builder afterPack-Hook: Electron-Fuses setzen (Härtung der Binärdatei).
 * https://www.electronjs.org/docs/latest/tutorial/fuses
 *
 *  - RunAsNode aus           → App kann nicht als generischer Node-Interpreter missbraucht werden
 *  - NODE_OPTIONS/--inspect  → keine Code-Injektion über Umgebungsvariablen/Debug-Flags
 *  - OnlyLoadAppFromAsar     → nur der gepackte App-Code wird geladen
 *  - CookieEncryption        → Cookies/Storage verschlüsselt (OS-Keychain)
 *  - GrantFileProtocolExtraPrivileges aus → file:// ohne Sonderrechte (wir nutzen app://)
 */
"use strict";
const path = require("node:path");

exports.default = async function afterPack(context) {
    const { flipFuses, FuseVersion, FuseV1Options } = require("@electron/fuses");
    const { electronPlatformName, appOutDir, packager } = context;
    const name = packager.appInfo.productFilename;
    let exe;
    if (electronPlatformName === "darwin" || electronPlatformName === "mas") {
        exe = path.join(appOutDir, `${name}.app`, "Contents", "MacOS", name);
    } else if (electronPlatformName === "win32") {
        exe = path.join(appOutDir, `${name}.exe`);
    } else {
        exe = path.join(appOutDir, packager.executableName);
    }
    await flipFuses(exe, {
        version: FuseVersion.V1,
        resetAdHocDarwinSignature: electronPlatformName === "darwin",
        [FuseV1Options.RunAsNode]: false,
        [FuseV1Options.EnableCookieEncryption]: true,
        [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
        [FuseV1Options.EnableNodeCliInspectArguments]: false,
        [FuseV1Options.OnlyLoadAppFromAsar]: true,
        [FuseV1Options.GrantFileProtocolExtraPrivileges]: false
    });
};
