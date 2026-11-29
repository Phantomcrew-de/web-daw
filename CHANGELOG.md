# Changelog

## 2.0.7

- Handbuch integriert: „?“ oben rechts in der DAW (oder F1) öffnet das Handbuch als Fenster über dem
  Editor – die Sitzung bleibt erhalten, Esc schließt. Deutsch/Englisch, Suche, Hell/Dunkel passend zur DAW.
- Eigene Handbuch-Seite `help.html` (CSP-konform: keine Inline-Skripte, Suche ohne innerHTML).
- Handbuch-Downloads als PDF, EPUB, DOCX, Markdown und XML (DocBook 5) in beiden Sprachen –
  auf der Download-Seite und im Handbuch selbst. Neu erzeugen mit `npm run handbook`.
- Handbuch ergänzt um die Mehrkanal-Aufnahme (3/4/8 Mono-Spuren).
- `frame-ancestors`/`X-Frame-Options` von „none/DENY“ auf „self/SAMEORIGIN“, damit die DAW ihr
  eigenes Handbuch einbetten darf; fremde Seiten können die DAW weiterhin nicht einbetten.

## 2.0.6

- Web-Version auf eigenem Server: MP3-Export und Projekt speichern scheiterten mit 404, wenn
  src/ statt der fertigen Web-Version hochgeladen wurde (vendor/ fehlte). Bibliotheken liegen jetzt
  im Repository; der Build erzeugt zusätzlich Phantomcrew-WebDAW-web.zip (auch im Release) und
  prüft die Vollständigkeit. Fehlermeldung nennt die fehlende Datei.
- Light-Mode: Transport-Buttons (vorher dunkelblau auf dunkelblau), Raster, Lineal, Spurtrenner
  und Fade-Rampen deutlich kontrastreicher.
- Download-Seite im dunklen Design, Hero-Waveform wie eine echte lange Aufnahme (Peak + RMS)
  statt Wiederholungsmuster; zusätzlicher Download „Für den eigenen Webserver“.

## 2.0.5

- Mehrspur-Aufnahme: Record-Modi „Mehrkanal → 3 / 4 / 8 Mono-Tracks“. Jeder Eingang des
  Audio-Interfaces landet auf einer eigenen Spur (Spur mit R + die Spuren darunter, fehlende werden
  angelegt). Aufzeichnung sampelgenau synchron im Audio-Thread (16 Bit PCM), Spuren automatisch verlinkt.
  Liefert das Gerät weniger Kanäle, fragt die DAW nach.
- Performance: Waveforms, Raster und Lineal werden beim Scrollen/Mitlauf nur noch verschoben statt
  in jedem Frame neu gezeichnet; Peakmeter im gemeinsamen Frame-Takt per transform.
  Gemessen (Retina, 6 Spuren, Mitlauf): Hauptthread-Last 473 → ~197 ms/s, JavaScript 114 → 17 ms/s.
- Desktop: „Hilfe › Audio-Geräte prüfen“ zeigt zusätzlich die Kanalanzahl des Eingangs.

## 2.0.4

- Soundkarten-Liste blieb nach „Erlauben“ leer (u. a. macOS-App): Die Geräte wurden erst
  abgefragt, nachdem der Mikrofon-Stream schon beendet war – Electron/macOS liefern Namen und
  IDs aber nur bei aktivem Stream. Jetzt wird während des Streams abgefragt.
- Electron: Herkunftsprüfung für Berechtigungen robuster (app://-Protokoll).
- Electron: Menü „Hilfe › Audio-Geräte prüfen …“ zur Fehlersuche.

## 2.0.3

- macOS-App: Soundkarte war nicht auswählbar – die Berechtigungsprüfung lehnte die Geräteabfrage
  ab (Chromium meldet dabei den Typ „unknown“), daher keine Gerätenamen/-IDs.
- Eingangsliste: klarer Eintrag „Eingänge laden …“ fragt gezielt nach dem Mikrofon; ist die
  Erlaubnis schon erteilt, stehen alle Geräte sofort beim Start in der Liste.
- macOS-Builds ohne Apple-Zertifikat werden ad-hoc signiert (stabile Mikrofon-Freigabe).
- Schnellerer Start: ein gebündeltes Script statt ~40 Module, JSZip/lamejs erst bei Bedarf.
- Aufnahme-Vorschau in voller Auflösung (Min/Max je 64 Samples aus einem AudioWorklet,
  Stereo-Darstellung wie die fertige Waveform), bleibt sichtbar bis die fertigen Peaks berechnet sind.
- Download-Seite: aktuelle Anleitung für den ersten Start unter macOS 15+.

## 2.0.2

- Release-Workflow: Build-Provenance nur bei öffentlichem Repository (GitHub unterstützt
  Attestierungen für private Repos von Privatkonten nicht) – blockiert das Release nicht mehr.

## 2.0.1

- Release-Workflow: Android-Build repariert (setup-android@v3 scheiterte an „sdkmanager tools“,
  stattdessen vorinstalliertes SDK des Runners).
- macOS: getrennte DMGs für Apple Silicon und Intel statt Universal-Build.
- GitHub Actions auf Node-24-Versionen (checkout/setup-node/setup-java v5).
- Veröffentlichungs-Skript zeigt bei Fehlern das Log jedes fehlgeschlagenen Jobs.

## 2.0.0

### Timeline, Clip-Editor, Waveform (lange Aufnahmen)
- Virtualisierte Timeline statt Millionen Pixel breiter DOM-Elemente – kein Ruckeln, keine
  verschwindenden Waveforms, auch bei mehrstündigen Projekten.
- Waveforms aus Peak-Mipmaps (zeitgeteilt berechnet); bei starkem Zoom echte Sample-Darstellung.
- Grid exakt aus der Zeit berechnet (vorher CSS-Gradient mit Rundungsdrift „hinten raus“),
  automatische Ausdünnung beim Herauszoomen.
- Zeitlineal mit Zeitangaben; Zeitanzeige ab 1 h als `h:mm:ss.mmm`.
- Zoombereich deutlich erweitert (1 h passt auf den Bildschirm, bis 4000 px/s zum Schneiden).
- Fade-Rampen als leichtgewichtige Overlays (vorher Canvas in voller Clipbreite).
- Aufnahme-Vorschau speichert Pegel lückenlos (vorher nach 5000 Werten abgeschnitten),
  echte Peaks statt Mittelwert×4, Dauer im Clip-Label live.
- Clip-Beschriftung bleibt bei langen Clips am linken Rand sichtbar.

### Fehlerbehebungen
- Shift-Klick auf Clips hob sich selbst auf; Gruppenauswahl ging nach dem Ziehen verloren.
- Tastenkürzel funktionierten nach einem Klick auf einen Toolbar-Button nicht mehr.
- Entf/Leertaste wirkten im Hintergrund, während ein Dialog offen war.
- Alt+M / Alt+Shift+M (Marker anspringen) warfen einen Fehler (Funktionen fehlten).
- Entf löschte einen noch ausgewählten Marker statt des angeklickten Clips.
- Wiedergabe startete mitten im Clip (und nach jedem Verschieben) mit einem neuen Fade-In.
- Mute/Solo während der Wiedergabe wirkten erst nach Neustart.
- Lautstärke gemuteter Spuren wurde als 0 gespeichert (Undo/Projekt); geladene Lautstärke ging beim nächsten Mute verloren.
- Nach Undo zeigte die „R“-Spur ins Leere; Entschärfen einer Spur ließ sie aufnahmebereit.
- Split teilte pro Spur nur den ersten Clip am Playhead.
- Destruktive Effekte (Reverse, Phase, Saturation, Distortion) wirkten auf den ganzen Quell-Buffer
  und auf alle Clips, die ihn teilen (z. B. nach Split), und waren nicht rückgängig zu machen.
- Export ≠ Wiedergabe: EQ-Frequenzen, Kompressor-Knie, Hall-Mischung, Fade-Reihenfolge und
  Panorama-Gesetz angeglichen (Mono-Clips waren im Export 3 dB lauter).
- Export mit abweichender Projekt-Samplerate (z. B. 96 kHz) las falsche Samples (Tonhöhe/Länge).
- MP3-Export brauchte bei 1 h Material > 10 min nur durch Timer-Drosselung; MP3 bei 96 kHz erzeugte Unsinn.
- EDL-Import nahm den Record-Out- statt Record-In-Timecode (1 Frame Versatz bei Resolve-EDLs).
- Fehlerhafte Mikrofonberechtigung ließ die App im Zustand „Aufnahme“ hängen.
- Audio-Nodes und Objekt-URLs wurden nie freigegeben (Speicherlecks).
- Scrollbar unten wurde durch fest verdrahtete Höhe (`100vh - 106px`) abgeschnitten.
- Doppelt geladenes JSZip, Codefragment hinter `</html>`, überzähliges `</div>`, doppelte Funktionen entfernt.

### Neu
- Aufteilung in ES-Module, Desktop-Apps (Electron), Android-App (Capacitor),
  Offline-Einzeldatei, Download-Landingpage mit Plattformerkennung.
- Warnung beim Schließen mit ungespeicherten Änderungen/laufender Aufnahme.
- Rohaufnahme wird zum Speichern angeboten, falls das Dekodieren fehlschlägt.
- Android: Speichern über Dokumente/Teilen-Menü.

### Sicherheit & Datenschutz
- Siehe docs/SECURITY-REVIEW.md (XSS über Spurnamen behoben, Projekt-URL nur Same-Origin,
  CSP, Validierung, kein CDN, Mikrofon erst bei Bedarf, gehärtete Electron-/Android-Konfiguration,
  SBOM, Prüfsummen, Provenance).
