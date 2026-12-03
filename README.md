# musicd

Open the page, allow audio, and watch whatever your computer is playing become a landscape of light.

On load musicd listens to this computer's sound by itself where the system offers it. Otherwise it
asks once, with one click, what to listen to: a browser tab or the whole screen with its sound, or
the microphone. The only interface is the logo in the top-left corner:
it spins while music plays and parks in silence, and a click opens a panel with what musicd is
listening to, settings and shortcuts.

- **Cosmos.** You drift forward through a universe made of the song. The whole sound streams toward
  you as stardust: low sounds are large warm motes near your path, high sounds fine cool sparks at the
  edges. The bass is the glowing core at the vanishing point, swelling with the bass. On every beat the
  whole field pulses: musicd follows the song's tempo and fires the pulse slightly ahead, so it is seen
  as the beat is heard. A kick sends a shockwave across space and a surge forward (the dust stretches
  into streaks); a snare throws a faint ring of light that flies past you; hi-hats make the stars
  twinkle; cymbals shimmer everything. A guitar strum sweeps a hair-fine stroke of warm light across
  the view, like a pick stroke. The melody is a comet gliding ahead: warm when someone sings, cool when it is an
  instrument (a flute, a đàn bầu, a lead guitar). Notes of piano and other note instruments light
  stars around the centre, linked into constellations. Held sound (strings, pads, choirs) lights a Milky
  Way band, in real galaxy colours, across the sky that flows past as you fly and glows brighter as the
  strings swell. Harmony
  colours the nebulae. Silence and gaps between songs settle into a slow, quiet float instead of being
  amplified.
- **Debug mode** (in the panel, or press D): lists the parts musicd recognises right now (kick,
  snare, hi-hats, vocals, bass, melody, chords, guitar, keys…), each with a dotted line that grows
  for as long as the part keeps playing. Parts that stop fade out. Bottom right, musicd measures how
  far its picture runs behind the sound. **Start recording** in the panel saves what musicd heard
  (.wav) and everything it detected and showed (.json), on the same clock, to compare with the song.
- **Hidden extras:** drop a song file anywhere to play it with full AI separation (Demucs + Basic Pitch);
  Space pauses it, Escape returns to live listening. Double-click for fullscreen. The cursor hides
  while you watch.

Under the hood: live audio is split into percussive and tonal parts in real time; Google's YAMNet
recognises which instruments are present; drums are confirmed from the sound itself (a steady
percussive beat, or steady hi-hats); a beat tracker follows tempo and phase; the melody's pitch is
tracked continuously. Timing was measured on a recorded song: hits are detected 58–74 ms after they
sound, and the beat pulse is fired early by that plus the capture and drawing delays.

### Hearing the computer's sound

Browsers only let a page hear other tabs or the whole computer after the person picks them, so
"fully automatic" is possible only where the system offers a speaker-output input:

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

## Develop

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/
```

## Deploy

`dist/` is a static site: `index.html` is the landing page (web version or desktop app, how to use,
about) and `app.html` is musicd itself. The desktop app opens `app.html` directly. Pushing to `main` builds it and publishes it to GitHub Pages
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

- Tempo tracking (ridge pace follows energy, not the beat yet).
