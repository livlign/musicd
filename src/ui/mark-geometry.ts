// The musicd mark ("Veil"): a record drawn only with light and shade. A dark disc,
// two soft sweeps of light across it where its grooves would catch the light, and a
// fine ring of colour as the label. No grooves are drawn and nothing is literal.
// At small sizes (favicons) the soft light would vanish, so the simple form shows
// one band of bolder rings in the light and a solid label of colour.
//
// The whole record turns as one (ui/mark.ts): the light is part of it, so you see
// it go round.
//
// Used by the live logo on the page (ui/mark.ts) and by scripts/build-logo.mjs,
// which writes the static logo files, so keep this file free of imports and DOM
// access. Design review: design/logo/classic-lp-refined.html (L4).
//
// Coordinates: the record is centred on 0,0 with radius 97; the drawing is meant
// for a viewBox of -110 -110 220 220.

export const COLOR = {
  space: '#030308',
  disc: '#0b0c19',
  line: '#c9d2ff',
  hole: '#f3f4fa',
  cyan: '#8fe8ff',
  indigo: '#7b6cff',
  rose: '#f28dba',
  gold: '#f6cf7a',
} as const;

export const VIEWBOX = '-110 -110 220 220';
/** Radius of the record. */
export const R = 97;
/** Where the light falls (degrees, 0 = right, clockwise), and the second sweep opposite. */
export const LIGHT_AT = -40;

const f = (x: number) => (Math.round(x * 100) / 100).toString();
const P = (r: number, deg: number) => `${f(r * Math.cos((deg * Math.PI) / 180))} ${f(r * Math.sin((deg * Math.PI) / 180))}`;

/** Two opposite wedges of light, `half` degrees either side of LIGHT_AT, blurred by `soft`. */
function lightMask(id: string, half: number, soft: number): string {
  const wedge = (c: number) => `<path d="M0 0 L${P(130, c - half)} A130 130 0 0 1 ${P(130, c + half)} Z" fill="#fff"/>`;
  return `<filter id="${id}mf" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${soft}"/></filter>
    <mask id="${id}m" maskUnits="userSpaceOnUse" x="-110" y="-110" width="220" height="220"><g filter="url(#${id}mf)">${wedge(LIGHT_AT)}${wedge(LIGHT_AT + 180)}</g></mask>`;
}

export interface MarkOptions {
  /** The simple form (favicon sizes). */
  small?: boolean;
}

/**
 * The mark as SVG content (no <svg> wrapper). Parts the live logo animates carry
 * classes: `mk-disc` (the whole record: turns) and `mk-glow` (the label's glow).
 */
export function markContent(id: string, { small = false }: MarkOptions = {}): string {
  const colours = `<linearGradient id="${id}lab" gradientUnits="userSpaceOnUse" x1="-40" y1="-40" x2="40" y2="40">
      <stop offset="0" stop-color="${COLOR.cyan}"/><stop offset=".4" stop-color="${COLOR.indigo}"/><stop offset=".75" stop-color="${COLOR.rose}"/><stop offset="1" stop-color="${COLOR.gold}"/></linearGradient>
    <filter id="${id}soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>`;
  if (small) {
    let rings = '';
    for (let r = 52; r <= 88; r += 12) rings += `<circle r="${r}" fill="none" stroke="${COLOR.line}" stroke-opacity=".9" stroke-width="4.5"/>`;
    return `<defs>${colours}${lightMask(id, 24, 6)}</defs>
  <g class="mk-disc"><circle r="${R}" fill="${COLOR.disc}"/><g mask="url(#${id}m)">${rings}</g></g>
  <circle r="${R}" fill="none" stroke="${COLOR.line}" stroke-opacity=".5" stroke-width="3"/>
  <circle r="36" fill="url(#${id}lab)"/><circle r="9" fill="${COLOR.hole}"/>`;
  }
  return `<defs>${colours}${lightMask(id, 18, 14)}
    <radialGradient id="${id}veil" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${R}">
      <stop offset=".38" stop-color="${COLOR.line}" stop-opacity="0"/><stop offset=".42" stop-color="${COLOR.line}" stop-opacity=".55"/>
      <stop offset=".97" stop-color="${COLOR.line}" stop-opacity=".35"/><stop offset="1" stop-color="${COLOR.line}" stop-opacity="0"/></radialGradient></defs>
  <g class="mk-disc">
    <circle r="${R}" fill="${COLOR.disc}"/>
    <circle r="${R}" fill="url(#${id}veil)" mask="url(#${id}m)"/>
    <circle r="30" fill="none" stroke="url(#${id}lab)" stroke-width="1"/>
  </g>
  <circle class="mk-glow" r="32" fill="none" stroke="url(#${id}lab)" stroke-width="6" opacity=".1" filter="url(#${id}soft)"/>
  <circle r="${R}" fill="none" stroke="${COLOR.line}" stroke-opacity=".28" stroke-width=".7"/>
  <circle r="2.4" fill="${COLOR.hole}"/>`;
}
