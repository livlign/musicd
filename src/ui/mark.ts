// The live musicd mark ("Veil", see mark-geometry.ts): a record drawn with light.
// On load it fades in and turns into place. While music plays the whole record
// turns, light and all, and its ring of colour glows with the loudness and on each
// beat. In silence it coasts to rest in its still position, breathing softly.
import { VIEWBOX, markContent } from './mark-geometry';

const NS = 'http://www.w3.org/2000/svg';
const MAX_SPEED = 110; // degrees per second
const SPIN_UP = 0.8; // seconds to full speed
const COAST = 2.2; // nominal seconds to coast to a stop
const HOLD = 1.2; // seconds of quiet before it counts as silence

export interface MarkInput {
  dt: number;
  /** 0..1 how clearly music is audible. */
  audible: number;
  /** 0..1 loudness. */
  level: number;
  /** A beat landed this frame (kick or snare). */
  beat: boolean;
}

let uid = 0;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const n = (x: number) => (Math.round(x * 1000) / 1000).toString();
/** Ease out with a little overshoot. */
const snap = (t: number) => {
  t = clamp01(t);
  const c = 1.3;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

export class Mark {
  readonly svg: SVGSVGElement;
  private all: SVGGElement;
  private disc: SVGGElement;
  private glow: SVGElement | null;
  private s = { t: 0, asm: 0, angle: 0, speed: 0, braking: false, remain: 0, brakeA: 0, play: 0, since: 9, level: 0, lastSound: -99 };

  constructor(size: number) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('viewBox', VIEWBOX);
    this.svg.setAttribute('width', String(size));
    this.svg.setAttribute('height', String(size));
    this.svg.setAttribute('aria-hidden', 'true');
    this.svg.style.overflow = 'visible';
    // Below ~48 px the full detail turns to noise: draw the simple form.
    this.all = document.createElementNS(NS, 'g');
    this.all.innerHTML = markContent(`mk${++uid}`, { small: size < 48 });
    this.svg.appendChild(this.all);
    this.disc = this.all.querySelector('.mk-disc')!;
    this.glow = this.all.querySelector('.mk-glow');
    this.update({ dt: 0, audible: 0, level: 0, beat: false });
  }

  /** Play the arrival again (e.g. when the page wakes up). */
  reassemble() {
    Object.assign(this.s, { asm: 0, angle: 0, speed: 0, braking: false });
  }

  update(input: MarkInput) {
    const s = this.s;
    const dt = Math.min(0.1, input.dt);
    s.t += dt;
    s.asm += dt;
    s.since += dt;
    if (input.audible > 0.3) s.lastSound = s.t;
    const playing = s.t - s.lastSound < HOLD;
    if (input.beat && playing) s.since = 0;
    s.level += (input.level - s.level) * (1 - Math.exp(-dt / 0.15));

    // Motor: spins up once it has arrived; on silence it brakes so the record comes to
    // rest in its still position (angle 0).
    if (playing) {
      s.braking = false;
      if (s.asm > 1.1) s.speed = Math.min(MAX_SPEED, s.speed + (MAX_SPEED / SPIN_UP) * dt);
      s.angle = (s.angle + s.speed * dt) % 360;
    } else if (s.speed > 0) {
      if (!s.braking) {
        const v = s.speed;
        const minD = (v * v) / (2 * (MAX_SPEED / COAST));
        let d = (360 - (s.angle % 360)) % 360;
        while (d < minD) d += 360;
        s.remain = d;
        s.brakeA = (v * v) / (2 * d);
        s.braking = true;
      }
      const step = Math.min(s.remain, s.speed * dt);
      s.angle += step;
      s.remain -= step;
      s.speed = Math.max(0, s.speed - s.brakeA * dt);
      if (s.remain <= 0.05 || s.speed === 0) {
        s.speed = 0;
        s.angle = 0;
      }
    }
    s.play += ((playing ? 1 : 0) - s.play) * (1 - Math.exp(-3.5 * dt));
    this.render();
  }

  private render() {
    const s = this.s;
    // Arrival: the record fades in, settles and turns into place.
    const rec = snap(s.asm / 0.7);
    this.all.setAttribute('opacity', n(clamp01(s.asm * 3)));
    this.all.setAttribute('transform', `scale(${n(0.85 + 0.15 * rec)})`);
    const arrive = (1 - rec) * -120;
    this.disc.setAttribute('transform', `rotate(${n(s.angle + arrive)})`);

    // The ring of colour glows with the loudness and on each beat, and breathes softly in silence.
    const breath = 0.08 + 0.08 * (0.5 + 0.5 * Math.sin(s.t * 1.6));
    const beat = Math.exp(-s.since / 0.12);
    this.glow?.setAttribute('opacity', n(breath * (1 - s.play) + (0.2 + 0.4 * s.level + 0.35 * beat) * s.play));
  }
}
