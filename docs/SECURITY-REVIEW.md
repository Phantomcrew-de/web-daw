# Sicherheits- und Datenschutz-Review – Phantomcrew Web DAW 2.0

Stand: 29.11.2026 · Prüfgegenstand: Web-Version (`src/`), Electron-App (`electron/`), Android-App (Capacitor), Build-/Release-Pipeline (`.github/`).

Dieses Dokument ist eine technische Bewertung durch die Entwicklung, keine Rechtsberatung und kein Ersatz für einen externen Penetrationstest. Die Abschnitte zur DSGVO sollten vor Veröffentlichung von einer fachkundigen Person (Datenschutzbeauftragte/r bzw. Anwalt) gegengelesen werden.

## 1. Systembeschreibung und Bedrohungsmodell

Die DAW ist eine rein clientseitige Anwendung. Es gibt **kein Backend, keine Konten, keine Datenbank und keine Übertragung von Nutzerdaten**. Verarbeitet werden Audiodaten (Mikrofon, importierte Dateien), Projektdateien (`.pcdawproj` = ZIP mit `project.json` + WAV), EDL-Markerdateien.

| Angriffsfläche | Wer kontrolliert die Eingabe? | Hauptrisiko |
|---|---|---|
| Projektdatei / EDL / Audiodatei | beliebige Dritte (z. B. per Mail verschickt) | XSS über Spur-/Markernamen, CSS-Injection über Farben, DoS (Zip-Bomb, riesige JSON), Pfad-Tricks |
| URL-Parameter `?project=` | beliebige Dritte (präparierter Link) | Laden fremder Inhalte, Datenabfluss, Phishing |
| Drittbibliotheken (JSZip, lamejs) | Supply Chain | Manipulierte CDN-/npm-Pakete |
| Electron-Hülle | Inhalte im Renderer | Ausbruch aus dem Renderer → Codeausführung auf dem Rechner |
| Mikrofon | Nutzer | Unbemerktes Mithören |
| Release-Artefakte | CI/CD | Manipulierte Installer |

## 2. Gefundene Schwachstellen in Version 1.x und Behebung

| # | Befund (alt) | Schwere | Behebung (neu) |
|---|---|---|---|
| S1 | Spurname aus Projektdatei per `innerHTML` eingesetzt (`<h3>${name}</h3>`) → **Stored XSS** beim Öffnen eines präparierten Projekts | hoch | Gesamter UI-Aufbau ohne `innerHTML`, nur `textContent`/DOM-API; Namen zusätzlich bereinigt und auf 64 Zeichen begrenzt; `contenteditable="plaintext-only"` |
| S2 | `?project=` lud Projekte von **beliebigen fremden URLs** | hoch | Nur gleiche Herkunft (Same-Origin) und nur `.pcdawproj`/`.json`, `redirect: "error"`, Größenlimits |
| S3 | JSZip und lamejs von **cdnjs (Cloudflare) ohne Subresource Integrity** | mittel (Supply Chain) + DSGVO | Bibliotheken über npm mit Lockfile, lokal ausgeliefert, in SBOM erfasst |
| S4 | Keine Content-Security-Policy | mittel | Strikte CSP ohne `unsafe-inline`/`unsafe-eval` (Web, Electron-Header, Einzeldatei mit SHA-256-Hashes) |
| S5 | Projektdatei ohne Validierung (Typen, Wertebereiche, Mengen) | mittel | `io/validate.js`: Schema-Normalisierung, Limits (Spuren, Clips, Marker, Mediengröße, entpackte ZIP-Größe 8 GB, `project.json` 50 MB), Dateinamen-Allowlist |
| S6 | Marker-Farben ungeprüft in `style.backgroundColor` | niedrig | Farb-Allowlist (`sanitizeCssColor`) |
| S7 | EDL-Kommentar mit `|` zerstörte Exportformat; keine Größenbegrenzung | niedrig | Feldtrennzeichen ersetzt, Import auf 5 MB/20 000 Marker begrenzt |
| S8 | Mikrofonberechtigung wurde **beim Seitenaufruf** angefordert | DSGVO Art. 25 | Erst bei Aufnahme bzw. beim Öffnen der Geräteliste |
| S9 | Objekt-URLs großer Exporte nie freigegeben | niedrig (Verfügbarkeit) | Zentrales `saveBlob()` mit `revokeObjectURL` |
| S10 | Fehler wurden teils ungefangen geworfen (z. B. verweigertes Mikrofon → Zustand „nimmt auf“ hing) | mittel (A10:2025) | Fehlerbehandlung an allen asynchronen Grenzen, nutzerverständliche Meldungen ohne interne Details, Rohaufnahme wird bei Dekodierfehler zum Speichern angeboten |

## 3. OWASP Top 10:2025

| Kategorie | Relevanz | Maßnahmen |
|---|---|---|
| A01 Broken Access Control | gering (kein Server, keine Rollen) | `?project=` nur Same-Origin; Electron: Protokoll-Handler mit Path-Traversal-Schutz, nur `GET` |
| A02 Security Misconfiguration | hoch | CSP, `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Permissions-Policy` (nur Mikrofon), `frame-ancestors 'self'`/`X-Frame-Options: SAMEORIGIN` (nur das eigene Handbuch darf eingebettet werden), COOP. Electron: `sandbox`, `contextIsolation`, kein `nodeIntegration`, DevTools nur im Dev-Build, Fuses. Android: kein Cleartext, kein Backup, WebView-Debugging aus |
| A03 Software Supply Chain Failures | hoch | Nur 2 Laufzeit-Abhängigkeiten, Lockfile + `npm ci`, `npm audit` in CI, Dependabot, CodeQL, CycloneDX-SBOM, SHA-256-Prüfsummen, signierte Build-Provenance (SLSA via `attest-build-provenance`), eigener Bundler statt weiterer Build-Abhängigkeiten |
| A04 Cryptographic Failures | gering | Keine Geheimnisse/Passwörter in der App; Auslieferung nur über HTTPS (Pages, GitHub Releases); Cookie-Verschlüsselung per Electron-Fuse |
| A05 Injection | hoch | Kein `innerHTML`/`eval`/`new Function` im eigenen Code, CSP ohne `unsafe-*`, Eingabevalidierung (S1, S5, S6) |
| A06 Insecure Design | mittel | Bedrohungsmodell (Abschnitt 1), Privacy by Default, minimale Electron-Bridge (nur Plattformkennung, kein IPC) |
| A07 Authentication Failures | nicht anwendbar | keine Konten |
| A08 Software or Data Integrity Failures | mittel | Projektdateien werden validiert statt vertraut; Release-Artefakte mit Prüfsummen + Provenance; Electron `OnlyLoadAppFromAsar`; Code-Signing vorbereitet (Secrets) |
| A09 Security Logging & Alerting Failures | gering | Clientseitige App ohne Betreiber-Backend: Fehler werden lokal in der Konsole protokolliert, nicht übertragen (bewusste Datenschutzentscheidung). Sicherheitsmeldungen über `SECURITY.md` |
| A10 Mishandling of Exceptional Conditions | mittel | S10; Validierungsfehler werden kontrolliert abgelehnt; Speichergrenzen (WAV > 4 GB) mit klarer Meldung; Warnung vor Datenverlust beim Schließen |

## 4. OWASP ASVS 5.0 – relevante Kapitel (Level 1/2, Auszug)

| ASVS-Bereich | Umsetzung |
|---|---|
| V1 Encoding & Sanitization | Ausgabe nur über `textContent`; Dateinamen per `safeFileName`; EDL-Felder entschärft |
| V2 Validation & Business Logic | Positiv-Validierung aller Projektfelder mit Typ, Bereich, Länge, Anzahl |
| V3 Web Frontend Security | CSP (Script/Style nur `'self'`), kein Inline-Script, `base-uri 'none'`, `form-action 'none'`, `noopener`/`noreferrer` für externe Links, Anti-Framing |
| V5 File Handling | Größenlimits für EDL, JSON, entpackte ZIP-Inhalte; nur erwartete Einträge (`media/*.wav`) werden gelesen; Audio wird ausschließlich über `decodeAudioData` interpretiert |
| V10/V11 (Daten­schutz/Krypto) | keine Speicherung im Browser (kein localStorage/Cookie), keine Übertragung |
| V13 Configuration | Sicherheits-Header-Vorgabe in `scripts/serve.mjs` und `docs/HOSTING.md` |
| V15 Secure Coding & Architecture | Abhängigkeitsinventar (SBOM), azyklischer Modulgraph (wird im Build geprüft), Tests |

## 5. NIST SSDF (SP 800-218) – Zuordnung

| Praxis | Umsetzung im Projekt |
|---|---|
| PO.1/PO.3 Anforderungen, Toolchain | Sicherheitsanforderungen in diesem Dokument; reproduzierbare Toolchain über `package.json`/Lockfile/GitHub Actions |
| PO.5 Sichere Umgebungen | CI mit minimalen `permissions`, `persist-credentials: false`, Secrets nur im Release-Job |
| PS.1 Code schützen | Branch-Schutz für `main` empfohlen (Review-Pflicht), signierte Tags empfohlen |
| PS.2 Integrität von Releases | SHA-256-Summen, Sigstore-Provenance, optional Code-Signing (Apple/Windows/Android-Keystore) |
| PS.3 Archivierung | GitHub Releases inkl. SBOM je Version |
| PW.4 Wiederverwendung geprüfter Komponenten | wenige, verbreitete Bibliotheken; Dependabot |
| PW.5/PW.6 Sichere Programmierung, Build-Konfiguration | ESLint, CodeQL `security-extended`, Electron-Fuses |
| PW.7/PW.8 Review und Tests | Unit-Tests (Validierung, Grid, Peaks, DSP, WAV, EDL), E2E-Test (100-Minuten-Aufnahme), CI-Pflicht |
| RV.1–RV.3 Schwachstellen-Management | `SECURITY.md` (Meldeweg), `npm audit` in CI, Dependabot-Alerts, Ursachenanalyse wie in Abschnitt 2 |

## 6. DSGVO

### Art. 25 – Datenschutz durch Technikgestaltung und datenschutzfreundliche Voreinstellungen

* **Datenminimierung:** Die Software erhebt selbst keine personenbezogenen Daten. Audio (ggf. Stimme = personenbezogen) wird nur im Arbeitsspeicher des Geräts verarbeitet und nur auf ausdrücklichen Befehl als Datei gespeichert.
* **Privacy by Default:** Mikrofonzugriff erst bei Bedarf (S8); Hinweis-Banner merkt sich nichts (kein Cookie/Storage → keine Einwilligung nach § 25 TDDDG nötig); keine Telemetrie, keine Absturzberichte, kein Auto-Update-Check.
* **Keine Drittübermittlung:** CDN entfernt (S3), keine externen Schriften. Die Download-Seite baut keine Verbindung zu GitHub auf, solange niemand klickt.
* **Technische Durchsetzung:** Electron blockiert sämtliche `http(s)`-Anfragen im Hauptprozess; CSP `connect-src 'self'` im Web.
* **Android:** `allowBackup=false`, kein Klartext-HTTP.

### Art. 32 – Sicherheit der Verarbeitung

* **Vertraulichkeit:** keine Übertragung; Electron-Sandbox; strikte CSP.
* **Integrität:** Validierung aller Importe; signierbare, prüfsummengesicherte Releases mit Provenance.
* **Verfügbarkeit/Belastbarkeit:** Virtualisierte Timeline (stabil bei mehrstündigen Aufnahmen), MediaRecorder schreibt sekündlich (`timeslice`), Rohaufnahme-Rettung bei Dekodierfehlern, Warnung bei ungespeicherten Änderungen.
* **Regelmäßige Überprüfung:** CI (Tests, Audit, CodeQL wöchentlich), Dependabot.

### Pflichten des Betreibers der Website (nicht durch Code lösbar)

1. Datenschutzerklärung (`src/privacy.html`) und Impressum (`src/imprint.html`) mit echten Angaben füllen – Platzhalter sind gelb markiert.
2. Hosting-Anbieter festlegen; bei GitHub Pages (USA) Rechtsgrundlage der Übermittlung benennen. Alternativ EU-Hosting.
3. Server-Logs: Speicherdauer begrenzen.
4. Verzeichnis von Verarbeitungstätigkeiten: Eintrag „Bereitstellung Website/Downloads“.
5. Eine Datenschutz-Folgenabschätzung (Art. 35) ist nach dieser Bewertung **nicht erforderlich**, da keine Verarbeitung durch den Anbieter stattfindet.

## 7. SBOM

* Format: **CycloneDX JSON** (`npm run sbom` → `dist/sbom.cdx.json`).
* Wird bei jedem Release als `Phantomcrew-WebDAW-sbom.cdx.json` veröffentlicht und ist durch `SHA256SUMS.txt` und Provenance abgedeckt.
* Laufzeitkomponenten der Web-App: `jszip 3.10.1` (MIT/GPLv3, inkl. pako), `lamejs 1.2.1` (LGPL-3.0). **Hinweis zur Lizenz:** lamejs steht unter LGPL; bei Weitergabe Lizenztext beilegen und Austauschbarkeit der Bibliothek ermöglichen (ist gegeben: separate Datei `vendor/lame.min.js`).
* Desktop zusätzlich: Electron (Chromium, Node.js), Android: Capacitor + Android System WebView.

## 8. Restrisiken und Empfehlungen

| Thema | Empfehlung |
|---|---|
| Unsignierte Builds | Apple Developer ID (Notarisierung) und Windows-Code-Signing-Zertifikat beschaffen; Secrets sind im Workflow vorgesehen |
| Android-Signatur | Release-Keystore erzeugen, als Secret hinterlegen; sonst entsteht eine Debug-signierte APK |
| GitHub Actions | Actions auf Commit-SHA pinnen (Dependabot pflegt das), Branch-Protection + Pflicht-Review für `main` |
| Ältere Android-WebViews | Capacitor injiziert seine Bridge dort ggf. als Inline-Script, das die strikte CSP blockiert → App funktioniert, Speichern fällt auf Browser-Download zurück. Bei Bedarf CSP nur im Android-Build lockern |
| Sehr lange Projekte | Web Audio hält Audio als Float32 im Speicher (≈ 1,4 GB pro Stunde Stereo @ 48 kHz). WAV-Export ist auf 4 GB begrenzt (Formatgrenze) |
| Externer Test | Vor großem Rollout: Pentest der Electron-App und Code-Review durch Dritte |
