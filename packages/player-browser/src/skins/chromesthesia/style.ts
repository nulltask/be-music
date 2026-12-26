import { BUTTON_NOTE_LOOKS, type BeMusicLaneFrame, type BeMusicLaneKind } from '@be-music/player-skin-sdk';
import type { HUDTextOptions } from '../pixi-kit/index.ts';

/**
 * Chromesthesia's tokens: the dark between stars, starlight for type, and one light per kind of sound.
 * The only decoration is light, so the palette stays quiet wherever nothing sounds.
 */
export const VOID = 0x02050c;
export const DEEP = 0x07111f;
export const INK = 0x11243c;
/** Type, brightest first: figures and titles, secondary text, labels. */
export const STAR = 0xf0f7ff;
export const MIST = 0xc0d2e6;
export const DIM = 0x8aa2bd;
export const CORAL = 0xff9170;
export const ROSE = 0xff6f98;
export const VIOLET = 0xa391ff;
export const AZURE = 0x66b8ff;
export const AQUA = 0x72f0d6;
/** The foot pedal's own light, and nothing else's. */
export const LIME = 0xa4e84a;
export const GOLD = 0xffd79c;
export const RED = 0xff6070;

/** Labels and figures. Orbitron has no Japanese: a Japanese label falls through to M PLUS 1p. */
export const DISPLAY_FONT = 'Orbitron, M PLUS 1p, sans-serif';
/** Titles and names, in any language. */
export const TEXT_FONT = 'M PLUS 1p, ui-sans-serif, system-ui, sans-serif';

/** What each judgement is lit in. PERFECT flashes through {@link PRISM} instead where it is spelled out. */
export const JUDGE_COLORS: Readonly<Record<string, number>> = {
  PERFECT: STAR,
  GREAT: GOLD,
  GOOD: AQUA,
  BAD: ROSE,
  POOR: RED,
};
/** The colours a PERFECT flashes through, neighbours far apart so the flicker reads. */
export const PRISM = [AZURE, STAR, GOLD, ROSE, AQUA] as const;
/** Early and late, wherever a timing is told. */
export const FAST_COLOR = AZURE;
export const SLOW_COLOR = ROSE;

/** One lane kind's light. */
export interface LaneLight {
  /** The note itself. The three kinds differ in lightness as well as hue, so they stay apart at a glance. */
  body: number;
  /** Its beam, its rails and its burst. */
  glow: number;
  /** The burst's place in the spectrum. */
  hue: number;
}

const SCRATCH_LIGHT: LaneLight = { body: 0xff7c5c, glow: 0xff8a66, hue: 0.05 };
export const LANE_LIGHTS: Readonly<Record<BeMusicLaneKind, LaneLight>> = {
  white: { body: 0xf4f9ff, glow: 0x74d8ff, hue: 0.86 },
  black: { body: 0x7a80ff, glow: 0x8f8bff, hue: 0.52 },
  scratch: SCRATCH_LIGHT,
  // The 24 / 48 KEY wheel stands where the scratch would.
  'wheel-up': SCRATCH_LIGHT,
  'wheel-down': SCRATCH_LIGHT,
  // The spectrum has no lime: the pedal bursts in its nearest colour, the aqua end.
  pedal: { body: 0xc2f06a, glow: LIME, hue: 1 },
};

/** What a lane's beam, rail, key and held note glow in: in 9 KEY its button's colour, as its notes are. */
export function laneGlow({ kind, button }: Pick<BeMusicLaneFrame, 'kind' | 'button'>): number {
  return button ? BUTTON_NOTE_LOOKS[button].face : LANE_LIGHTS[kind].glow;
}

/** The HUD's small label type. */
export function labelStyle(fill: number = DIM): HUDTextOptions {
  return { size: 9, fill, fontFamily: DISPLAY_FONT, letterSpacing: 0.8, anchorY: 0.5 };
}

/** A figure `size` px tall. */
export function figureStyle(size: number, fill: number = STAR): HUDTextOptions {
  return { size, weight: '400', fill, fontFamily: DISPLAY_FONT, anchorY: 0.5 };
}
