/** A colour a skin's graph is drawn in: `0xRRGGBB` and its opacity (0..1). */
export interface BeatorajaGraphColor {
  readonly color: number;
  readonly alpha: number;
}

const INVALID_COLOR: BeatorajaGraphColor = { color: 0xff0000, alpha: 1 };

/** A `RRGGBB` / `RRGGBBAA` string as libGDX's `Color.valueOf` reads it (a leading `#` dropped). */
function parseHexColor(hex: string): BeatorajaGraphColor | undefined {
  const digits = hex.startsWith('#') ? hex.slice(1) : hex;
  if (digits.length < 6 || /[^0-9a-f]/i.test(digits)) return undefined;
  return {
    color: Number.parseInt(digits.slice(0, 6), 16),
    alpha: digits.length >= 8 ? Number.parseInt(digits.slice(6, 8), 16) / 255 : 1,
  };
}

/**
 * A colour of the hit error visualizer and the timing distribution graph: `fallback` when the skin names none, and
 * opaque red for a string with anything but hexadecimal digits or with fewer than six
 * (`SkinTimingVisualizer.colorStringValidation`).
 */
export function timingGraphColor(value: unknown, fallback: string): BeatorajaGraphColor {
  const hex = typeof value === 'string' ? value : fallback;
  return hex.startsWith('#') ? INVALID_COLOR : (parseHexColor(hex) ?? INVALID_COLOR);
}

/**
 * A colour of the BPM graph as `0xRRGGBB`: the first six hexadecimal digits of the string, whatever is between them
 * (`SkinBPMGraph.normalizeColorString`), else `fallback`.
 */
export function bpmGraphColor(value: unknown, fallback: number): number {
  const digits = typeof value === 'string' ? value.replaceAll(/[^0-9a-f]/gi, '').slice(0, 6) : '';
  return digits.length === 6 ? Number.parseInt(digits, 16) : fallback;
}

/** A colour of the gauge graph, black for one that is not a colour. */
export function gaugeGraphColor(hex: string | undefined): BeatorajaGraphColor {
  return (hex !== undefined ? parseHexColor(hex) : undefined) ?? { color: 0x000000, alpha: 1 };
}
