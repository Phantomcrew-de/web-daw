# Phantomcrew Web DAW

Mehrspur-Audio-Editor für Browser, Windows, macOS, Linux (AppImage) und Android.
Alle Audiodaten bleiben auf dem Gerät – kein Konto, keine Cloud, kein Tracking.

| Plattform | Technik | Ergebnis |
|---|---|---|
| Browser | statische Dateien (`dist/web`) | GitHub Pages oder eigener Webserver |
| Offline-Einzeldatei | `dist/webdaw-standalone.html` | per Doppelklick startbar (wie die alte Single-HTML) |
| Windows / macOS / Linux | Electron + electron-builder | `.exe` (Installer + Portable), `.dmg` (Apple Silicon + Intel), `.AppImage` |
| Android | Capacitor (Electron unterstützt kein Android) | `.apk` |

## Automatisch veröffentlichen (macOS)

`publish-to-github.command` im Finder doppelklicken (beim ersten Mal: Rechtsklick → Öffnen).
Das Skript installiert bei Bedarf Node.js und die GitHub CLI, meldet dich bei GitHub an,
erzeugt das Lockfile, testet, lädt alles nach `main` hoch, aktiviert GitHub Pages und
startet per Versions-Tag die Builds für Windows, macOS, Linux und Android.


## Handbuch

`src/help.html` ist das Handbuch (DE/EN). In der DAW öffnet es der „?“-Button oben rechts.
Die Download-Fassungen in `src/handbook/` (PDF, EPUB, DOCX, MD, XML) werden nach Änderungen am
Handbuch neu erzeugt mit:

```bash
brew install pandoc                 # einmalig (macOS)
npx playwright install chromium     # einmalig
npm run handbook
```

## Erste Einrichtung (einmalig, manuell)

```bash
npm install                # erzeugt package-lock.json
git add package-lock.json  # Lockfile MUSS committet werden (CI nutzt "npm ci")
npm test
npm run dev                # Build + lokaler Server auf http://127.0.0.1:8080
```

Die Bibliotheken JSZip und lamejs kommen aus `node_modules` und werden beim Build nach
`src/vendor/` kopiert – es wird nichts mehr von einem CDN geladen.

## Befehle

| Befehl | Zweck |
|---|---|
| `npm run build` | `dist/web/` + `dist/webdaw-standalone.html` erzeugen |
| `npm run dev` | Build und lokaler Server |
| `npm test` | Unit-Tests (Node, ohne Browser) |
| `npm run test:e2e` | Headless-Test mit 100-Minuten-Aufnahme (Playwright) |
| `npm run check:modules` | Modulgraph auf Zyklen prüfen |
| `npm run lint` | ESLint inkl. Verbot von `innerHTML`/`eval` |
| `npm run sbom` | CycloneDX-SBOM nach `dist/sbom.cdx.json` |
| `npm run electron:dev` | Desktop-App lokal starten |
| `npm run dist:win` / `dist:mac` / `dist:linux` | Installer lokal bauen (`release/`) |
| `npm run android:prepare` | Android-Projekt erzeugen/aktualisieren und härten |

## Veröffentlichen

1. Version in `package.json` erhöhen, committen.
2. Tag pushen: `git tag v2.0.0 && git push origin v2.0.0`
3. Workflow **Release** baut Windows, macOS, Linux und Android parallel, erzeugt SBOM,
   `SHA256SUMS.txt`, signierte Build-Provenance und legt das GitHub-Release an.
4. Workflow **Pages** veröffentlicht bei jedem Push auf `main` die Web-Version inklusive
   Download-Seite (`download.html`). In den Repo-Einstellungen unter *Pages* als Quelle
   „GitHub Actions“ wählen.

Die Download-Seite verlinkt auf feste Dateinamen unter
`https://github.com/Phantomcrew-de/web-daw/releases/latest/download/…` – dadurch muss sie bei
neuen Versionen nicht angepasst werden.

### Optionale Secrets (Code-Signing)

Ohne Secrets entstehen funktionsfähige, aber unsignierte Builds (Windows SmartScreen bzw.
macOS Gatekeeper fragen beim ersten Start nach; die Download-Seite erklärt das).

| Secret | Wofür |
|---|---|
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` | Developer-ID-Zertifikat (.p12, base64) |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarisierung |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | Windows-Code-Signing |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Release-Signatur der APK (sonst Debug-Signatur) |

## Projektstruktur

```
src/
  index.html            Editor (Oberfläche unverändert)
  download.html         Download-Landingpage
  privacy.html, imprint.html   Rechtstexte (Platzhalter ausfüllen!)
  css/daw.css, css/landing.css
  js/
    main.js             Einstieg
    core/               state, events, scheduler (rAF-Takt), undo, platform, utils, dom
    audio/              context, playback, recorder, metronome, meters
    timeline/           view (Koordinaten), grid, peaks, waveform, renderer, navigation, layout
    clips/              clips (Modell), selection, interaction (Ziehen/Trimmen/Fades)
    tracks/             tracks
    markers/            markers, edl
    fx/                 dsp (reine Funktionen), destructive, dialogs
    io/                 import, export, wav, project, validate
    ui/                 controls, contextmenu, dialog, overlays, keyboard
electron/               main.cjs (gehärtet), preload.cjs
scripts/                build-web.mjs (inkl. Einzeldatei-Bundler), serve.mjs, android-prepare.mjs, after-pack.cjs
tests/unit, tests/e2e
docs/                   SECURITY-REVIEW.md (OWASP/ASVS/SSDF/DSGVO/SBOM), HOSTING.md
```

Erweitern: neue Funktion als eigenes Modul anlegen, über `import { … }` einbinden.
Module dürfen sich nicht gegenseitig zyklisch importieren – für Rückwege gibt es
`core/events.js` (Event-Bus). `npm run check:modules` prüft das.

## Mehrspur-Aufnahme

Einstellungen › Record-Modus › „Mehrkanal → 3/4/8 Mono-Tracks“. Die mit **R** markierte Spur
erhält Eingang 1, die Spuren darunter Eingang 2, 3, … (fehlende Spuren werden angelegt).
Ob ein Interface mehr als 2 Kanäle an Browser/App weitergibt, hängt von Treiber und Chromium ab –
die Desktop-App zeigt das unter „Hilfe › Audio-Geräte prüfen“. Mehrspur-Aufnahmen werden als
16-Bit-PCM im Arbeitsspeicher gehalten (≈ 350 MB pro Kanal und Stunde bei 48 kHz).

## Wie die Timeline jetzt funktioniert

Die alte Version legte die Timeline als DOM-Element mit `Dauer × 100 × Zoom` Pixeln Breite an
(4 h ≙ 1,44 Mio. px). Daraus entstanden die Probleme bei Aufnahmen über einer Stunde:
Rundungsdrift im CSS-Grid, hunderte Canvas-Kacheln pro Clip, Fade-Overlay-Canvas jenseits
des Browser-Limits und eine Aufnahme-Vorschau, die nach ~80 s ihren Anfang verwarf.

Neu:
* **Virtuelles Scrollen** – gezeichnet wird nur der sichtbare Ausschnitt (`timeline/renderer.js`).
* **Peak-Mipmaps** (`timeline/peaks.js`) – einmalig im Hintergrund berechnet, Zeichenaufwand
  unabhängig von der Aufnahmelänge, ≈ 7 MB pro Kanal und Stunde.
* **Exaktes Grid** – jede Linie wird aus `k × Schrittweite` berechnet, kein Aufsummieren.
* Gemessen mit 100-Minuten-Datei: 60 fps beim Abspielen mit Mitlauf bei 1:35 h,
  Waveform an Anfang, Ende und bei maximalem Zoom vorhanden, Taktlinien bei 1:40 h exakt.

Siehe [CHANGELOG.md](CHANGELOG.md) für alle Korrekturen und
[docs/SECURITY-REVIEW.md](docs/SECURITY-REVIEW.md) für die Sicherheits-/DSGVO-Prüfung.
