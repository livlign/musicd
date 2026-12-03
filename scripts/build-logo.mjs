// Writes the static musicd logo files from the same geometry as the live logo
// (src/ui/mark-geometry.ts):
//
//   public/favicon.svg, public/logo.svg, public/icon-*.png, public/apple-touch-icon.png
//   design/logo/*.svg and *.png   (marks, app icon, lockups with the name)
//
// The mark ("Veil"): a record drawn with light and shade, a fine ring of colour as
// its label (full form at large sizes, the simple form for favicons).
//
// Run with:  node --experimental-strip-types scripts/build-logo.mjs
// PNGs are rendered with a local Chrome/Chromium (skipped if none is found).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLOR, VIEWBOX, markContent } from '../src/ui/mark-geometry.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const out = join(root, 'design', 'logo');
mkdirSync(out, { recursive: true });

const svg = (viewBox, w, h, body, title = 'musicd') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${w}" height="${h}" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>\n`;

/** The word "musicd" as outlines (Unbounded 500), from design/logo/wordmark-glyphs.json. */
function wordmark(x, baseline, size, fill) {
  const font = JSON.parse(readFileSync(join(out, 'wordmark-glyphs.json'), 'utf8'));
  const s = size / font.upm;
  const track = -0.04 * font.upm;
  let pen = 0;
  const paths = font.glyphs.map((g) => {
    const p = `<path transform="translate(${(x + pen * s).toFixed(2)} ${baseline}) scale(${s} ${-s})" d="${g.d}"/>`;
    pen += g.adv + track;
    return p;
  });
  return { body: `<g fill="${fill}">${paths.join('')}</g>`, width: (pen - track) * s, capHeight: font.capHeight * s };
}

/** Mark + name side by side. The record is 100 units across; the name's caps are centred on it. */
function lockup(textColor, bg) {
  const size = 78;
  const x = 82; // the record spans -50..50; the name starts a third of a record to its right
  const word = wordmark(x, ((750 * size) / 1000 / 2).toFixed(2), size, textColor);
  const vbW = Math.ceil(x + word.width + 24 + 70);
  const back = bg ? `<rect x="-70" y="-70" width="${vbW}" height="140" rx="28" fill="${bg}"/>` : '';
  return svg(`-70 -70 ${vbW} 140`, vbW * 2, 280, `${back}<g transform="scale(.5)">${markContent('m')}</g>${word.body}`);
}

const full = (id) => markContent(id);
const simple = (id) => markContent(id, { small: true });
const files = {
  [join(pub, 'favicon.svg')]: svg(VIEWBOX, 32, 32, simple('f')),
  [join(pub, 'logo.svg')]: svg(VIEWBOX, 240, 240, full('m')),
  [join(out, 'mark.svg')]: svg(VIEWBOX, 480, 480, full('m')),
  [join(out, 'mark-small.svg')]: svg(VIEWBOX, 32, 32, simple('f')),
  [join(out, 'app-icon.svg')]: svg('-126 -126 252 252', 512, 512, `<rect x="-126" y="-126" width="252" height="252" rx="57" fill="#0b0c16"/>${full('m')}`),
  [join(out, 'lockup-on-dark.svg')]: lockup('#e6e9f5'),
  [join(out, 'lockup-on-light.svg')]: lockup('#0b0c18'),
  [join(out, 'lockup-dark-tile.svg')]: lockup('#e6e9f5', COLOR.space),
};
for (const [path, content] of Object.entries(files)) writeFileSync(path, content);
console.log(`wrote ${Object.keys(files).length} SVG files`);

// --- PNGs, rendered by Chrome -----------------------------------------------------------
const chrome = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find((b) => {
  try {
    execFileSync('which', [b], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
});
if (!chrome) {
  console.log('no Chrome found: skipping PNGs');
  process.exit(0);
}
const tmp = mkdtempSync(join(tmpdir(), 'musicd-logo-'));
// Chrome keeps a socket in TMPDIR and refuses to start if that path is long: let it use the system default.
const chromeEnv = { ...process.env };
delete chromeEnv.TMPDIR;
function png(svgFile, target, w, h) {
  const html = join(tmp, 'page.html');
  writeFileSync(html, `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${w}px;height:${h}px}</style>${readFileSync(svgFile, 'utf8')}`);
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000',
    `--window-size=${w},${h}`, `--screenshot=${target}`, `file://${html}`], { stdio: 'ignore', env: chromeEnv });
}
png(join(out, 'app-icon.svg'), join(pub, 'icon-512.png'), 512, 512);
png(join(out, 'app-icon.svg'), join(pub, 'icon-192.png'), 192, 192);
png(join(out, 'app-icon.svg'), join(pub, 'apple-touch-icon.png'), 180, 180);
png(join(out, 'app-icon.svg'), join(out, 'app-icon-1024.png'), 1024, 1024);
png(join(out, 'mark.svg'), join(out, 'mark-1024.png'), 1024, 1024);
const lw = (f) => Number(/width="([\d.]+)"/.exec(readFileSync(join(out, f), 'utf8'))[1]);
for (const f of ['lockup-on-dark', 'lockup-on-light', 'lockup-dark-tile']) png(join(out, `${f}.svg`), join(out, `${f}.png`), lw(`${f}.svg`), 280);
rmSync(tmp, { recursive: true, force: true });
console.log('wrote PNGs');
