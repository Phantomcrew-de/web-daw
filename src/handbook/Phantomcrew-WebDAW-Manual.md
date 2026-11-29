# Phantomcrew Web DAW – User Manual

Version 2.0.7

## 1. Interface overview

The Phantomcrew Web-DAW interface is divided into three main areas: the header (top), the track list (left), and the timeline/editor area (right). In addition, there is a toolbar located directly below the header.

### Top section (Header)

- **Metronome button** – Click to toggle the metronome on/off.
- **Play** ▶ – Starts playback.
- **Stop** ■ – Stops playback and resets the playhead to 0.
- **Record** ● – Starts/stops recording.
- **Timecode** – Shows the current project time in `MM:SS.mmm`.
- **Peak meter** – Stereo master level meter (L/R).
- **?** – Opens this manual.

### Below that: Toolbar

- `+ Track` – Add a new audio track.
- **Import audio** – Load a file from your drive.
- **✂️** – Split at the playhead (cut clips).
- **Input** – Select the audio input device.
- **Record mode** – e.g. “Stereo → 1 track” or “Stereo/Mono → 2 mono tracks (L/R)”.
- **Import mode** – Keep stereo as one track or split into two mono tracks.
- **Pitch correction** – Switch for BPM-based time-stretching.
- **Sample rate** – Project sample rate (44.1/48/96 kHz).
- **BPM / Grid / Snap** – Beatgrid settings.
- **Link clips** – Edit/split linked clips together.
- **Export** – Open the export popup (mix, stems, MP3).
- **Save / load project** – Save/open project files as `.pcdawproj`.
- **Undo / Redo** – Undo/redo the last actions.
- **Project name** – Base name for exported files.
- **Dark mode** – Switch the UI to dark.
- **⚙️ Settings** – opens the settings panel (advanced options like record/import mode, pitch correction, sample rate, grid & **record offset (ms)**).

### Left: Track list

Each track has:

- Name (editable)
- **M** (mute), **S** (solo), **R** (record arm), **X** (delete track)
- **Vol** (volume), **Pan** (stereo position), stereo track peak meter

### Right: Editor area

- **Timeline** (bar/time area you can click)
- **Playhead** (red line)
- **Lanes** – each track has a lane with clips (blue rectangles with waveform).
- **LanesGrid** – the graphical beatgrid in the background (bar grid).

## 2. Transport & navigation

### Play / stop

- **Play button** ▶ or **Space** (when no text field is focused): starts playback from the current playhead position.
- **Stop button** ■: stops playback and resets the playhead to 0.

### Set the playhead

- Click in the **timeline** → the playhead jumps to that position.  
  If **Snap** is active, it snaps to the nearest grid position.
- Double-click in the timeline → sets the playhead and immediately starts playback.

### Keyboard navigation (arrow keys)

Use the arrow keys to move the playhead quickly – perfect for fast editing without using the mouse.

- **← / →** – move the playhead in small steps (fine step).
- **↑ / ↓** – jump to the previous/next clip edge (clip start/end).
- **Shift + ← / →** – large jump (e.g. 1 bar).
- **Shift + ↑** – jump to project start.
- **Shift + ↓** – jump to project end.

### Scroll / zoom

- **Mouse wheel / touchpad** in the editor:  
  Scroll vertically / horizontally (interpreted intelligently).
- **Ctrl + scroll** (or **⌘ + scroll** on Mac):  
  Zooms horizontally in/out (centered around the playhead or mouse pointer, depending on implementation).
- **Touch: pinch** (two fingers) – zoom the timeline (iPad/tablet).

## 3. Tracks & recording

Before you start recording in the Phantomcrew Web-DAW, your audio interface must be properly configured in the operating system. Only then will the signals arrive cleanly in the DAW.

### 3.0 Set up audio interface / sound card

<div class="example">

**macOS & Linux**  
On macOS and most Linux distributions, the sound card usually works “out of the box”. Simply select the desired input device (audio interface or internal mic) in the DAW. If you still get no signal, check your system audio settings and the browser’s microphone permission.

</div>

#### Windows: configure the sound device correctly

On Windows, the recording device in the sound panel must explicitly be set to **2-channel (stereo)** and an appropriate **sample rate** so that the Phantomcrew DAW can record cleanly.

1.  Open the **Control Panel** (Windows search → “Control Panel”).
2.  Select **Sound**.
3.  Open the **Recording** tab.
4.  Select your **audio interface** or the desired microphone device.
5.  Click **Properties**.
6.  Go to the **Advanced** tab.
7.  Under **Default format**, set e.g.:  
    `2-channel, 16 bit, 44100 Hz` (CD quality) or  
    `2-channel, 16 bit, 48000 Hz` (video/broadcast standard).
8.  Confirm with **Apply** and **OK**.

It is important that the device is **not** set to “1-channel (mono)”, because the DAW internally uses a stereo input (e.g. for two mono recordings L/R).

#### Typical issues & sample rate problems

- **No level in the DAW**:  
  – Windows device is set to 1-channel/mono or the wrong interface is selected.  
  – The browser does not have microphone permission (check the mic icon in the address bar).
- **Only one channel audible**:  
  – Device is set to 1-channel, so the DAW only receives left or right.
- **Recording sounds too high or too low in pitch**:  
  – The Windows device sample rate (e.g. 48 kHz) does not match the project sample rate selected in the DAW (e.g. 44.1 kHz).

**Note on error handling:**  
If your recordings sound strangely pitched or don’t start at all, check the following first:

1.  In the Windows sound panel, the device is set to **“2-channel, 16 bit, 44100 Hz”** (or 48000 Hz).
2.  In the DAW, the **project sample rate** matches the OS device setting.
3.  The browser has microphone access for the correct input device.

Only when **device + project** use the same sample rate can the Phantomcrew DAW record reliably without pitch issues or “silent” recordings.

### 3.1 Create and prepare a track

1.  **New track**: Click `+ Track`.
2.  **Rename track**: Click the track name (content editable) – e.g. “Vocals”, “Ambience”, “Beat”.
3.  Adjust **level & pan** using the track sliders.

### 3.2 Input & record modes

- **Select input** (mic/interface) via the input selector.
- **Record mode**:
  - *Stereo → 1 track*: stereo signal recorded onto a single track.
  - *Stereo/Mono → 2 mono tracks (L/R)*: left & right recorded to two mono tracks (e.g. two speakers).
  - *Mono left (L) only* / *Mono right (R) only*: record just one channel.
  - *Multichannel → 3, 4 or 8 mono tracks*: for audio interfaces with several inputs. Input 1 goes to the armed track, the other inputs to the tracks below it (missing tracks are created).

**Arm the track**  
Click **R** on the track you want to record (button turns red).

### 3.3 Start recording

1.  Set the playhead to the desired position (click in the timeline).
2.  Optional: turn on the **metronome** ⏱ (important for the beatgrid).
3.  Click **Record** ●:
    - The browser may ask for microphone permission.
    - Recording starts and a “recording clip” is created live.
4.  Click Record again → recording stops and the clip is finalized (with waveform).

In **2 mono tracks (L/R)** mode, two clips are created on separate tracks for left/right and internally linked.

## 4. Import audio

### 4.1 Workflow: importing files

1.  Click `Import audio`.
2.  Select a file (e.g. loop, beat, music bed).
3.  Select an **import mode**:
    - *Original* – import as is (stereo remains stereo on one track).
    - *Stereo → 2 mono tracks (L/R)* – split channels onto two tracks.
4.  The clip is placed on the last track (and automatically creates a new track for the R channel if needed).

### 4.2 EDL marker import (new)

In addition to audio files, you can now import **markers from an EDL** (e.g. from editing/post-production workflows).

1.  Open `Import`.
2.  Select **EDL marker import**.
3.  Choose the EDL file.
4.  Set the **FPS** (e.g. 24/25/30).
5.  Confirm → markers will appear on the timeline.

## 5. Editing clips (basics)

Clips are the colored rectangles in the lanes.

### 5.1 Selection & moving

- **Click a clip** → selects it (white outline with red inner glow).
- **Shift + click** → add/remove clips to/from a multi-selection.
- **Drag** a clip → move it in time (with Snap, it snaps to the beatgrid).

### 5.2 Markers (new)

Markers are colored marks on the timeline (e.g. for takes, scenes, cues, or edit points). You can import them (EDL) or create them manually.

- **Create marker:** press **M** at the playhead.
- **Select marker:** click a marker.
- **Multi-select:** **Ctrl/⌘ + click** (toggle markers) or **Shift** for range selection.
- **Move:** drag markers – also works with multi-selection.
- **Edit comment:** double-click a marker (tooltip/comment).
- **Delete:** **Delete/Backspace** deletes selected markers (when markers are selected).

### 5.3 Cutting / chopping

#### Option A – toolbar button

1.  Place the playhead where you want to cut.
2.  Click `✂️` → splits the clip at that position (including linked clips, if “Link clips” is active).

#### Option B – shortcut B

**Key B** (when no input field is focused) → triggers `splitClipAtPlayhead()` on all clips under the playhead.

### 5.4 Trimming & fades

Each clip has:

- A **trim handle** on the left/right → drag to limit start/end in time.
- Two **fade handles** at the top (small dots):
  - Left: fade-in
  - Right: fade-out

### 5.5 Duplicating

- **Hold Alt + drag a clip** → creates a duplicate of the clip.

## 6. Context menu & effects

### 6.1 Open the context menu

**Right-click on a clip** to open the context menu.

### 6.2 Audio effects

Important entries (excerpt):

- **Mute clip** – mute the clip.
- **Mark/Unmark** – logically mark the clip (e.g. for later deletion).
- **Color** → submenu: standard, orange, red, green, yellow, purple, pink, blue.
- **Reverse…** – play the clip backwards.
- **Invert phase…** – phase flip for summing issues.
- **Saturation… / distortion…** – tonal coloration.
- **Echo… / reverb…** – time-based effects; applied offline during export.
- **Compressor… / expander…** – dynamics processing (compressor/gate).

Effect dialogs use an overlay with **OK/Cancel**.

## 7. Beatgrid & sampling: sampling and chopping a beat

Now let’s look at the concrete workflow with the beatgrid.

### 7.1 Prepare the grid

1.  Find out the BPM of your beat (e.g. 90, 120…).
2.  Enter the value under **BPM** in the toolbar – e.g. `90`.
3.  Set **Grid** to an appropriate resolution:
    - for rough chops: `1/4` or `1/8`
    - for fine slices: `1/16`
4.  Enable the **Grid** checkbox and leave **Snap** on.

The DAW calculates the grid step size in seconds (`60/BPM`) and draws a grid (thin lines for subdivisions, bold lines for bar starts).

### 7.2 Import the beat

1.  Click `Import audio` → select your drum loop/beat.
2.  Move the clip to the desired position on a track.
3.  If necessary, trim/shift the clip so the first hit sits exactly on a bar start (bold grid line).

### 7.3 Create chops

1.  Set the playhead to the **first cut point** (e.g. first kick).
2.  Press **B** → the clip is split at the playhead.
3.  Move the playhead to the next grid step (e.g. every 1/4 or 1/8 note) → press **B** again.
4.  Repeat until you have sliced the loop into small pieces (chops).

`splitClipAtPlayhead` ensures that linked clips (e.g. L/R channels in 2-track mono setups) are cut in sync when “Link clips” is active.

### 7.4 Rearrangement & creative edits

Now you can take each chop and:

- **Move** it (for shuffles, new patterns).
- **Delete** it (leave gaps, create ghost beats).
- Apply **reverse** to individual chops.
- Add **fades** to avoid clicks.
- Assign colors (e.g. kicks red, snares yellow) to stay oriented.

This way you can quickly build a completely new pattern from an existing loop – perfect for **radio jingles** or short beat snippets in a radio play.

## 8. Radio play: example workflow

For a small radio play / radio feature:

### 8.1 Track layout

- **Track 1–2:** Speaker 1 & speaker 2 (mono or 2-mono recording, depending on setup).
- **Track 3:** ambience/room tone (city, forest, room sound).
- **Track 4:** music bed / beats.
- **Track 5:** sound effects/FX (door, footsteps, etc.).

### 8.2 Recording & import

- Record the speakers in “Stereo/Mono → 2 mono tracks (L/R)” mode, so both are captured on separate tracks.
- Import ambience & FX as audio files.

### 8.3 Editing & dramaturgy

- Cut dialogues at the playhead with **B**, remove mistakes, adjust pauses.
- Let ambience clips run longer in the background, duck them with volume/fades where needed.
- Use the music bed as a loop, cut it with the beatgrid and place it dramaturgically (e.g. shorten bars before a cliffhanger).

**Effects:**

- Subtle **reverb** on voices for certain rooms (bathroom, church).
- **Echo** for phone voices or off-voice hallucinations.
- **Compressor** on the voice bus so everything sounds nicely “radio-ready”.

## 9. Exporting your radio play / beat

### 9.0 Export options

In the export popup:

1.  Click the **Export** button → opens the export overlay.
2.  Choose a variant:
    - **Stereo mix as WAV** – master for further processing/mastering.
    - **Stems as WAV (ZIP)** – each track as a separate file (great for collaboration).
    - **Stereo mix as MP3** – directly ready for broadcast / social media.
3.  For MP3, choose the **bitrate** (e.g. 192 or 320 kbps).
4.  Follow the progress bar; the file is named with project name + date.

### 9.1 IMPORTANT when you hear pitch problems (sample rate)

<div class="example">

**Caution:**  
If your exported file sounds noticeably **too low** or **too high** in pitch, almost certainly the wrong **sample rate** was chosen. The Phantomcrew DAW currently only supports **sample rates that your audio interface itself provides** – there is **no automatic resampling**.  
  
<u>Important:</u>

- The project sample rate and interface sample rate must be **identical** (e.g. both 44.1 kHz or both 48 kHz).
- The correct sample rate should be set **before recording**.
- Later “fixing it” by resampling inside the DAW is currently not possible.

Tip: Test your complete pipeline once with a **short test sample** (e.g. a small voice recording). Record it at the chosen sample rate, export it, and listen in an external player. If it sounds normal (not higher or lower), the sample rate is set correctly.

</div>

## 10. Keyboard shortcuts overview

### Transport & editing

- **Space** – play/pause (as long as no input field is focused).
- **B** – split clip(s) at the playhead.
- **Delete** or **Backspace** – delete selected clips (or markers when markers are selected).

### Navigation (arrow keys)

- **← / →** – fine step playhead move (fast frame/tick navigation).
- **↑ / ↓** – jump to previous/next clip edge.
- **Shift + ← / →** – large jump (e.g. 1 bar).
- **Shift + ↑** – project start.
- **Shift + ↓** – project end.

### Markers

- **M** – create a marker at the playhead.
- **Alt + M** – jump to next marker.
- **Alt + Shift + M** – jump to previous marker.
- **Delete / Backspace** – delete selected markers (when markers are selected).

### Undo / redo

- **Ctrl/⌘ + Z** – undo.
- **Ctrl/⌘ + Y** or **Ctrl/⌘ + Shift + Z** – redo.

### Copy / paste clips

- **Ctrl/⌘ + C** – copy selected clip (incl. FX, color, fades etc.).
- **Ctrl/⌘ + V** – paste the copied clip onto the selected track at the playhead (with Snap if active).

### Duplicate

- **Alt + drag** – duplicate a clip.

### Zoom

- **Ctrl + scroll** (or **⌘ + scroll**) – zoom the timeline.

<div class="example">

**Note**  
Fades are important on short snippets to avoid audible “clicks” at the clip start.

</div>

<div class="example">

**Pro tip**  
Alt+drag is often faster than copy+paste when rearranging rhythms.

</div>

That covers all the essentials – including recording, the beatgrid, effects, radio play workflows, export, sample rate pitfalls, and shortcuts.
