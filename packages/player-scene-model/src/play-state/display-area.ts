/**
 * The white and green numbers of That-Which-Must-Not-Be-Named AC's display-area information, as masaoblue measured them
 * on AC 32 (2025-08-21, https://note.com/masaoblue/n/n02ecb7426a76). The lane is 723 pixels tall; a cover's length is
 * shown on a 0–999 scale and rounded up, and the green number counts tenths of a 60 fps frame, rounded up.
 */

/** Rounding up a value a float product lands just above, such as 482 × 999 / 723 = 666. */
const CEIL_EPSILON = 1e-6;

/**
 * A cover's white number (SUD-LENGTH, HID-LENGTH, LIFT-LENGTH): its height as a fraction (0..1) of the whole lane on
 * AC's 0–999 scale, `ceil(pixels × 999 / 723)`, 0 for no cover. SUDDEN+ and LIFT are each measured on the whole lane,
 * so the two can add up to 1000.
 */
export function resolveACCoverLength(fraction: number): number {
  if (!(fraction > 0)) return 0;
  return Math.min(999, Math.ceil(Math.min(1, fraction) * 999 - CEIL_EPSILON));
}

/**
 * The green number (NOTES-TIME): how long a note takes from the edge of the SUDDEN+ cover to the judgement line, in
 * tenths of a 60 fps frame (`visibleMs × 0.6`), rounded up and held to AC's 0–9999. A HIDDEN+ cover does not shorten
 * it. 0 when nothing of the lane shows.
 */
export function resolveACGreenNumber(visibleMs: number): number {
  if (!(visibleMs > 0)) return 0;
  return Math.min(9999, Math.ceil(visibleMs * 0.6 - CEIL_EPSILON));
}
