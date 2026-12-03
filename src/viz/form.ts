// Form: one living form, drawn on the GPU. Every part of the song has its own
// place, shape and motion, all made of the same light, all growing from one heart:
//
//   bass            the record at the centre (the musicd mark, alive): it turns while music
//                   plays; the bass brightens its ring of colour and ripples out across it
//   voice           the brightest stream, flowing round the heart; its distance from
//                   the centre is the pitch being sung
//   lead            an instrument's melody: crisp square motes for a synth, a soft
//                   stream for anything else (a flute, a lead guitar, a đàn bầu)
//   guitar          each strum throws a sweep of warm sparks off the heart, fanning out
//   keys            each note flares like a small star at its place on a clock of the 12
//                   notes; consecutive notes are joined, so a chord draws its shape
//   strings / pads  a slow veil flowing between the voice and the keys' ring
//   drums           each kick sends a wave from the heart that pushes every part;
//                   the snare cracks the rim outward; hi-hats spark on the rim
//   cymbals         a shimmering halo on the rim; a crash blows it outward
//   the beat        the form breathes on every beat; four marks on the rim light in turn
//
// Colours come from one palette that follows the harmony (the strongest pitch class),
// warmed by intensity. Design and review: design/mockups/stage-gpu.html.
import type { Frame } from '../feed/frame';
import { bloomDown, bloomUp, composite, pointFragment, quadVertex, vertexShader } from './form-shaders';

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const approach = (v: number, target: number, dt: number, up: number, down = up) =>
  v + (target - v) * (1 - Math.exp(-dt / (target > v ? up : down)));

// Mote groups: each mote's role comes from its index in one draw call.
const GROUPS: [string, number][] = [
  ['DUST', 40000], ['HEART', 32000], ['VOICE', 16000], ['SYNTH', 9000], ['PETAL', 18000],
  ['NOTE', 9600], ['LINK', 7200], ['RIM', 26000], ['PAD', 24000], ['KICK', 12000],
];

// Colour slots in the shader. The space (bass, pads, drums, cymbals) follows the
// harmony's hue; each voice-like part has its own colour, so you can tell them
// apart at a glance, leaning only slightly with the harmony:
//   voice champagne gold · guitar copper · piano rose · synth teal.
// [hue, saturation, lightness, follows]: follows = 1 means the hue is an offset from
// the harmony's; 0 means a fixed hue (drifting a little with the harmony).
const SLOT = { bass: 0, voice: 1, guitar: 2, keys: 3, drums: 4, pad: 5, lead: 6, cymbals: 7 } as const;
const VARIANT: [number, number, number, number][] = [
  [0, 85, 52, 1], [42, 78, 70, 0], [18, 82, 60, 0], [332, 70, 72, 0], [0, 45, 62, 1], [-25, 70, 55, 1], [172, 85, 52, 0], [15, 40, 72, 1],
];
/** An instrument's melody that is not a synth (a flute, a violin): soft lilac. */
const INSTRUMENT_LEAD: [number, number, number] = [268, 60, 74];

const TRAIL = 256;
const VOICE_SPAN = 4.2;
const LEAD_SPAN = 3.0;

interface Sample { t: number; p: number; lv: number }
interface Target { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number }
type Uniforms = Record<string, WebGLUniformLocation | null>;

function hsl(h: number, s: number, l: number): [number, number, number] {
  h = (((h % 360) + 360) % 360) / 360; s /= 100; l /= 100;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
const linear = (c: [number, number, number]) => c.map((v) => Math.pow(v, 2.2));

/** A melody line remembered for a few seconds, drawn as a trail round the heart. */
class Line {
  samples: Sample[] = [];
  lo = 55;
  hi = 79;
  pitch = 0;
  constructor(private span: number) {}
  /** `p` null = silent. `glide` smooths the pitch (a voice); 0 keeps hard steps (a synth). */
  add(t: number, p: number | null, lv: number, glide: number, dt: number) {
    if (p !== null) {
      const fresh = !this.samples.length || t - this.samples[this.samples.length - 1].t > 0.25 || this.samples[this.samples.length - 1].lv === 0;
      this.pitch = fresh || glide === 0 ? p : this.pitch + (p - this.pitch) * (1 - Math.exp(-dt * glide));
      this.lo = Math.min(this.lo + dt * 0.3, this.pitch);
      this.hi = Math.max(this.hi - dt * 0.3, this.pitch);
    }
    this.samples.push({ t, p: this.pitch, lv: p === null ? 0 : lv });
    while (this.samples.length && this.samples[0].t < t - this.span - 0.1) this.samples.shift();
  }
  /** The newest sample, if it is sounding. */
  now() {
    const s = this.samples[this.samples.length - 1];
    return s && s.lv > 0 ? s : null;
  }
  radius(p: number, r0: number, span: number) {
    return r0 + span * clamp((p - this.lo) / Math.max(6, this.hi - this.lo));
  }
}

export class Form {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private points: { p: WebGLProgram; u: Uniforms };
  private down: { p: WebGLProgram; u: Uniforms };
  private up: { p: WebGLProgram; u: Uniforms };
  private final: { p: WebGLProgram; u: Uniforms };
  private vao: WebGLVertexArrayObject;
  private total = 0;
  private scene!: Target;
  private levels: Target[] = [];
  private voiceTex: WebGLTexture;
  private leadTex: WebGLTexture;
  private voiceData = new Float32Array(TRAIL * 4);
  private leadData = new Float32Array(TRAIL * 4);
  private W = 1;
  private H = 1;
  private dpr = 1;
  private R = 1;

  // --- the song, as the form sees it -------------------------------------------------------
  private t = 0;
  private audible = 0;
  private intensity = 0.2;
  private hue = 250;
  private heart = 0;
  private bassLv = 0;
  private bassAt = -9;
  private spin = 0;
  private pres = new Float32Array(8);
  private kicks: { t: number; v: number }[] = [];
  private snare = 0;
  private crash = 0;
  private treble = 0;
  private hats: { t: number; a: number }[] = [];
  private beatAt = -9;
  private beatIdx = 0;
  private beatOn = 0;
  private strums: { t: number; a: number; spread: number; v: number }[] = [];
  private strumAngle = 0;
  private notes: { t: number; p: number }[] = [];
  private voice = new Line(VOICE_SPAN);
  private lead = new Line(LEAD_SPAN);
  private synthness = 0;
  private guitarness = 0.5;
  private grit = 0;
  private lastChordAt = -9;
  private travel = 0;
  private drop = 0;
  /** 0..1 how hard the music hits: calm songs stay soft, dance music punches. */
  private energy = 0;
  private slowIntensity = 0.2;
  private lastDropAt = -99;

  /** Throws if WebGL2 with float render targets is not available (the caller falls back). */
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'form';
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('WebGL2 with float render targets is not available');
    this.gl = gl;
    const defines = GROUPS.map(([n, c]) => {
      const d = `#define ${n}_0 ${this.total}\n#define ${n}_N ${c}\n`;
      this.total += c;
      return d;
    }).join('');
    this.points = this.program(vertexShader(defines), pointFragment);
    this.down = this.program(quadVertex, bloomDown);
    this.up = this.program(quadVertex, bloomUp);
    this.final = this.program(quadVertex, composite);
    this.vao = gl.createVertexArray()!;
    this.voiceTex = this.trailTexture();
    this.leadTex = this.trailTexture();
  }

  /** Adds the form's canvas to the page, over `under`. */
  mount(under: HTMLElement) {
    under.after(this.canvas);
  }

  private program(vs: string, fs: string) {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    const cache: Uniforms = {};
    const u = new Proxy(cache, { get: (c, k: string) => (k in c ? c[k] : (c[k] = gl.getUniformLocation(p, k))) });
    return { p, u };
  }

  private trailTexture() {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TRAIL, 1, 0, gl.RGBA, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
  }

  private target(w: number, h: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  }

  resize(w: number, h: number, dpr: number) {
    const gl = this.gl;
    this.W = this.canvas.width = w;
    this.H = this.canvas.height = h;
    this.dpr = dpr;
    this.R = Math.min(w, h) * 0.46;
    for (const t of [this.scene, ...this.levels]) if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    this.scene = this.target(w, h);
    this.levels = [];
    let lw = w >> 1, lh = h >> 1;
    for (let i = 0; i < 6 && lw > 8 && lh > 8; i++, lw >>= 1, lh >>= 1) this.levels.push(this.target(lw, lh));
  }

  // =========================================================================================
  // Listening: turn each Frame into the form's state.
  // =========================================================================================
  private listen(f: Frame) {
    const dt = f.dt;
    this.t += dt;
    const t = this.t;
    const audible = f.audible ?? (f.idle ? 0 : 1);
    this.audible = approach(this.audible, audible, dt, 0.15, 1.2);
    const pres = f.presence;

    // Intensity, and a "drop": intensity leaping well above where it has been.
    const drumsNow = Math.max(pres?.drums ?? 0, f.drumEvidence ?? 0);
    const lv = f.level;
    const intensityNow = (f.intensity ?? clamp(0.1 + 0.4 * (lv.drums + lv.bass + lv.other + lv.vocals) / 4 + 0.3 * drumsNow)) * audible;
    this.intensity = approach(this.intensity, intensityNow, dt, 0.4, 3);
    this.slowIntensity = approach(this.slowIntensity, this.intensity, dt, 6);
    if (this.intensity > 0.6 && this.intensity - this.slowIntensity > 0.3 && t - this.lastDropAt > 10) this.lastDropAt = t;
    const dropAge = t - this.lastDropAt;
    this.drop = Math.exp(-dropAge * 2.2) * (1 - Math.exp(-dropAge * 30));

    // Drums.
    for (const h of f.hits) {
      if ((h.hit === 'kick' || h.hit === 'tom') && h.v > 0.3) this.kicks.push({ t, v: clamp(0.4 + h.v * 0.6) });
      else if (h.hit === 'snare' && h.v > 0.3) this.snare = Math.max(this.snare, h.v);
      else if (h.hit === 'hat') this.hats.push({ t, a: Math.random() * Math.PI * 2 });
      else if (h.hit === 'cymbal') this.crash = Math.max(this.crash, h.v);
    }
    this.kicks = this.kicks.filter((k) => t - k.t < 1.4).slice(-4);
    this.hats = this.hats.filter((k) => t - k.t < 0.3).slice(-6);
    this.snare *= Math.exp(-dt * 9);
    this.crash *= Math.exp(-dt * 1.4);
    const bands = f.spectrum?.bands;
    let hi = 0;
    if (bands) for (let i = bands.length - 10; i < bands.length; i++) hi += bands[i] / 10;
    this.treble = approach(this.treble, clamp(Math.pow(hi, 1.5) * 1.6 + this.crash * 0.5) * audible, dt, 0.1, 0.6);

    // The beat: four marks lit in turn; the whole form breathes.
    if (f.beat) {
      this.beatAt = t;
      this.beatIdx = (this.beatIdx + 1) % 4;
    }
    this.beatOn = approach(this.beatOn, f.beatLocked ? 1 : 0.35 * drumsNow, dt, 0.5, 2);

    // Bass: the heart.
    for (const n of f.notes) if (n.voice === 'bass') {
      this.heart = Math.max(this.heart, 0.5 + 0.5 * n.v);
      this.bassAt = t;
    }
    this.bassLv = approach(this.bassLv, lv.bass * audible, dt, 0.05, 0.3);
    // Live listening has no bass notes: a sharp rise in the bass counts as one.
    const prevHeart = this.heart;
    this.heart = Math.max(this.heart * Math.exp(-dt * 2.4), this.bassLv * 0.8);
    if (this.heart - prevHeart > 0.12 && t - this.bassAt > 0.18) this.bassAt = t;
    // The record turns while music plays and comes to rest in silence (like the logo).
    this.spin += dt * Math.PI * 2 * 0.3 * this.audible;

    // Guitar or keys? (The same judgement as Cosmos: notes count as guitar unless
    // something says keys; electronic grit is synth, not guitar.)
    this.grit = f.grit ?? this.grit;
    const gritG = clamp((this.grit - 0.08) / 0.15);
    const keysHeard = pres ? clamp(Math.max(pres.keys, pres.synth * 0.6, pres.strings * 0.8) * 4) : 0;
    const guitarHeard = pres ? clamp(pres.guitar * 4) : 0;
    let g = clamp(0.55 + 0.45 * gritG + 0.4 * guitarHeard - keysHeard - (gritG < 0.1 ? 0.25 : 0));
    if (f.layout === 'center') g *= 0.15;
    if (audible > 0.5) this.guitarness = approach(this.guitarness, g, dt, 2.5);
    for (const n of f.notes) {
      if (n.voice !== 'chords' && n.voice !== 'lead') continue;
      if (this.guitarness > 0.5) {
        if (n.voice === 'chords' && t - this.lastChordAt < 0.12) continue;
        this.lastChordAt = t;
        // Each strum comes from a new direction (the golden angle keeps them spread out);
        // a chord fans wide, a single picked note throws a narrow spark.
        this.strumAngle += 2.39996;
        const chord = n.voice === 'chords';
        this.strums.push({ t, a: this.strumAngle, spread: chord ? 1.1 : 0.35, v: chord ? 0.6 + 0.4 * n.v : 0.4 + 0.3 * n.v });
      } else this.notes.push({ t, p: n.p });
    }
    this.strums = this.strums.filter((s) => t - s.t < 1.7).slice(-8);
    this.notes = this.notes.filter((n) => t - n.t < 2.2).slice(-24);

    // Melodies: the voice, and an instrument's line (crisp if it is a synth).
    let sung: number | null = f.voice ? f.voice.p : null;
    for (const n of f.notes) if (n.voice === 'vocals') sung = n.p;
    this.voice.add(t, sung, sung !== null ? Math.max(0.35, f.voice?.level ?? lv.vocals) : 0, 14, dt);
    // Synth (crisp squares) only on clear evidence: recognised synth sound, or an electronic
    // four-on-the-floor beat with real drums. Not a guess from the genre alone, and not
    // when a piano is what's playing.
    const drumsSure = f.drumsSure ?? 1;
    const synthHeard = clamp(((pres?.synth ?? 0) - 0.15) * 3) * (1 - clamp((pres?.keys ?? 0) * 3) * 0.7);
    const synthNow = clamp(Math.max(synthHeard, (f.fourFloor ?? 0) * 0.8 * drumsSure));
    this.synthness = approach(this.synthness, synthNow, dt, 1.5);
    const leadP = sung === null && f.melody ? f.melody.p : null;
    this.lead.add(t, leadP, leadP !== null ? Math.max(0.35, f.melody?.level ?? lv.other) : 0, this.synthness > 0.5 ? 0 : 10, dt);

    // How present each part is (0..1), which fades it in and out.
    const P = this.pres;
    P[SLOT.bass] = approach(P[SLOT.bass], clamp(this.bassLv * 2.5), dt, 0.2, 1.5);
    P[SLOT.voice] = approach(P[SLOT.voice], this.voice.now() ? 1 : 0, dt, 0.2, 1.5);
    P[SLOT.lead] = approach(P[SLOT.lead], this.lead.now() ? 1 : 0, dt, 0.2, 1.5);
    P[SLOT.guitar] = approach(P[SLOT.guitar], this.strums.length ? 1 : 0, dt, 0.15, 1.2);
    P[SLOT.keys] = approach(P[SLOT.keys], this.notes.length ? 1 : 0, dt, 0.15, 1.2);
    const tonal = f.tonal ?? clamp(((lv.other + lv.vocals) / 2) * (1 - lv.drums * 0.6));
    const padNow = clamp(Math.max(tonal * (0.5 + (f.swell ?? 0)), pres ? Math.max(pres.strings, pres.synth * 0.5) : 0) * 1.4) * audible;
    P[SLOT.pad] = approach(P[SLOT.pad], padNow, dt, 0.6, 2.5);
    P[SLOT.drums] = approach(P[SLOT.drums], clamp(drumsNow * 1.5 + (this.kicks.length ? 0.5 : 0)) * audible, dt, 0.2, 2);
    P[SLOT.cymbals] = this.treble;

    // Palette: the strongest pitch class sets the hue (round the circle of fifths, in a
    // cohesive blue → violet → magenta range); intensity warms it.
    const chroma = f.spectrum?.chroma;
    let target = 250 + this.intensity * 40;
    if (chroma && audible > 0.5) {
      let best = 0;
      for (let i = 1; i < 12; i++) if (chroma[i] > chroma[best]) best = i;
      if (chroma[best] > 0.5) target = 205 + (((best * 7) % 12) / 11) * 100 + this.intensity * 25;
    }
    const dh = ((target - this.hue + 540) % 360) - 180;
    this.hue = (this.hue + dh * (1 - Math.exp(-dt * 0.8)) + 360) % 360;

    // Energy: loud, dense music, or a dance beat with real drums.
    const energyNow = Math.max(this.intensity, (f.fourFloor ?? 0) * (f.drumsSure ?? 1)) * audible;
    this.energy = approach(this.energy, energyNow, dt, 0.4, 2.5);
    // With energy, the palette steps a little on every beat, so colour dances with the music.
    if (f.beat && this.energy > 0.5) this.hue = (this.hue + (this.beatIdx % 2 ? 1 : -1) * 14 * this.energy + 360) % 360;

    const kickSurge = this.kicks.reduce((m, k) => m + Math.exp(-(t - k.t) * 6) * 0.05, 0);
    this.travel += dt * (0.015 + 0.08 * this.intensity + 0.2 * this.drop + kickSurge);
  }

  // =========================================================================================
  // Drawing
  // =========================================================================================
  private orbitVoice = (tt: number) => -Math.PI / 2 + tt * 1.05;
  private orbitLead = (tt: number) => Math.PI / 2 - tt * 0.8;

  private fillTrail(line: Line, data: Float32Array, span: number, orbit: (t: number) => number, r0: number, rs: number) {
    const s = line.samples;
    let j = 0;
    for (let k = 0; k < TRAIL; k++) {
      const tt = this.t - span * (1 - k / (TRAIL - 1)), o = k * 4;
      while (j < s.length - 1 && s[j + 1].t <= tt) j++;
      const a = s[j];
      if (!a || a.t > tt + 0.05 || a.lv <= 0 || (j === s.length - 1 && tt - a.t > 0.1)) {
        data[o + 3] = 0;
        continue;
      }
      data[o] = orbit(tt);
      data[o + 1] = line.radius(a.p, r0, rs);
      data[o + 2] = clamp(a.lv);
      data[o + 3] = 1;
    }
  }

  draw(f: Frame) {
    this.listen(f);
    const gl = this.gl, t = this.t, W = this.W, H = this.H, R = this.R;
    const P = this.pres;
    const lean = (((this.hue - 250 + 540) % 360) - 180) * 0.12;
    const sat = 0.7 + 0.3 * this.audible;
    const cols = VARIANT.map(([h, s, l, follows]) => linear(hsl(follows ? this.hue + h : h + lean, s * sat, l)));
    // The lead line: the synth's teal, or a soft lilac for any other instrument
    // (the piano's rose when it is the piano's melody).
    const other = this.guitarness < 0.5 && P[SLOT.keys] > 0.3 ? cols[SLOT.keys] : linear(hsl(INSTRUMENT_LEAD[0] + lean, INSTRUMENT_LEAD[1] * sat, INSTRUMENT_LEAD[2]));
    cols[SLOT.lead] = cols[SLOT.lead].map((c, i) => c * this.synthness + other[i] * (1 - this.synthness));

    const kickU = new Float32Array(16).fill(-1);
    this.kicks.forEach((k, i) => { kickU[i * 4] = t - k.t; kickU[i * 4 + 1] = k.v; });
    const hatU = new Float32Array(24).fill(9);
    this.hats.forEach((h, i) => { hatU[i * 4] = h.a; hatU[i * 4 + 1] = t - h.t; });
    const strumU = new Float32Array(32).fill(-1);
    this.strums.forEach((s, i) => { strumU.set([s.a, t - s.t, s.spread, s.v * Math.max(0.3, P[SLOT.guitar])], i * 4); });
    const noteU = new Float32Array(96);
    this.notes.forEach((n, i) => {
      const p = Math.round(n.p);
      noteU[i * 4] = -Math.PI / 2 + ((((p % 12) + 12) % 12) / 12) * Math.PI * 2;
      noteU[i * 4 + 1] = clamp(0.8 + (Math.floor(p / 12) - 5) * 0.045, 0.7, 0.9);
      noteU[i * 4 + 2] = t - n.t;
      noteU[i * 4 + 3] = 1;
    });
    this.fillTrail(this.voice, this.voiceData, VOICE_SPAN, this.orbitVoice, 0.34, 0.2);
    this.fillTrail(this.lead, this.leadData, LEAD_SPAN, this.orbitLead, 0.44, 0.2);
    gl.bindTexture(gl.TEXTURE_2D, this.voiceTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TRAIL, 1, gl.RGBA, gl.FLOAT, this.voiceData);
    gl.bindTexture(gl.TEXTURE_2D, this.leadTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TRAIL, 1, gl.RGBA, gl.FLOAT, this.leadData);

    // ---- motes ----
    const sc = [(2 * R) / W, (2 * R) / H];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fb);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const { p, u } = this.points;
    gl.useProgram(p);
    gl.bindVertexArray(this.vao);
    gl.uniform2fv(u.uScale, sc);
    gl.uniform1f(u.uTime, t);
    gl.uniform1f(u.uDPR, this.dpr);
    gl.uniform1f(u.uTravel, this.travel);
    gl.uniform1f(u.uIntensity, this.intensity);
    gl.uniform3fv(u['uCol[0]'], cols.flat());
    gl.uniform1fv(u['uPres[0]'], P);
    gl.uniform1f(u.uHeart, this.heart * Math.max(0.3, P[SLOT.bass]));
    gl.uniform1f(u.uSnare, this.snare);
    gl.uniform1f(u.uCrash, this.crash);
    gl.uniform1f(u.uTreble, this.treble);
    gl.uniform1f(u.uBeatAge, t - this.beatAt);
    gl.uniform1f(u.uBeatIdx, this.beatIdx);
    gl.uniform1f(u.uBeatOn, this.beatOn);
    gl.uniform1f(u.uTension, 0);
    gl.uniform1f(u.uDrop, this.drop);
    gl.uniform1f(u.uEnergy, this.energy);
    gl.uniform1f(u.uLeadShape, this.synthness > 0.5 ? 1 : 0);
    gl.uniform4fv(u['uKick[0]'], kickU);
    gl.uniform4fv(u['uHat[0]'], hatU);
    gl.uniform4fv(u['uStrum[0]'], strumU);
    gl.uniform1f(u.uSpin, this.spin);
    gl.uniform1f(u.uBassAge, t - this.bassAt);
    gl.uniform4fv(u['uNote[0]'], noteU);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.voiceTex);
    gl.uniform1i(u.uVoice, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.leadTex);
    gl.uniform1i(u.uSynth, 1);
    gl.drawArrays(gl.POINTS, 0, this.total);
    gl.disable(gl.BLEND);

    // ---- bloom ----
    let src = this.scene;
    gl.useProgram(this.down.p);
    gl.activeTexture(gl.TEXTURE0);
    this.levels.forEach((lv, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, lv.fb);
      gl.viewport(0, 0, lv.w, lv.h);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform1i(this.down.u.src, 0);
      gl.uniform2f(this.down.u.texel, 1 / src.w, 1 / src.h);
      gl.uniform1f(this.down.u.prefilter, i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = lv;
    });
    gl.useProgram(this.up.p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.levels.length - 1; i > 0; i--) {
      const from = this.levels[i], to = this.levels[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform1i(this.up.u.src, 0);
      gl.uniform2f(this.up.u.texel, 0.5 / from.w, 0.5 / from.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);

    // ---- composite ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    const F = this.final;
    gl.useProgram(F.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    gl.uniform1i(F.u.scene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.levels[0].tex);
    gl.uniform1i(F.u.bloom, 1);
    gl.uniform2f(F.u.res, W, H);
    gl.uniform2fv(F.u.uScale, sc);
    gl.uniform3fv(F.u.uBg, linear(hsl(this.hue, 50, 4.5)));
    gl.uniform3fv(F.u.uHeartCol, cols[SLOT.bass]);
    const beatGlow = Math.exp(-(t - this.beatAt) * 8) * this.beatOn * this.energy * 0.35;
    gl.uniform1f(F.u.uHeartGlow, (0.05 + 0.5 * this.heart * P[SLOT.bass] + 0.04 * P[SLOT.bass] + beatGlow) * (0.4 + 0.6 * this.audible));
    gl.uniform1f(F.u.uFlash, 0.9 * Math.exp(-(t - this.lastDropAt) * 6));
    gl.uniform1f(F.u.uTime, t);
    gl.uniform1f(F.u.uTension, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** For the debug recorder. */
  debugState() {
    const out: Record<string, number> = {
      intensity: this.intensity,
      hue: this.hue,
      heart: this.heart,
      synthness: this.synthness,
      guitarness: this.guitarness,
      treble: this.treble,
      drop: this.drop,
    };
    for (const k of Object.keys(SLOT) as (keyof typeof SLOT)[]) out[`presence_${k}`] = this.pres[SLOT[k]];
    return out;
  }
}
