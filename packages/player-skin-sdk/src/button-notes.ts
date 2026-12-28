/**
 * The notes of 9 KEY. Its controller has nine round buttons in five colours, so the built-in skins draw a 9 KEY note as a
 * round, glossy bar in its button's colour instead of the flat bar of the keys-and-scratch modes. A line runs across its
 * middle, and that line is the judgement position: the note is centred on it, where a flat bar stands on it.
 */
import type { ChartPlayVariant } from '@be-music/chart-model';
import type { BeMusicButtonColor } from './types.ts';

/** The nine buttons from the left: the colours mirror around the red one in the middle. */
const BUTTON_COLORS: readonly BeMusicButtonColor[] = [
  'white',
  'yellow',
  'green',
  'blue',
  'red',
  'blue',
  'green',
  'yellow',
  'white',
];

/**
 * The colour of the 9 KEY button a lane belongs to, by its LR2 lane id (`1`..`9` from the left); `undefined` in every
 * other mode. Hosts set the `button` of notes, long notes, mines and invisible notes from this.
 */
export function resolveButtonColor(
  laneIndex: number,
  playVariant: ChartPlayVariant | undefined,
): BeMusicButtonColor | undefined {
  return playVariant === '9' ? BUTTON_COLORS[laneIndex - 1] : undefined;
}

/** The fill colours of a 9 KEY note: its lit face, and the shade its lower edge falls into. */
export interface ButtonNoteLook {
  readonly face: number;
  readonly shade: number;
}

export const BUTTON_NOTE_LOOKS: Readonly<Record<BeMusicButtonColor, ButtonNoteLook>> = {
  white: { face: 0xf7f8fb, shade: 0xaeb6c6 },
  yellow: { face: 0xffd93b, shade: 0xc98f10 },
  green: { face: 0x4fd163, shade: 0x1f8a3a },
  blue: { face: 0x4a9dff, shade: 0x1f5ec4 },
  red: { face: 0xff5252, shade: 0xb3202c },
};

/** Share of the button's colour in a 9 KEY lane's bed: enough to name the lane, dark enough for its notes to stand out. */
const BUTTON_LANE_TINT = 0.15;

/** The bed of a 9 KEY lane: the skin's own dark lane colour `bed`, tinted with the button's. */
export function buttonLaneColor(color: BeMusicButtonColor, bed: number): number {
  const { face } = BUTTON_NOTE_LOOKS[color];
  const channel = (shift: number): number => {
    const from = (bed >> shift) & 0xff;
    return Math.round(from + (((face >> shift) & 0xff) - from) * BUTTON_LANE_TINT) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

/** A circle, in the units it was made from. */
export interface ButtonKeyCircle {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/**
 * The round key under a 9 KEY lane, where the other modes have a square one: the largest circle, centred, that fits the
 * lane (`x`, `w`) and the strip the keys stand in (`y`, `h`), a pixel clear of the ones beside it.
 */
export function buttonKeyCircle(x: number, w: number, y: number, h: number): ButtonKeyCircle {
  return { x: x + w / 2, y: y + h / 2, radius: Math.max(1, Math.min(w, h) / 2 - 1) };
}

/** A 9 KEY note's height as a share of the white lane's width: over twice a flat bar's, so its ends read as round. */
const BUTTON_NOTE_HEIGHT_RATIO = 0.5;

/**
 * The height of a 9 KEY note, in place of `resolveNoteHeight`: like there, every note takes the white lane's when
 * `whiteLaneWidth` is known. It is even, so half of it lies on either side of the judgement position.
 */
export function resolveButtonNoteHeight(laneWidth: number, whiteLaneWidth?: number): number {
  const width = whiteLaneWidth ?? laneWidth;
  if (!Number.isFinite(width) || width <= 0) return 4;
  return Math.max(4, 2 * Math.round((width * BUTTON_NOTE_HEIGHT_RATIO) / 2));
}

/** One bar with fully round ends (its radius is half of `h`), filled with `color` at `alpha`. */
export interface ButtonNoteBar {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly color: number;
  readonly alpha: number;
}

/**
 * The bars that make up a 9 KEY note, back to front: the shaded base, the lit face over all but its lower edge, a gloss
 * along the top, and the dark line across the middle. `y` is the judgement position, which the line marks, and `h` the
 * note's height ({@link resolveButtonNoteHeight}). A `translucent` note (an unjudged tail, a fading note) has no base:
 * bars see-through on top of each other would add up to a more solid note than asked for.
 */
export function buttonNoteBars(
  color: BeMusicButtonColor,
  x: number,
  w: number,
  y: number,
  h: number,
  translucent = false,
): ButtonNoteBar[] {
  const { face, shade } = BUTTON_NOTE_LOOKS[color];
  const top = y - h / 2;
  const thickness = Math.min(h / 4, 2 * Math.max(1, Math.round(h / 20)));
  const line = { x: x + w * 0.04, y: y - thickness / 2, w: w * 0.92, h: thickness, color: 0x10131c, alpha: 0.55 };
  const gloss = { x: x + w * 0.2, y: top + h * 0.16, w: w * 0.6, h: h * 0.2, color: 0xffffff, alpha: 0.6 };
  if (translucent) return [{ x, y: top, w, h, color: face, alpha: 1 }, gloss, line];
  return [
    { x, y: top, w, h, color: shade, alpha: 1 },
    { x: x + w * 0.04, y: top + h * 0.06, w: w * 0.92, h: h * 0.74, color: face, alpha: 1 },
    gloss,
    line,
  ];
}

/** Steps along each quarter circle of a long note's body ({@link buttonNoteBody}). */
const BODY_ARC_STEPS = 6;

/**
 * The outline of a 9 KEY long note's body, as a polygon `[x0, y0, x1, y1, ...]` to fill: it follows the underside of the
 * round tail and the top of the round head, so it neither shows through a translucent one nor leaves a gap beside it.
 * `top` and `bottom` are the judgement positions of the tail and the head, `h` their height, and `inset` narrows the body on
 * either side.
 */
export function buttonNoteBody(x: number, w: number, top: number, bottom: number, h: number, inset = 0): number[] {
  const radius = Math.min(w, h) / 2;
  // Where the head overlaps the tail the two edges would cross; they meet halfway instead.
  const middle = (top + bottom) / 2;
  const upper: number[] = [];
  const lower: number[] = [];
  const add = (px: number): void => {
    const past = Math.max(0, x + radius - px, px - (x + w - radius));
    const reach = Math.sqrt(Math.max(0, radius * radius - past * past));
    upper.push(px, Math.min(top + reach, middle));
    lower.unshift(px, Math.max(bottom - reach, middle));
  };
  const offsetAt = (step: number): number =>
    Math.max(inset, radius * (1 - Math.cos((step / BODY_ARC_STEPS) * (Math.PI / 2))));
  for (let step = 0; step <= BODY_ARC_STEPS; step += 1) add(x + offsetAt(step));
  for (let step = BODY_ARC_STEPS; step >= 0; step -= 1) add(x + w - offsetAt(step));
  return [...upper, ...lower];
}

/** The Canvas 2D calls that fill a bar with round ends; a `CanvasRenderingContext2D` satisfies it. */
export interface RoundBarContext {
  beginPath(): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  closePath(): void;
  fill(): void;
}

/** Fills a bar with fully round ends in the context's own fill style: a 9 KEY note's outline, or a glow around it. */
export function fillRoundBar(ctx: RoundBarContext, x: number, y: number, w: number, h: number): void {
  const radius = Math.min(w, h) / 2;
  if (!(radius > 0)) return;
  ctx.beginPath();
  ctx.arc(x + radius, y + h / 2, radius, Math.PI / 2, Math.PI * 1.5);
  ctx.arc(x + w - radius, y + h / 2, radius, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
  ctx.fill();
}

/** Draws a 9 KEY note centred on `y` ({@link buttonNoteBars}) on a Canvas 2D context at opacity `alpha`. */
export function fillButtonNote(
  ctx: RoundBarContext & { fillStyle: unknown; globalAlpha: number },
  color: BeMusicButtonColor,
  x: number,
  w: number,
  y: number,
  h: number,
  alpha = 1,
): void {
  for (const bar of buttonNoteBars(color, x, w, y, h, alpha < 1)) {
    ctx.fillStyle = `#${bar.color.toString(16).padStart(6, '0')}`;
    ctx.globalAlpha = bar.alpha * alpha;
    fillRoundBar(ctx, bar.x, bar.y, bar.w, bar.h);
  }
}
