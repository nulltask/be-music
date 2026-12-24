import type { HUDTextOptions } from '../pixi-kit/index.ts';

/**
 * Synesthesia skin tokens, after a cosmic particle world: a true-black void, a world built from ember / gold particles,
 * electric blue and magenta as the only cool accents, and hairline frames with lock-on corners instead of glass.
 * Type is wide and technical — Orbitron for Latin labels and numerals, M PLUS 1p Light for Japanese and titles.
 */
export const SYN_VOID = 0x010000;
export const SYN_DEEP = 0x0c0402;
export const SYN_INDIGO = 0x1a0904;
export const SYN_GLASS = 0x060302;
/** Electric blue — the cool accent (black keys, below-clear gauge, FAST). */
export const SYN_CYAN = 0x46c4ff;
export const SYN_MAGENTA = 0xff3d9e;
export const SYN_EMBER = 0xff6a14;
export const SYN_AMBER = 0xffb23a;
export const SYN_FLARE = 0xffe7b8;
export const SYN_VIOLET = 0x9c7cff;
export const SYN_GREEN = 0x7dffb4;
export const SYN_RED = 0xff4a4a;
export const SYN_WHITE = 0xffffff;
export const SYN_MIST = 0xf1dcc8;
export const SYN_DIM = 0xb4a28e;

/** Orbitron has no Japanese: a Japanese label falls through to M PLUS 1p. */
export const SYN_DISPLAY_FONT = 'Orbitron, M PLUS 1p, sans-serif';
export const SYN_TEXT_FONT = 'M PLUS 1p, ui-sans-serif, system-ui, sans-serif';

/**
 * Base hue of the whole scene at `seconds`: a slow drift through the red-orange → amber band (the world's ember light),
 * nudged forward on each beat so colour literally keeps time with the music.
 */
export function sceneHue(seconds: number, beatPhase = 0): number {
  const drift = 0.075 + 0.025 * Math.sin(seconds * 0.11);
  return drift + 0.015 * (1 - beatPhase) ** 2;
}

/** The HUD's small label type: dim, wide Orbitron. */
export function labelStyle(): HUDTextOptions {
  return { size: 9, fill: SYN_DIM, fontFamily: SYN_DISPLAY_FONT, letterSpacing: 0.8 };
}

/** The HUD's figures: Orbitron at `size` in `fill`. */
export function displayStyle(size: number, fill: number): HUDTextOptions {
  return { size, fill, fontFamily: SYN_DISPLAY_FONT, weight: '400' };
}
