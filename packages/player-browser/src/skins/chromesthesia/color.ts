/**
 * Chromesthesia's colour maths. Light is mixed in linear RGB, in the shaders and here, and encoded to sRGB once at the
 * end, so overlapping lights add up the way light does instead of turning chalky.
 */

/** A colour in linear RGB, each channel 0..1. */
export type LinearColor = readonly [r: number, g: number, b: number];

/**
 * The colours of sound, low to high: a bass note glows coral, the middle runs through rose and violet, and the highest
 * band is a pale aqua. Everything the music lights takes its colour from here, by the band it answers to.
 */
export const SPECTRUM_STOPS: readonly (readonly [at: number, color: LinearColor])[] = [
  [0, [1, 0.3, 0.09]],
  [0.22, [1, 0.16, 0.34]],
  [0.45, [0.42, 0.2, 1]],
  [0.7, [0.06, 0.4, 1]],
  [1, [0.1, 0.95, 0.72]],
];

/** The spectrum's colour at `position` (0 the lowest band, 1 the highest; clamped), in linear RGB. */
export function spectrumColor(position: number): LinearColor {
  const at = Number.isFinite(position) ? Math.max(0, Math.min(1, position)) : 0;
  for (let index = 1; index < SPECTRUM_STOPS.length; index += 1) {
    const [end, to] = SPECTRUM_STOPS[index]!;
    if (at > end) continue;
    const [start, from] = SPECTRUM_STOPS[index - 1]!;
    const t = (at - start) / (end - start);
    // Eased between the stops, as the shaders ease it, so no stop shows as a crease in a gradient.
    const eased = t * t * (3 - 2 * t);
    return [
      from[0] + (to[0] - from[0]) * eased,
      from[1] + (to[1] - from[1]) * eased,
      from[2] + (to[2] - from[2]) * eased,
    ];
  }
  return SPECTRUM_STOPS[SPECTRUM_STOPS.length - 1]![1];
}

/** One linear channel (0..1) encoded to an sRGB byte. */
export function encodeChannel(linear: number): number {
  const clamped = Math.max(0, Math.min(1, linear));
  const encoded = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}

/** One sRGB byte decoded to a linear channel (0..1). */
export function decodeChannel(byte: number): number {
  const encoded = Math.max(0, Math.min(255, byte)) / 255;
  return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
}

/** A linear colour as `0xRRGGBB`. */
export function linearToHex([r, g, b]: LinearColor): number {
  return (encodeChannel(r) << 16) | (encodeChannel(g) << 8) | encodeChannel(b);
}

/** `0xRRGGBB` as a linear colour. */
export function hexToLinear(color: number): LinearColor {
  return [decodeChannel((color >> 16) & 0xff), decodeChannel((color >> 8) & 0xff), decodeChannel(color & 0xff)];
}

/** `from` mixed toward `to` by `amount` (0..1) in linear light, both `0xRRGGBB`. */
export function mixLight(from: number, to: number, amount: number): number {
  const t = Math.max(0, Math.min(1, amount));
  if (t === 0) return from;
  if (t === 1) return to;
  const a = hexToLinear(from);
  const b = hexToLinear(to);
  return linearToHex([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
}

/** Steps {@link spectrumHex} is cached in: finer than an eye tells apart, coarse enough to key gradients on. */
const HEX_STEPS = 64;
const HEX_CACHE: (number | undefined)[] = [];

/**
 * The spectrum's colour at `position` as `0xRRGGBB`, lifted toward white by `lift` (0..1) for text and hairlines, which
 * need more light than a glow of the same hue.
 */
export function spectrumHex(position: number, lift = 0): number {
  const step = Math.round(Math.max(0, Math.min(1, Number.isFinite(position) ? position : 0)) * HEX_STEPS);
  const base = (HEX_CACHE[step] ??= linearToHex(spectrumColor(step / HEX_STEPS)));
  return lift > 0 ? mixLight(base, 0xffffff, lift) : base;
}

const POINT_LIFTS = 8;
const POINT_CACHE: (number | undefined)[] = [];

/** {@link spectrumHex} in {@link POINT_LIFTS} steps of lift, remembered: hundreds of points ask every frame. */
export function pointColor(hue: number, lift: number): number {
  const at = Math.round(Math.max(0, Math.min(1, hue)) * HEX_STEPS);
  const step = Math.round(Math.max(0, Math.min(1, lift)) * POINT_LIFTS);
  return (POINT_CACHE[at * (POINT_LIFTS + 1) + step] ??= spectrumHex(at / HEX_STEPS, step / POINT_LIFTS));
}

/**
 * A place in the spectrum (0..1) for `text`, always the same one: a chart keeps its own colour of space wherever it is
 * met. It stays clear of the two ends, where neighbours look alike.
 */
export function textHue(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
  }
  // The low bits of a short text's hash change little; fold the high ones in.
  return 0.08 + 0.84 * ((((hash ^ (hash >>> 15)) >>> 0) % 4096) / 4096);
}
