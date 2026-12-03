# musicd logo

"Veil": a record drawn only with light and shade. A dark disc, two soft sweeps of
light across it where its grooves would catch the light, and a fine ring of colour
(cyan → indigo → rose → gold) as its label. No grooves are drawn and nothing is
literal. Small (favicons), the soft light would vanish, so the simple form shows one
band of bolder rings in the light and a solid label of colour.

Live, the whole record turns while music plays (light and all), its ring of colour
glows with the loudness and on each beat, and in silence it coasts to rest in its
still position. The same record, built from light, is the centre of the visuals
(`src/viz/form.ts`), where the bass brightens it.

| File | Use |
| --- | --- |
| `mark.svg`, `mark-1024.png` | The full mark, transparent background |
| `mark-small.svg` | The simple form for 16–32 px |
| `app-icon.svg`, `app-icon-1024.png` | App icon on its dark tile (also the desktop app's icons: `npx tauri icon design/logo/app-icon-1024.png`) |
| `lockup-on-dark.svg/.png` | Mark + name for dark backgrounds (transparent) |
| `lockup-on-light.svg/.png` | Mark + name for light backgrounds (transparent) |
| `lockup-dark-tile.svg/.png` | Mark + name on a space-black tile |

The name is set in Unbounded 500 (SIL Open Font License, `public/fonts/OFL.txt`),
tracked −4 %, and outlined in the SVG lockups so they need no font.

## Colours

| | |
| --- | --- |
| Space | `#030308` |
| Record | `#0b0c19` |
| Light | `#c9d2ff` |
| Ring of colour | `#8fe8ff` → `#7b6cff` → `#f28dba` → `#f6cf7a` |

## Changing it

The shapes and colours live in `src/ui/mark-geometry.ts`, shared by the live logo
(`src/ui/mark.ts`) and the static files. After a change, regenerate the files
(PNG rendering needs a local Chrome or Chromium):

```bash
node --experimental-strip-types scripts/build-logo.mjs
```

The HTML pages in `design/` are the explorations that led here; `concepts.html`
led to the earlier record; `classic-lp-refined.html` (L4) is where Veil was chosen.
