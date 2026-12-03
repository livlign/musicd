// The musicd landing page: what musicd is, the web version or the desktop app,
// how to use it, and about. Behind it, the musicd scene drifts in its quiet state.
import './style.css';
import './landing.css';
import { idleFrame } from './feed/frame';
import { Mark } from './ui/mark';
import { Cosmos } from './viz/cosmos';
import { Form } from './viz/form';

const canvas = document.getElementById('hero-stage') as HTMLCanvasElement;
let draw: (t: number, dt: number) => void = () => {};
let resize: () => void = () => {};
try {
  const form = new Form();
  form.mount(canvas);
  canvas.style.opacity = '0';
  resize = () => form.resize(canvas.width, canvas.height, Math.min(2, devicePixelRatio || 1));
  draw = (t, dt) => form.draw(idleFrame(t, dt));
} catch {
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const scene = new Cosmos();
  resize = () => scene.resize(canvas.width, canvas.height, Math.min(2, devicePixelRatio || 1));
  draw = (t, dt) => scene.draw(ctx, idleFrame(t, dt));
}
function fit() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(innerWidth * dpr));
  canvas.height = Math.max(1, Math.round(innerHeight * dpr));
  resize();
}
addEventListener('resize', fit);
fit();

const mark = new Mark(30);
document.getElementById('nav-mark')!.append(mark.svg);
document.getElementById('version')!.textContent = __APP_VERSION__;

// Name the visitor's system on the download button.
const ua = navigator.userAgent;
const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) && !/iPhone|iPad/.test(ua) ? 'macOS' : /Linux/.test(ua) && !/Android/.test(ua) ? 'Linux' : '';
if (os) document.getElementById('download')!.textContent = `Download for ${os}`;

// The scene draws only while the page is visible and the hero is on screen.
let visible = true;
new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(document.querySelector('.hero')!);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let last = performance.now();
let clock = 0;
function loop(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  mark.update({ dt, audible: 0, level: 0, beat: false });
  if (visible && !still) {
    clock += dt;
    draw(clock, dt);
  }
  requestAnimationFrame(loop);
}
draw(0, 1 / 60);
requestAnimationFrame(loop);
