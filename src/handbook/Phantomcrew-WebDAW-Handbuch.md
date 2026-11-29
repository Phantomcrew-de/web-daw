# Phantomcrew Web DAW – Benutzerhandbuch

Version 2.0.7

## 1. Oberfläche im Überblick

Die Benutzeroberfläche der Phantomcrew-DAW besteht aus drei Hauptbereichen: Header (oben), Trackliste (links) und Timeline/Editorbereich (rechts). Zusätzlich befindet sich die Toolbar unterhalb des Headers.

### Ganz oben (Header)

- **Metronom-Button** – Klick: Metronom an/aus.
- **Play** ▶ – Wiedergabe starten.
- **Stop** ■ – Wiedergabe stoppen & Playhead auf 0 setzen.
- **Record** ● – Aufnahme starten/stoppen.
- **Timecode** – zeigt aktuelle Projektzeit in `MM:SS.mmm`.
- **Peak-Meter** – Stereo-Master-Pegel (L/R).
- **?** – öffnet dieses Handbuch.

### Darunter: Toolbar

- `+ Spur` – neue Audiospur hinzufügen.
- **Audio importieren** – Datei von der Festplatte laden.
- **✂️** – Split am Playhead (Clips zerschneiden).
- **Input** – Audio-Eingangsgerät wählen.
- **Record-Modus** – z. B. „Stereo → 1 Track“ oder „Stereo/Mono → 2 Mono-Tracks (L/R)“.
- **Import-Modus** – Stereo als eine Spur oder auf zwei Mono-Spuren aufteilen.
- **Pitch-Correction** – Schalter für BPM-basierte Time-Stretch-Variante.
- **Samplerate** – Projekt-Samplerate (44.1/48/96 kHz).
- **BPM / Grid / Snap** – Beatgrid-Einstellungen.
- **Link-Clips** – verlinkte Clips gemeinsam bearbeiten/splitten.
- **Export** – Export-Popup öffnen (Mix, Stems, MP3).
- **Projekt speichern / laden** – Projektdatei als `.pcdawproj` sichern/öffnen.
- **Undo / Redo** – letzte Schritte rückgängig/wiederherstellen.
- **Projektname** – Basis für Dateinamen beim Export.
- **Dark Mode** – UI auf dunkel umstellen.
- **⚙️ Einstellungen** – öffnet das Settings-Panel (erweiterte Optionen wie Record-/Import-Modus, Pitch-Correction, Samplerate, Grid & **Record Offset (ms)**).

### Links: Trackliste

Jede Spur hat:

- Name (editierbar)
- **M** (Mute), **S** (Solo), **R** (Record-Arm), **X** (Spur löschen)
- **Vol** (Lautstärke), **Pan** (Stereo-Position), Stereo-Track-Peakmeter

### Rechts: Editorbereich

- **Timeline** (Takt/Time-Bereich zum Klicken)
- **Playhead** (rote Linie)
- **Lanes** – jede Spur hat eine Lane mit Clips (blaue Rechtecke mit Wellenform).
- **LanesGrid** – das grafische Beatgrid im Hintergrund (Taktraster).

## 2. Transport & Navigation

### Abspielen / Stoppen

- **Play-Button** ▶ oder **Space** (wenn kein Textfeld fokussiert): startet Wiedergabe ab aktuellem Playhead.
- **Stop-Button** ■: stoppt Wiedergabe und setzt Playhead auf 0.

### Playhead setzen

- Klick in die **Timeline** → Playhead springt an die entsprechende Stelle.  
  Wenn **Snap** aktiv ist, wird zur nächsten Gridposition quantisiert.
- Doppelklick in Timeline → setzt Playhead und startet sofort Playback.

### Tastatur-Navigation (Pfeiltasten)

Mit den Pfeiltasten kannst du den Playhead sehr schnell bewegen – ideal für schnelles Editing ohne Maus.

- **← / →** – Playhead in kleinen Schritten bewegen (Feinschritt).
- **↑ / ↓** – zur vorherigen/nächsten Clip-Kante springen (Clip-Start/Ende).
- **Shift + ← / →** – großer Sprung (z. B. 1 Takt / Bar).
- **Shift + ↑** – zum Projektanfang.
- **Shift + ↓** – zum Projektende.

### Scrollen / Zoomen

- **Mausrad / Touchpad** im Editor:  
  Vertikal / horizontal scrollen (intelligent interpretiert).
- **Ctrl + Scroll** (oder **⌘ + Scroll** auf Mac):  
  Zoomt horizontal in/aus (zentriert je nach Implementierung um Playhead oder Mauszeiger).
- **Touch: Pinch** (zwei Finger) – Timeline zoomen (iPad/Tablet).

## 3. Spuren & Aufnahme

Bevor du in der Phantomcrew Web-DAW aufnimmst, sollte dein Audio-Interface im Betriebssystem korrekt eingerichtet sein. Nur dann kommen die Signale sauber in der DAW an.

### 3.0 Audio-Interface / Soundkarte einrichten

<div class="example">

**macOS & Linux**  
Unter macOS und den meisten Linux-Distributionen funktioniert die Einbindung der Soundkarte in der Regel bereits „out of the box“. Wähle in der DAW einfach das gewünschte Eingabegerät (Audio-Interface oder internes Mikro) aus. Falls trotzdem kein Signal ankommt, prüfe die System-Audio-Einstellungen und die Mikrofonfreigabe des Browsers.

</div>

#### Windows: Soundkarte korrekt konfigurieren

Unter Windows muss das Aufnahmegerät im Soundpanel explizit auf **2-Kanal (Stereo)** und eine passende **Samplerate** gestellt werden, damit die Phantomcrew-DAW sauber aufnehmen kann.

1.  **Systemsteuerung** öffnen (Windows-Suche → „Systemsteuerung“).
2.  **Sound** auswählen.
3.  Reiter **Aufnahme** öffnen.
4.  Dein **Audio-Interface** bzw. das gewünschte Mikrofon-Gerät auswählen.
5.  Auf **Eigenschaften** klicken.
6.  Reiter **Erweitert** wählen.
7.  Unter **Standardformat** z. B. einstellen:  
    `2-Kanal, 16 Bit, 44100 Hz` (CD-Qualität) oder  
    `2-Kanal, 16 Bit, 48000 Hz` (Video-/Broadcast-Standard).
8.  Mit **Übernehmen** und **OK** bestätigen.

Wichtig ist, dass das Gerät **nicht** auf „1-Kanal (Mono)“ steht, da die DAW intern mit einem Stereo-Input arbeitet (z. B. für 2-Mono-Aufnahmen L/R).

#### Typische Fehlerbilder & Samplerate-Probleme

- **Kein Pegel in der DAW**:  
  – Windows-Gerät ist auf 1-Kanal/Mono gestellt oder falsches Interface ausgewählt.  
  – Browser hat kein Mikrofon-Zugriffsrecht (Adresszeile → Mikrofon-Symbol prüfen).
- **Nur ein Kanal zu hören**:  
  – Gerät steht auf 1-Kanal, die DAW bekommt nur den linken oder rechten Kanal.
- **Aufnahme klingt zu hoch oder zu tief**:  
  – Samplerate des Windows-Geräts (z. B. 48 kHz) stimmt nicht mit der in der DAW gewählten Projekt-Samplerate überein (z. B. 44,1 kHz).

**Hinweis zum Error-Handling:**  
Wenn du merkst, dass deine Aufnahmen merkwürdig gepitcht klingen oder sich gar nicht erst starten lassen, prüfe zuerst:

1.  Im Windows-Soundpanel ist das Gerät als **„2-Kanal, 16 Bit, 44100 Hz“** (oder 48000 Hz) gesetzt.
2.  In der DAW ist die **Projekt-Samplerate** identisch zur Einstellung im Betriebssystem.
3.  Der Browser hat das richtige Eingabegerät freigegeben.

Erst wenn **Gerät + Projekt** auf die gleiche Samplerate eingestellt sind, kann die Phantomcrew-DAW stabil aufnehmen, ohne dass es zu Pitch-Problemen oder „stummen“ Recordings kommt.

### 3.1 Spur anlegen und vorbereiten

1.  **Neue Spur**: `+ Spur` klicken.
2.  Spur **umbenennen**: Namen anklicken (contenteditable) – z. B. „Vocals“, „Atmo“, „Beat“.
3.  **Lautstärke & Pan** einstellen über die Slider der Spur.

### 3.2 Input & Aufnahme-Modi

- **Input wählen** (Mikro / Interface) über die Input-Auswahl.
- **Record-Modus**:
  - *Stereo → 1 Track*: Stereosignal auf einer Spur (Stereo).
  - *Stereo/Mono → 2 Mono-Tracks (L/R)*: Links & Rechts auf zwei Mono-Spuren (z. B. zwei Sprecher).
  - *Nur Mono Links (L)* / *Nur Mono Rechts (R)*: nur ein Kanal.
  - *Mehrkanal → 3, 4 oder 8 Mono-Tracks*: für Audio-Interfaces mit mehreren Eingängen. Eingang 1 landet auf der scharf geschalteten Spur, die weiteren Eingänge auf den Spuren darunter (fehlende Spuren werden angelegt).

**Spur scharf schalten**  
Auf **R** der Spur klicken, die du aufnehmen willst (Button wird rot).

### 3.3 Aufnahme starten

1.  Playhead an gewünschte Stelle setzen (Timeline-Klick).
2.  Optional: **Metronom** einschalten ⏱ (wichtig fürs Beatgrid).
3.  **Record** ● klicken:
    - Browser fragt ggf. nach Mikrofonfreigabe.
    - Aufnahme beginnt, es wird live ein „Recording-Clip“ angelegt.
4.  Record erneut klicken → Aufnahme stoppt, Clip wird finalisiert (mit Wellenform).

Im Modus **2 Mono-Tracks (L/R)** werden zwei Clips erzeugt, links/rechts auf getrennten Spuren, mit Link-ID verknüpft.

## 4. Audio importieren

### 4.1 Workflow: Dateien importieren

1.  `Audio importieren` klicken.
2.  Datei (z. B. Loop, Beat, Musikbett) auswählen.
3.  **Import-Modus** auswählen:
    - *Original* – so wie die Datei ist (Stereo bleibt Stereo auf einer Spur).
    - *Stereo → 2 Mono-Spuren (L/R)* – Kanäle auf zwei Spuren aufsplitten.
4.  Der Clip landet auf der letzten Spur (und ggf. automatisch neue Spur für R-Kanal).

### 4.2 EDL Marker Import (neu)

Neben Audio-Dateien kannst du jetzt auch **Marker aus einer EDL** importieren (z. B. aus Schnitt-/Post-Workflows).

1.  `Import` öffnen.
2.  **EDL Marker Import** auswählen.
3.  EDL-Datei wählen.
4.  **FPS** einstellen (z. B. 24/25/30).
5.  Import bestätigen → Marker erscheinen auf der Timeline.

## 5. Clips bearbeiten (Basics)

Clips sind die farbigen Rechtecke auf den Lanes.

### 5.1 Auswahl & Verschieben

- **Clip anklicken** → wird ausgewählt (weißer Rahmen mit rotem Innerglow).
- **Shift + Klick** → Clips zur Mehrfachauswahl hinzufügen/entfernen.
- Clip **draggen** (ziehen) → verschieben in der Zeit (mit Snap rastet der Clip am Beatgrid ein).

### 5.2 Marker (neu)

Marker sind farbige Markierungen auf der Timeline (z. B. für Takes, Szenen, Cues oder Schnittpunkte). Sie lassen sich importieren (EDL) oder manuell anlegen.

- **Marker erstellen:** Taste **M** am Playhead.
- **Marker auswählen:** Klick auf Marker.
- **Mehrfachauswahl:** **Ctrl/⌘ + Klick** (Marker hinzufügen/entfernen) oder **Shift** für Bereichsauswahl.
- **Verschieben:** Marker ziehen (Drag) – auch mehrere gleichzeitig.
- **Kommentar bearbeiten:** Doppelklick auf Marker (Tooltip/Kommentar).
- **Löschen:** **Delete/Backspace** löscht selektierte Marker (wenn Marker selektiert sind).

### 5.3 Schneiden / Choppen

#### Variante A – Toolbar-Button

1.  Playhead dahin setzen, wo geschnitten werden soll.
2.  `✂️` klicken → Clip an dieser Stelle teilen (inkl. verlinkter Clips, wenn „Link-Clips“ aktiv).

#### Variante B – Shortcut B

**Taste B** (ohne Eingabefeld-Fokus) → `splitClipAtPlayhead()` wird auf allen Clips ausgelöst, die unter dem Playhead liegen.

### 5.4 Trimmen & Fades

Jeder Clip hat:

- Links/Rechts einen **Trim-Handle** → Ziehen, um Start/Ende im Zeitverlauf zu begrenzen.
- Oben zwei **Fade-Handles** (kleine Punkte):
  - Links: Fade-In
  - Rechts: Fade-Out

### 5.5 Duplizieren

- **Alt gedrückt halten + Clip ziehen** → Clip wird dupliziert.

## 6. Kontextmenü & Effekte

### 6.1 Kontextmenü öffnen

**Rechtsklick auf einen Clip** öffnet ein Kontextmenü.

### 6.2 Audioeffekte

Wichtige Einträge (Auszug):

- **Mute Clip** – Clip stummschalten.
- **Mark/Unmark** – Clip logisch markieren (z. B. für späteres Löschen).
- **Farbe** → Untermenü: Standard, Orange, Rot, Grün, Gelb, Lila, Rosa, Blau.
- **Reverse…** – Clip rückwärts abspielen.
- **Phase invertieren…** – Phasendrehung für Summenprobleme.
- **Saturation… / Distortion…** – Klangfärbung.
- **Echo… / Hall…** – Effekte; beim Export werden sie offline angewandt.
- **Compressor… / Expander…** – Dynamikbearbeitung (Kompressor/Gate).

Dialogs (FX) nutzen ein Overlay mit **OK/Cancel**.

## 7. Beatgrid & Sampling: Beat samplen und choppen

Jetzt zum konkreten Workflow mit dem Beatgrid.

### 7.1 Grid vorbereiten

1.  BPM deines Beats herausfinden (z. B. 90, 120…).
2.  Im Toolbar bei **BPM** den Wert eintragen – z. B. `90`.
3.  **Grid** auf passende Auflösung stellen:
    - für grobe Chops: `1/4` oder `1/8`
    - für feine Slices: `1/16`
4.  **Grid**-Checkbox aktivieren, **Snap** aktiv lassen.

Die DAW berechnet daraus die Grid-Schrittweite in Sekunden (`60/BPM`) und zeichnet ein Raster (dünne Linien für Unterteilungen, dicke Linien für Taktanfänge).

### 7.2 Beat importieren

1.  `Audio importieren` → Drumloop/Beat auswählen.
2.  Clip auf Spur an gewünschte Position schieben.
3.  Bei Bedarf Clip-Start so zurechtschieben/trimmen, dass der erste Schlag auf einem Bar-Start (dicke Grid-Linie) liegt.

### 7.3 Chops erstellen

1.  Playhead auf den **ersten Schnittpunkt** setzen (z. B. 1. Kick).
2.  **Taste B** drücken → Clip wird am Playhead gesplittet.
3.  Playhead weiter auf das nächste Grid-Raster verschieben (z. B. jede 1/4 oder 1/8 Note) → erneut **B** drücken.
4.  Wiederholen, bis du den Loop in einzelne Teile (Chops) zerteilst.

`splitClipAtPlayhead` sorgt dafür, dass verlinkte Clips (z. B. L/R-Kanäle bei 2-Spur-Mono) synchron geschnitten werden, wenn „Link-Clips“ aktiv ist.

### 7.4 Rearrangement & kreative Edits

Jetzt kannst du jeden Chop:

- **Verschieben** (Shuffles, neue Patterns).
- **Löschen** (Lücken lassen, Ghostbeats).
- **Reverse** auf einzelne Chops anwenden.
- **Fades** setzen, um Clicks zu vermeiden.
- Farben vergeben (z. B. Kicks rot, Snares gelb), um Orientierung zu haben.

So lässt sich sehr schnell ein komplett neues Pattern aus einem bestehenden Loop bauen – perfekt auch für **Radio-Jingles** oder kurze Beat-Schnipsel im Hörspiel.

## 8. Radio-Hörspiel: Beispiel-Workflow

Für ein kleines Hörspiel / Radio-Feature:

### 8.1 Spurlayout

- **Spur 1–2:** Sprecher 1 & Sprecher 2 (je nach Setup Mono oder 2-Mono-Aufnahme).
- **Spur 3:** Atmo (Stadt, Wald, Raumklang).
- **Spur 4:** Musikbett / Beats.
- **Spur 5:** Geräuschkulisse/FX (Tür, Schritte, etc.).

### 8.2 Aufnahme & Import

- Sprecher über Record-Modus „Stereo/Mono → 2 Mono-Tracks (L/R)“ einfangen, damit beide sauber getrennt sind.
- Atmo & FX als Audiodateien importieren.

### 8.3 Schnitt & Dramaturgie

- Dialoge mit **B** am Playhead schneiden, Versprecher löschen, Pausen anpassen.
- Atmo-Clips im Hintergrund länger laufen lassen, mit Volume/Auto-Fades abhängen.
- Musikbett als Loop mit Beatgrid zerschneiden und dramaturgisch einsetzen (z. B. Takte kürzen vor einem Cliffhanger).

**Effekte:**

- Leichte **Hall** auf Sprecher für bestimmte Räume (Bad, Kirche).
- **Echo** für Telefonstimme oder Off-Halluzination.
- **Compressor** für den Sprecherbus, damit alles schön „radiomäßig“ nach vorne kommt.

## 9. Export von Hörspiel / Beat

### 9.0 Export-Optionen

Im Export-Popup:

1.  **Export**-Button klicken → Export-Overlay.
2.  Variante wählen:
    - **Stereo-Mix als WAV** – Master für weitere Bearbeitung/Mastering.
    - **Stems als WAV (ZIP)** – jede Spur als einzelne Datei (gut für Kollaborationen).
    - **Stereo-Mix als MP3** – direkt sendefähig / Social Media.
3.  Bei MP3 die **Bitrate** auswählen (z. B. 192 oder 320 kbps).
4.  Fortschritt über Balken verfolgen; Datei wird mit Projektname + Datum benannt.

### 9.1 WICHTIG bei Pitch-Problemen (Samplerate)

<div class="example">

**Achtung:**  
Wenn dein exportiertes File hörbar **zu tief** oder **zu hoch** klingt (also deutlich herunter- oder hochgepitcht ist), wurde fast sicher die falsche **Samplerate** gewählt. Die Phantomcrew-DAW unterstützt aktuell nur die **Samplerates, die dein Audio-Interface selbst anbietet** – es findet **kein automatisches Resampling** statt.  
  
<u>Wichtig:</u>

- Projekt-Samplerate und Interface-Samplerate müssen **identisch** sein (z. B. beide 44.1 kHz oder beide 48 kHz).
- Die richtige Samplerate sollte bereits **vor der Aufnahme** eingestellt werden.
- Ein späteres „Geraderücken“ durch Resampling ist in der DAW aktuell nicht möglich.

Tipp: Teste deine komplette Pipeline einmal mit einem **kurzen Test-Sample** (z. B. eine kleine Sprachaufnahme). Nimm es mit der gewählten Samplerate auf, exportiere es und höre es in einem externen Player. Klingt es normal (nicht höher oder tiefer), ist die Samplerate korrekt eingestellt.

</div>

## 10. Tastatur-Shortcuts im Überblick

### Transport & Schnitt

- **Space** – Play/Pause (sofern kein Eingabefeld fokussiert).
- **B** – Clip(s) am Playhead splitten.
- **Delete** oder **Backspace** – ausgewählte Clips löschen (oder Marker, wenn Marker selektiert sind).

### Navigation (Pfeiltasten)

- **← / →** – Playhead Feinschritt (schnell Frame-/Tick-basiert navigieren).
- **↑ / ↓** – zur vorherigen/nächsten Clip-Kante springen.
- **Shift + ← / →** – großer Sprung (z. B. 1 Takt / Bar).
- **Shift + ↑** – Projektanfang.
- **Shift + ↓** – Projektende.

### Marker

- **M** – Marker am Playhead anlegen.
- **Alt + M** – zum nächsten Marker springen.
- **Alt + Shift + M** – zum vorherigen Marker springen.
- **Delete / Backspace** – löscht selektierte Marker (wenn Marker selektiert sind).

### Undo / Redo

- **Strg/⌘ + Z** – Undo.
- **Strg/⌘ + Y** oder **Strg/⌘ + Shift + Z** – Redo.

### Copy / Paste Clips

- **Strg/⌘ + C** – ausgewählten Clip kopieren (inkl. FX, Farbe, Fades etc.).
- **Strg/⌘ + V** – kopierten Clip auf gewählter Spur an Playhead-Position einfügen (mit Snap, falls aktiv).

### Duplizieren

- **Alt + Drag** – Clip duplizieren.

### Zoom

- **Ctrl + Scroll** (oder **⌘ + Scroll**) – Timeline zoomen.

<div class="example">

**Hinweis**  
Fades sind bei kurzen Snippets wichtig, um hörbare „Klicks“ am Clipstart zu vermeiden.

</div>

<div class="example">

**Profi-Tipp**  
Alt+Drag ist meist schneller als Copy+Paste, wenn man Rhythmen neu arrangiert.

</div>

Damit ist das Grundwissen vollständig – inklusive Recording, Beatgrid, Effekten, Hörspiel, Export, Samplerate-Fallstricken und Shortcuts.
