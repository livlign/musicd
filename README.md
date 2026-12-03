# musicd

Play any song on your computer and watch it become a landscape of light. musicd hears every part of
the music (kick, bass, voice, melody, piano, chords…) and gives each its own place in the picture.

**Website:** https://livlign.github.io/musicd/ · **Web version:** https://livlign.github.io/musicd/app.html

Everything runs on your computer: listening, recognising instruments and drawing. There is no
server and no account, and your sound never leaves the device.

## Web version or desktop app

|  | Web version | Desktop app |
| --- | --- | --- |
| Install | Nothing: open the page | Build it (see [Desktop app](#desktop-app)); downloads will be on [Releases](https://github.com/livlign/musicd/releases) |
| Hears | What you pick once: a tab, your screen with its sound, or the microphone | **Linux:** everything the computer plays, by itself. **Windows, macOS:** not built yet, so it asks like the web version |
| Window | A browser tab (or installed from the address bar) | Its own window |

### How the web version hears the computer

Browsers only let a page hear other tabs or the whole computer after you pick them, so "fully
automatic" is possible only where the system offers a speaker-output input:

| System | What musicd does |
| --- | --- |
| Linux, Firefox | Uses the "Monitor of …" inputs automatically: every app is heard |
| Windows, Chrome/Edge | One click: pick **Entire screen** and turn on **Share system audio**: every app is heard (Spotify app, YouTube…) |
| macOS or Linux, Chrome/Edge | One click: pick the tab playing music, with **Share tab audio** on. Chrome's **Share this tab instead** follows another tab |
| Safari, Firefox without monitors, phones | The microphone (it hears the room, not headphones) |
| Any system with a loopback input | Used automatically once the microphone was allowed: Windows "Stereo Mix", BlackHole on macOS, or on Linux/Chrome a remapped monitor named "PC-sound" |

musicd never opens the microphone by itself: on Linux, opening a Bluetooth headset's microphone
switches it to call quality (mono, 16 kHz), which makes the music sound small. The panel's
**Change what musicd listens to** picks again.

## What you see

The scene is **Form**, drawn on the GPU: one living form in which every part of the song has its own
place, shape and colour.

- **The record** at the centre is the musicd mark, made of light. It turns while music plays; the bass
  glows in its ring of colour and ripples across it.
- **Drums:** each kick sends a wave out from the centre that pushes every part; the snare cracks the
  rim, hi-hats spark along it, cymbals shimmer round it.
- **Voice and melody:** a trail of light that follows the tune, its distance from the centre the
  pitch. Gold for a singer, teal (crisp squares) for a synth, lilac for other instruments.
- **Piano:** each note flares like a small star at its place on a clock of the twelve notes;
  consecutive notes are joined, so a chord draws its shape.
- **Guitar:** each strum throws a sweep of warm sparks off the centre.
- **Strings and pads:** a slow veil flowing round the form. The harmony colours everything.
- **The beat:** musicd follows the tempo and pulses on the beat, fired slightly early so it is seen
  as it is heard. How hard it hits follows the music's energy: gentle for a ballad, hard for a drop.
- **Quiet:** silence and gaps between songs settle into a slow, calm drift.

Parts only show when they are really there: a piano alone doesn't make the form beat, and the synth
look needs a recognised synth or a dance beat with real drums.

On computers without WebGL2, musicd draws **Cosmos** instead (a flight through a universe made of
the song), which can also be picked in the settings.

## Using it

The only interface is the logo in the top-left corner. It turns while music plays and comes to rest
in silence; a click opens the panel:

- what musicd is listening to, **Change what musicd listens to**, **Fullscreen**
- **Picture:** the scene (Form or Cosmos), brightness, battery saver (half the frame rate)
- **While watching:** hide the logo and the cursor when the mouse is still
- **Advanced:** debug mode, reset all settings
- shortcuts, and links to the website, the source and the issue tracker

| Action | |
| --- | --- |
| Drop a song file | play it with full AI separation (Demucs + Basic Pitch) |
| <kbd>Space</kbd> | pause or resume a dropped song |
| <kbd>Esc</kbd> | back to live listening |
| <kbd>D</kbd> | debug mode on or off |
| Double-click | fullscreen |

**Debug mode** lists the parts musicd recognises right now (kick, snare, hi-hats, vocals, bass,
melody, chords, guitar, keys…), each with a dotted line that grows for as long as the part keeps
playing. Bottom right, musicd measures how far its picture runs behind the sound. **Start
recording** saves what musicd heard (.wav) and everything it detected and showed (.json), on the
same clock, to compare with the song.

## Under the hood

Live audio is split into percussive and tonal parts in real time; Google's YAMNet recognises which
instruments are present; drums are confirmed from the sound itself (a steady percussive beat, steady
hi-hats, or an even kick at a dance tempo); a beat tracker follows tempo and phase; the melody's
pitch is tracked continuously. Timing was measured on a recorded song: hits are detected 58–74 ms
after they sound, and the beat pulse is fired early by that plus the capture and drawing delays.

## Logo

"Veil": a record drawn only with light and shade, with a fine ring of colour as its label. Live, the
whole record turns while music plays. Files and how to regenerate them: [`design/logo/`](design/logo/README.md).

## Develop

```bash
npm install
npm run dev      # http://localhost:5173 (landing page; the app is /app.html)
npm run build    # static site in dist/
```

### Desktop app

Built with [Tauri](https://tauri.app); needs Node.js and Rust (on Linux also the PulseAudio
development files, e.g. `pulseaudio-libs-devel` on Fedora).

```bash
npm run app            # run it in development
npm run tauri build    # build installers in src-tauri/target/release/bundle/
scripts/install-local.sh   # build and install for the current user (~/.local), restarting it if open
```

On Linux the app hears the speakers itself (`src-tauri/src/capture.rs`, PipeWire/PulseAudio monitor)
and streams the sound to the page (`src/feed/native.ts`). Windows and macOS capture are not built yet.

## Deploy

`dist/` is a static site: `index.html` is the landing page and `app.html` is musicd itself (the
desktop app opens `app.html` directly). Pushing to `main` builds it and publishes it to GitHub Pages
(`.github/workflows/deploy.yml`) at https://livlign.github.io/musicd/.

Multi-threaded WASM (the CPU fallback) needs cross-origin isolation:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Hosts that read `public/_headers` (Netlify, Cloudflare Pages) send these. On hosts that can't
(GitHub Pages), `public/coi-serviceworker.js` adds them and the page reloads once on the first
visit. The WebGPU path works either way.
Note: `ort-wasm-simd-threaded.asyncify.wasm` is ~29 MB, above Cloudflare Pages' 25 MiB per-file limit.

## Not yet

- Desktop app: hearing the computer's sound on Windows and macOS, and published downloads.
