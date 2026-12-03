// GPU shaders for the Form scene (see form.ts). The vertex shader places every mote
// procedurally from its index: no per-mote data is sent from the CPU, only the song's
// state as uniforms (and the two melody trails as small textures).

export const vertexShader = (defines: string) => `#version 300 es
precision highp float; precision highp int;
${defines}
uniform vec2 uScale;           // form units (1 = the form's radius) -> clip space
uniform float uTime, uDPR, uTravel, uIntensity;
uniform vec3 uCol[8];          // linear colours: bass voice guitar keys drums pad synth cymbals
uniform float uPres[8];
uniform float uHeart, uSnare, uCrash, uTreble, uBeatAge, uBeatIdx, uBeatOn, uTension, uDrop;
uniform float uEnergy;         // 0..1 how hard the music hits: punch scales with it
uniform vec4 uKick[4];         // age, strength
uniform vec4 uHat[6];          // angle, age
uniform float uSpin, uBassAge;  // the record: its turn, the last bass note's age
uniform vec4 uStrum[8];        // guitar strums: angle, age, spread, strength (age < 0 = none)
uniform vec4 uNote[24];        // angle, radius, age, alive (oldest first)
uniform sampler2D uVoice, uSynth; // 256 samples along the trail: angle, radius, loudness, alive
uniform float uLeadShape;      // the second melody line: 1 = synth (crisp squares), 0 = an instrument (soft)
out vec3 vCol; out float vShape;

uint hashu(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float rnd(int id, int k) { return float(hashu(uint(id) * 7u + uint(k) * 0x9e3779b9u + 1u)) / 4294967295.0; }
float gauss(int id, int k) { return sqrt(-2.0 * log(max(1e-6, rnd(id, k)))) * cos(6.2831853 * rnd(id, k + 1)); }
const float TAU = 6.2831853;
vec2 polar(float a, float r) { return vec2(cos(a), sin(a)) * r; }
float easeOut(float x) { x = clamp(x, 0.0, 1.0); return 1.0 - pow(1.0 - x, 3.0); }

// The kick's waves: an outward push at radius r. They pass through every part.
float pushAt(float r) {
  float p = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uKick[i].x;
    if (age < 0.0 || age > 1.4) continue;
    float front = 0.15 + 1.15 * easeOut(age / 1.1);
    p += exp(-pow(r - front, 2.0) / 0.003) * exp(-age * 2.4) * (0.04 + 0.08 * uEnergy) * uKick[i].y;
  }
  return p;
}

void emit(vec2 p, float size, vec3 col, float shape) {
  // The whole form breathes on the beat, contracts in a build and bursts on the drop.
  float breathe = 1.0 + (0.015 + 0.05 * uEnergy) * exp(-uBeatAge * 7.0) * uBeatOn;
  float scale = (1.0 - 0.32 * uTension) * breathe * (1.0 + 0.22 * uDrop);
  gl_Position = vec4(p * scale * uScale * vec2(1.0, -1.0), 0.0, 1.0);
  gl_PointSize = max(1.0, size * uDPR);
  vCol = col / max(1.0, size * size * 0.35);   // bigger motes are dimmer per pixel
  vShape = shape;
}
void hide() { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 0.0; vCol = vec3(0); vShape = 0.0; }

vec4 trail(sampler2D tex, float u) {
  float fi = clamp(u, 0.0, 1.0) * 255.0;
  int i0 = int(floor(fi));
  vec4 a = texelFetch(tex, ivec2(i0, 0), 0), b = texelFetch(tex, ivec2(min(i0 + 1, 255), 0), 0);
  if (a.w < 0.5 || b.w < 0.5) return vec4(0);
  return vec4(mix(a.xyz, b.xyz, fract(fi)), 1.0);
}

void main() {
  int id = gl_VertexID;
  float h = rnd(id, 0), h2 = rnd(id, 1), h3 = rnd(id, 2);

  if (id < DUST_0 + DUST_N) {
    // DUST: the space the form floats in. Drifts toward you; faster when the music is intense.
    float z = fract(h3 - uTravel);
    vec2 xy = (vec2(h, h2) - 0.5) * 7.0;
    vec2 p = xy / (0.15 + z * 2.6);
    float r = length(p);
    p *= 1.0 + pushAt(r) * 0.6 / max(r, 0.05);
    float fade = smoothstep(0.0, 0.15, z) * smoothstep(1.0, 0.6, z);
    vec3 c = mix(uCol[5], vec3(0.6, 0.65, 0.9), 0.5) * (0.05 + 0.14 * uIntensity) * fade * (0.4 + h * 0.6);
    emit(p, 1.0 + 2.2 * (1.0 - z), c, 0.0);
    return;
  }
  if (id < HEART_0 + HEART_N) {
    // THE RECORD (bass): the musicd mark ("Veil"), alive. A dark record drawn only with
    // light: two soft sweeps where its grooves catch the light, and a fine ring of colour
    // as its label. The whole record turns while music plays (light and all) and rests in
    // its still position in silence. The bass brightens the ring, and each bass note sends
    // a ripple of light out across the record. Brand colours, whatever the palette.
    int i = id - HEART_0;
    const float RR = 0.2;                               // the record's radius (form units)
    const vec3 CYAN = vec3(0.27, 0.80, 1.0), INDIGO = vec3(0.20, 0.15, 1.0), ROSE = vec3(0.89, 0.27, 0.49), GOLD = vec3(0.92, 0.62, 0.19);
    const vec3 LINE = vec3(0.58, 0.64, 1.0);
    const float LIGHT_AT = -0.698;                      // -40 degrees, as in the logo
    float bass = uHeart;
    float rot = uSpin;
    if (h3 < 0.3) {
      // The label: a fine ring of colour, its colours running across it like the logo's.
      float a = h * TAU;
      float k = clamp((cos(a) + sin(a)) / 2.83 + 0.5, 0.0, 1.0);
      vec3 c = k < 0.4 ? mix(CYAN, INDIGO, k / 0.4) : k < 0.75 ? mix(INDIGO, ROSE, (k - 0.4) / 0.35) : mix(ROSE, GOLD, (k - 0.75) / 0.25);
      float r = RR * 0.31 + 0.0012 * gauss(id, 4);
      vec2 p = polar(a + rot, r);
      emit(p * (1.0 + pushAt(r) * 2.0), 1.0, c * (0.018 + 0.04 * bass), 0.0);
      return;
    }
    // The record: motes spread over the disc, lit only where the light falls (two soft
    // sweeps, opposite each other), so the record shows as light and shade, no lines.
    float u = 0.4 + 0.57 * sqrt(h2);
    float rim = h3 > 0.94 ? 1.0 : 0.0;
    if (rim > 0.5) u = 0.995;
    float a = h * TAU;
    float d = atan(sin(2.0 * (a - LIGHT_AT)), cos(2.0 * (a - LIGHT_AT))) * 0.5;  // to the nearer sweep
    float light = exp(-d * d / (2.0 * 0.32 * 0.32));
    float front = 0.4 + (1.0 - exp(-uBassAge * 3.5)) * 0.65;
    float ripple = exp(-pow((u - front) / 0.06, 2.0)) * exp(-uBassAge * 1.8);
    vec2 p = polar(a + rot, u * RR + 0.0006 * gauss(id, 4));
    float lum = rim > 0.5 ? 0.02 : 0.004 + 0.075 * light * (0.6 + 0.4 * u);
    vec3 c = mix(LINE, CYAN, ripple * 0.5) * (lum * (1.0 + 0.6 * bass) + 0.08 * ripple * (0.3 + bass));
    emit(p * (1.0 + pushAt(u * RR) * 2.0), 1.0, c, 0.0);
    return;
  }
  if (id < VOICE_0 + VOICE_N) {
    // VOICE: the brightest stream, flowing round the heart; distance from the centre = pitch.
    int i = id - VOICE_0;
    float sel = h3;
    if (sel < 0.07) {                                   // the singing point
      vec4 hd = trail(uVoice, 1.0);
      if (hd.w < 0.5) { hide(); return; }
      float rr = hd.y + pushAt(hd.y);
      vec2 p = polar(hd.x, rr) + vec2(gauss(id, 4), gauss(id, 6)) * (0.006 + 0.01 * hd.z);
      emit(p, 1.4, mix(uCol[1], vec3(1.0, 0.95, 0.85), 0.15) * (0.4 + 1.0 * hd.z) * 0.35, 0.0);
      return;
    }
    float u = pow(h, 0.55);
    vec4 s = trail(uVoice, u);
    if (s.w < 0.5) { hide(); return; }
    float g = gauss(id, 4);
    float w = (0.0025 + 0.0095 * s.z * u) * (1.0 + 0.18 * sin(uTime * 34.5));
    float rr = s.y + g * w;
    float core = exp(-g * g * 1.5);
    emit(polar(s.x, rr + pushAt(rr)), 1.1 + 0.9 * h2, mix(uCol[1], vec3(1.0, 0.95, 0.85), 0.1 * core) * (0.15 + 1.6 * s.z) * u * u * (0.35 + 0.65 * core), 0.0);
    return;
  }
  if (id < SYNTH_0 + SYNTH_N) {
    // LEAD: an instrument's melody. A synth is crisp (square motes, evenly spaced, stepped
    // pitch); another instrument (a flute, a lead guitar) is a soft stream like the voice.
    int i = id - SYNTH_0;
    float u = mix(pow(h, 0.55), (floor(h * 260.0) + 0.5) / 260.0, uLeadShape);
    vec4 s = trail(uSynth, u);
    if (s.w < 0.5) { hide(); return; }
    float rr = s.y + mix(gauss(id, 4) * (0.002 + 0.006 * s.z * u), 0.0015 * (h2 - 0.5), uLeadShape);
    emit(polar(s.x, rr + pushAt(rr)), mix(1.2, 2.6, uLeadShape), uCol[6] * (0.3 + 1.2 * s.z) * u * u * mix(0.7, 0.45, uLeadShape), uLeadShape);
    return;
  }
  if (id < PETAL_0 + PETAL_N) {
    // GUITAR: each strum throws a solid sweep of warm light off the heart's surface,
    // fanning out across an arc and fading as it drifts outward.
    int i = id - PETAL_0, k = i / (PETAL_N / 8);
    vec4 st = uStrum[k];
    float delay = h * 0.08;                             // the sweep crosses the arc
    float age = st.y - delay;
    if (st.y < 0.0 || age < 0.0 || age > 1.6) { hide(); return; }
    float ang = st.x + (h - 0.5) * st.z + gauss(id, 4) * 0.03;
    float speed = 0.5 + 0.5 * h2;
    float travel = (1.0 - exp(-age * 3.2)) * 0.42 * speed;
    float r = 0.22 + travel;
    ang += travel * 0.5 * (h3 - 0.5);                  // drift apart a little as they fly
    float f = exp(-age * 2.6) * smoothstep(0.0, 0.04, age);
    emit(polar(ang, r + pushAt(r)), 1.1 + 0.8 * h3, mix(uCol[2], vec3(1.0, 0.92, 0.8), 0.35 * exp(-age * 8.0)) * f * st.w * 0.9, 0.0);
    return;
  }
  if (id < NOTE_0 + NOTE_N) {
    // PIANO: each note lights its place on a ring laid out like a clock of the 12 notes.
    int i = id - NOTE_0, k = i / 400;
    vec4 n = uNote[k];
    if (n.w < 0.5) { hide(); return; }
    float age = n.z, fresh = exp(-age * 5.0), f = exp(-age * 1.3);
    float rr = n.y + pushAt(n.y);
    vec2 c = polar(n.x, rr);
    vec2 radial = polar(n.x, 1.0), tangent = vec2(-radial.y, radial.x);
    if (h3 < 0.35) {
      // the note's bright point
      vec2 off = vec2(gauss(id, 4), gauss(id, 6)) * (0.003 + 0.004 * fresh);
      emit(c + off, 1.2, mix(uCol[3], vec3(1.0, 0.93, 0.95), 0.25 * fresh) * f * (0.6 + 1.6 * fresh) * 0.55, 0.0);
      return;
    }
    // four rays, long when struck, shrinking as the note rings out
    int arm = int(h2 * 4.0);
    vec2 dir = arm == 0 ? radial : arm == 1 ? -radial : arm == 2 ? tangent : -tangent;
    float along = h * h * (0.012 + 0.05 * fresh);
    emit(c + dir * along + tangent * 0.0008 * gauss(id, 5), 1.0, uCol[3] * f * (1.0 - h) * (0.3 + 1.2 * fresh) * 0.45, 0.0);
    return;
  }
  if (id < LINK_0 + LINK_N) {
    // PIANO: consecutive notes joined, so a chord draws its own shape.
    int i = id - LINK_0, k = i / 300;
    if (k == 0) { hide(); return; }
    vec4 a = uNote[k - 1], b = uNote[k];
    if (a.w < 0.5 || b.w < 0.5 || a.z - b.z > 0.8) { hide(); return; }
    vec2 p = mix(polar(a.x, a.y + pushAt(a.y)), polar(b.x, b.y + pushAt(b.y)), h) + vec2(gauss(id, 4), gauss(id, 6)) * 0.0012;
    emit(p, 1.0, uCol[3] * exp(-b.z * 1.4) * 0.22, 0.0);
    return;
  }
  if (id < RIM_0 + RIM_N) {
    // RIM: treble lives here. Cymbals = a shimmering halo (a crash blows it outward),
    // hi-hats = sparks, snare = the rim cracks outward, each beat brightens it softly.
    int i = id - RIM_0;
    float a = h * TAU + uTime * 0.02;
    float r = 0.93 + 0.006 * gauss(id, 4);
    float twinkle = 0.5 + 0.5 * sin(uTime * (6.0 + h2 * 22.0) + h3 * TAU);
    float lum = uTreble * (0.14 + 0.14 * uEnergy) * twinkle * twinkle;
    r += uCrash * 0.28 * h2 * h2;                       // blown outward by a crash
    lum += uCrash * 0.7 * (1.0 - h2);
    r += uSnare * 0.07 * pow(h3, 3.0);                  // the snare cracks the rim outward
    lum += uSnare * (0.3 + 0.4 * uEnergy);
    lum += exp(-uBeatAge * 6.0) * uBeatOn * (0.035 + 0.12 * uEnergy);
    for (int k = 0; k < 6; k++) {                       // hi-hat sparks
      float d = atan(sin(a - uHat[k].x), cos(a - uHat[k].x));
      lum += exp(-uHat[k].y * 16.0) * exp(-d * d / 0.0008) * 2.5;
    }
    lum += 0.006;
    emit(polar(a, r + pushAt(r)), 1.1, mix(uCol[7], uCol[4], h2) * lum, 0.0);
    return;
  }
  if (id < PAD_0 + PAD_N) {
    // STRINGS / PADS / CHOIR: a slow veil flowing between the voice and the piano ring.
    int i = id - PAD_0;
    float pres = uPres[5];
    if (pres < 0.01) { hide(); return; }
    float dir = h2 > 0.5 ? 1.0 : -1.0;
    float a = h * TAU + uTime * 0.035 * dir;
    float r = 0.68 + 0.03 * sin(a * 2.0 + uTime * 0.25 + h2 * 3.0) + 0.022 * gauss(id, 4);
    float n = 0.65 + 0.35 * sin(a * 3.0 - uTime * 0.4 + r * 20.0);
    emit(polar(a, r + pushAt(r)), 2.5 + 3.0 * h3, uCol[5] * pres * n * 0.3, 0.0);
    return;
  }
  // KICK: the wave itself, a ring leaving the heart.
  int i = id - KICK_0, k = i / 3000;
  float age = uKick[k].x;
  if (age < 0.0 || age > 1.4) { hide(); return; }
  float front = 0.15 + 1.15 * easeOut(age / 1.1);
  // Born faint at the heart and lit as it travels, so the heart never wears a ring.
  float born = smoothstep(0.06, 0.3, age);
  emit(polar(h * TAU, front + 0.004 * gauss(id, 4)), 1.3, mix(uCol[0], uCol[4], 0.35) * exp(-age * 2.4) * uKick[k].y * (0.3 + 0.8 * uEnergy) * born, 0.0);
}`;

export const pointFragment = `#version 300 es
precision highp float;
in vec3 vCol; in float vShape; out vec4 o;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float m = vShape > 0.5 ? step(max(abs(d.x), abs(d.y)), 0.75) : exp(-dot(d, d) * 3.5);
  o = vec4(vCol * m, 1.0);
}`;

export const quadVertex = `#version 300 es
out vec2 uv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

/** Dual-filter (Kawase) bloom: downsample… */
export const bloomDown = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D src; uniform vec2 texel; uniform float prefilter;
void main() {
  vec3 c = texture(src, uv).rgb * 4.0;
  c += texture(src, uv + vec2(-1, -1) * texel).rgb + texture(src, uv + vec2(1, -1) * texel).rgb;
  c += texture(src, uv + vec2(-1, 1) * texel).rgb + texture(src, uv + vec2(1, 1) * texel).rgb;
  c /= 8.0;
  if (prefilter > 0.5) c = max(c - 0.02, 0.0);
  o = vec4(c, 1.0);
}`;

/** …then upsample and add. */
export const bloomUp = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D src; uniform vec2 texel;
void main() {
  vec3 c = vec3(0);
  c += texture(src, uv + vec2(-2, 0) * texel).rgb + texture(src, uv + vec2(2, 0) * texel).rgb;
  c += texture(src, uv + vec2(0, -2) * texel).rgb + texture(src, uv + vec2(0, 2) * texel).rgb;
  c += (texture(src, uv + vec2(-1, -1) * texel).rgb + texture(src, uv + vec2(1, -1) * texel).rgb
      + texture(src, uv + vec2(-1, 1) * texel).rgb + texture(src, uv + vec2(1, 1) * texel).rgb) * 2.0;
  o = vec4(c / 12.0, 1.0);
}`;

/** Background, heart glow, motes and bloom together; tone-mapped, vignetted, with a little grain. */
export const composite = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D scene, bloom; uniform vec2 res, uScale; uniform vec3 uBg, uHeartCol; uniform float uHeartGlow, uFlash, uTime, uTension;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 q = (uv * 2.0 - 1.0) / uScale;                // form units
  float r = length(q);
  vec3 c = uBg * (0.9 - 0.5 * smoothstep(0.0, 2.2, r));
  float rr = r / (1.0 - 0.32 * uTension);
  c += uHeartCol * uHeartGlow * exp(-rr * rr / 0.5) * 0.25;
  c += vec3(0.27, 0.8, 1.0) * uHeartGlow * exp(-pow(rr - 0.2, 2.0) / 0.004) * 0.12;
  c += texture(scene, uv).rgb + texture(bloom, uv).rgb * 1.15;
  // The record's holographic sheen: a fixed diagonal band of colour across the disc.
  float disc = 1.0 - smoothstep(0.19, 0.2, r);
  float band = dot(q, normalize(vec2(1.0, 0.45)));
  vec3 holo = mix(vec3(1.0, 0.48, 0.85), vec3(0.56, 0.91, 1.0), smoothstep(-0.05, 0.05, band));
  c += holo * disc * exp(-band * band / 0.004) * 0.05 * (0.5 + uHeartGlow);
  c += vec3(1.0, 0.95, 0.9) * uFlash * exp(-r * r * 0.6);
  c = aces(c * 1.1);
  c *= 1.0 - 0.35 * smoothstep(0.6, 1.6, length(uv - 0.5) * 1.6);
  c = pow(c, vec3(1.0 / 2.2));
  c += (hash(uv * res + uTime) - 0.5) / 255.0 * 2.0;
  o = vec4(c, 1.0);
}`;
