#!/usr/bin/env node
/**
 * Android-Projekt (Capacitor) erzeugen/aktualisieren und härten.
 *
 * Electron unterstützt kein Android – deshalb wird dieselbe Web-Version (dist/web)
 * mit Capacitor als native Android-App verpackt.
 *
 *  1. npx cap add android   (nur beim ersten Mal)
 *  2. npx cap sync android
 *  3. AndroidManifest härten: Mikrofon-Berechtigung, kein Klartext-HTTP, kein Cloud-Backup
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const run = cmd => execSync(cmd, { stdio: "inherit", cwd: ROOT });

if (!fs.existsSync(path.join(ROOT, "dist", "web", "index.html"))) {
    console.error("dist/web fehlt – zuerst `npm run build` ausführen.");
    process.exit(1);
}

if (!fs.existsSync(path.join(ROOT, "android"))) run("npx cap add android");
run("npx cap sync android");

const manifestPath = path.join(ROOT, "android", "app", "src", "main", "AndroidManifest.xml");
let xml = fs.readFileSync(manifestPath, "utf8");

const permissions = [
    "android.permission.RECORD_AUDIO",
    "android.permission.MODIFY_AUDIO_SETTINGS"
];
for (const p of permissions) {
    if (!xml.includes(`android:name="${p}"`)) {
        xml = xml.replace(/<\/manifest>\s*$/, `    <uses-permission android:name="${p}" />\n</manifest>\n`);
    }
}

// <application …> härten
xml = xml.replace(/<application\b([^>]*)>/, (m, attrs) => {
    let a = attrs;
    const set = (name, value) => {
        const re = new RegExp(`\\s${name}="[^"]*"`);
        a = re.test(a) ? a.replace(re, ` ${name}="${value}"`) : `${a}\n        ${name}="${value}"`;
    };
    set("android:allowBackup", "false");          // keine Cloud-Sicherung von App-Daten (DSGVO)
    set("android:fullBackupContent", "false");
    set("android:usesCleartextTraffic", "false");  // nur HTTPS
    return `<application${a}>`;
});

fs.writeFileSync(manifestPath, xml);
console.log("AndroidManifest gehärtet:", path.relative(ROOT, manifestPath));
