import {
  MAX_COMPACT_GENERIC_KEYS,
  PLAY_MODE_LAYOUTS,
  findPlayModeLane,
  type ChartPlayVariant,
  type PlayKeyTone,
} from '@be-music/chart-model';
import {
  resolveSideKeySlot as resolveCoreSideKeySlot,
  resolveSideRelativeLaneIndex,
  resolveWheelLaneDirection,
} from '@be-music/player-engine/lanes';
import type { BeMusicLaneKind } from './types.ts';

/** Lanes sit edge to edge, and in double play the 2P bank butts straight onto the 1P bank. */
const FALLBACK_LANE_GAP = 0;
const FALLBACK_DP_SIDE_GAP = 0;
const FALLBACK_SCRATCH_LANE_WEIGHT = 1.55;

/**
 * Fixed lane widths for the That-Which-Must-Not-Be-Named families (5 / 7 / 10 / 14 KEY), in design px. The proportions follow the arcade
 * cabinet — the scratch lane about 1.7x a white key, black keys about 0.8x — scaled so a 7K side is exactly the 194 px
 * span. Every mode uses the same widths, so a 5K or DP chart never stretches its lanes sideways; the playfield just
 * gets narrower or wider.
 */
export const _____LANE_WIDTHS = { scratch: 41, white: 24, black: 19 } as const;

/**
 * Gap between the 1P and 2P banks in That-Which-Must-Not-Be-Named double play (10 / 14 KEY), in design px. The arcade cabinet splits the two
 * sides by about 0.31 of a side's width (the turntable housings sit between them); on the 194 px 7K side that is 60 px.
 * Keyboard double play (48 KEY) keeps its banks together.
 */
export const _____DP_SIDE_GAP = 60;

/**
 * A note's height as a share of its lane's width. On the arcade cabinet a white key's note is about 7 px tall in a 32 px
 * lane, a black key's 5 px in 25 px: about 0.21 either way, so a wider lane draws a thicker note.
 */
export const NOTE_HEIGHT_LANE_RATIO = 0.21;

/**
 * The height to draw a note at in a lane `laneWidth` wide: {@link NOTE_HEIGHT_LANE_RATIO} of it, rounded to whole px
 * and at least 2 px. The note still stands on its bottom edge, the judgement position.
 */
export function noteHeightForLane(laneWidth: number): number {
  if (!Number.isFinite(laneWidth) || laneWidth <= 0) return 2;
  return Math.max(2, Math.round(laneWidth * NOTE_HEIGHT_LANE_RATIO));
}

/** The width of the playfield's first white-key lane, which every note takes its height from; `undefined` without one. */
export function findWhiteLaneWidth(
  lanes: readonly { readonly kind: BeMusicLaneKind; readonly w: number }[],
): number | undefined {
  return lanes.find((lane) => lane.kind === 'white')?.w;
}

/**
 * The height of a note in a lane `laneWidth` wide ({@link noteHeightForLane}). Every note — a black key's, a scratch's or
 * a wheel's — takes a white key's height when `whiteLaneWidth` is known ({@link findWhiteLaneWidth}), so the notes of
 * one playfield are all as tall as each other however wide their lanes are; without a white lane a note takes its own
 * lane's share.
 */
export function resolveNoteHeight(laneWidth: number, whiteLaneWidth?: number): number {
  return noteHeightForLane(whiteLaneWidth ?? laneWidth);
}

export interface FixedLaneWidths {
  scratch: number;
  /** Odd-numbered keys (1 / 3 / 5 / 7), and a generic keyboard's white keys. */
  white: number;
  /** Even-numbered keys (2 / 4 / 6), and a generic keyboard's black keys. */
  black: number;
}

/** Left edge and per-side width of the skinless playfield, mirroring LR2's default 7K skin. */
const FALLBACK_PLAYFIELD_SPAN = { x: 33, w: 194 } as const;
/**
 * Keyboard modes run 26 lanes per side (24 keys and the wheel), which the 7K span squeezes to 7 px each. Like the keyboard cabinet, they take
 * the screen width instead: 24 KEY fills the column left of the BGA monitor (its frame still clears the rails), and
 * 48 KEY spreads both banks across the whole page.
 */
const KEYBOARD_PLAYFIELD_SPANS: Record<'24' | '48', { x: number; w: number }> = {
  '24': { x: 12, w: 252 },
  '48': { x: 12, w: 308 },
};

/**
 * How much wider than the 7 KEY ones the lanes of a compact generic keyboard get at most. At 1.75x a 4 KEY field is 150 px
 * wide, about a 5 KEY side's 151 px, so what stands over the lanes (the judgement, the combo) has the room it is drawn for.
 */
const COMPACT_GENERIC_MAX_LANE_SCALE = 1.75;

/**
 * The compact generic keyboards (up to {@link MAX_COMPACT_GENERIC_KEYS} keys, such as 4 / 6 / 8 KEY) by play variant:
 * each key's tone, and the widths that fill a 7 KEY side with the keys, a black one as much narrower than a white one as
 * in 7 KEY. Resolved once, since every note asks for its lane's tone each frame.
 */
const COMPACT_GENERIC_KEYBOARDS: ReadonlyMap<
  ChartPlayVariant,
  { readonly tones: ReadonlyMap<string, PlayKeyTone>; readonly widths: Readonly<FixedLaneWidths> }
> = new Map(
  Array.from({ length: MAX_COMPACT_GENERIC_KEYS }, (_, index) => {
    const layout = PLAY_MODE_LAYOUTS[`generic-${index + 1}`];
    const tones = new Map(layout.lanes.map((lane) => [lane.channel, lane.tone ?? 'white'] as const));
    const units = [...tones.values()].reduce((sum, tone) => sum + _____LANE_WIDTHS[tone], 0);
    const scale = Math.min(COMPACT_GENERIC_MAX_LANE_SCALE, FALLBACK_PLAYFIELD_SPAN.w / units);
    // Whole pixels, so every lane edge is as crisp as 7 KEY's.
    const white = Math.floor(_____LANE_WIDTHS.white * scale);
    const black = Math.floor(_____LANE_WIDTHS.black * scale);
    return [layout.variant, { tones, widths: { scratch: white, white, black } }] as const;
  }),
);

/** Whether `playVariant` is a generic keyboard of up to {@link MAX_COMPACT_GENERIC_KEYS} keys. */
export function isCompactGenericVariant(playVariant?: ChartPlayVariant): boolean {
  return playVariant !== undefined && COMPACT_GENERIC_KEYBOARDS.has(playVariant);
}

export interface FallbackLaneLayoutRect {
  channel: string | undefined;
  x: number;
  w: number;
  isScratch: boolean;
  side: '1P' | '2P';
}

export interface ResolveFallbackLaneLayoutOptions {
  channels?: readonly string[];
  laneCount?: number;
  playVariant?: ChartPlayVariant;
  x: number;
  w: number;
  gap?: number;
  sideGap?: number;
  /**
   * Keep one side at the requested width and let additional DP-side lanes extend the fallback playfield horizontally.
   */
  preserveSideWidth?: boolean;
  /**
   * Give every lane a fixed width by kind (scratch / white key / black key) instead of sharing `w` out. `w` and
   * `preserveSideWidth` are then ignored: the playfield is as wide as its lanes.
   */
  fixedWidths?: FixedLaneWidths;
}

/**
 * Left edge and per-side width the skinless playfield uses for a chart's play variant (see
 * {@link resolveSkinlessLaneLayout}).
 */
export function resolveFallbackPlayfieldSpan(playVariant?: ChartPlayVariant): { x: number; w: number } {
  if (playVariant?.startsWith('generic-') && !isCompactGenericVariant(playVariant))
    return KEYBOARD_PLAYFIELD_SPANS['48'];
  return playVariant === '24' || playVariant === '48' ? KEYBOARD_PLAYFIELD_SPANS[playVariant] : FALLBACK_PLAYFIELD_SPAN;
}

export interface SkinlessLaneLayout {
  lanes: FallbackLaneLayoutRect[];
  /** Left edge of the leftmost lane. */
  left: number;
  /** Right edge of the rightmost lane (never left of one side's span). */
  right: number;
}

/**
 * Lane rects for the skinless / built-in playfield: the variant's span, with double play extending one side's width to
 * the right. Every built-in skin and the core lane renderer share this, so chrome and notes line up.
 */
export function resolveSkinlessLaneLayout(
  channels: readonly string[] | undefined,
  laneCount: number | undefined,
  playVariant?: ChartPlayVariant,
): SkinlessLaneLayout {
  const span = resolveFallbackPlayfieldSpan(playVariant);
  const fixedWidths = resolveFixedLaneWidths(playVariant);
  const lanes = resolveFallbackLaneLayout({
    channels,
    laneCount,
    playVariant,
    x: span.x,
    w: span.w,
    preserveSideWidth: shouldPreserveFallbackSideWidth(channels, playVariant),
    fixedWidths,
    sideGap: fixedWidths ? _____DP_SIDE_GAP : undefined,
  });
  const lanesRight = Math.max(span.x, ...lanes.map((lane) => lane.x + lane.w));
  // Fixed-width lanes define the playfield; shared-out lanes keep at least one side's span.
  const right = fixedWidths ? lanesRight : Math.max(span.x + span.w, lanesRight);
  return { lanes, left: span.x, right };
}

/** Whether `playVariant` is an That-Which-Must-Not-Be-Named family (5 / 7 / 10 / 14 KEY), whose lanes use {@link _____LANE_WIDTHS}. */
export function uses____LaneWidths(playVariant?: ChartPlayVariant): boolean {
  return playVariant === '5' || playVariant === '7' || playVariant === '10' || playVariant === '14';
}

/**
 * The standard layout's lane widths of a play variant whose lanes have one by kind: {@link _____LANE_WIDTHS} for the 5 / 7 / 10 /
 * 14 KEY modes, and wider keys in the same proportions for a compact generic keyboard. `undefined` for a variant whose
 * lanes share the playfield out.
 */
export function resolveFixedLaneWidths(playVariant?: ChartPlayVariant): Readonly<FixedLaneWidths> | undefined {
  if (playVariant === undefined) return undefined;
  if (uses____LaneWidths(playVariant)) return _____LANE_WIDTHS;
  return COMPACT_GENERIC_KEYBOARDS.get(playVariant)?.widths;
}

export function isScratchLaneForVariant(channel: string, playVariant?: ChartPlayVariant): boolean {
  return resolveCoreSideKeySlot(channel, playVariant) === 0;
}

export function shouldPreserveFallbackSideWidth(
  channels: readonly string[] | undefined,
  playVariant?: ChartPlayVariant,
): boolean {
  if (playVariant?.startsWith('generic-')) return false;
  if (playVariant === '10' || playVariant === '14') {
    return true;
  }
  return playVariant !== '9' && channels?.some((channel) => channel.startsWith('2')) === true;
}

export function resolveFallbackLaneLayout(options: ResolveFallbackLaneLayoutOptions): FallbackLaneLayoutRect[] {
  const fallbackLaneCount = Math.max(1, Math.trunc(options.laneCount ?? 8));
  const channels =
    options.channels && options.channels.length > 0
      ? [...options.channels]
      : (Array.from({ length: fallbackLaneCount }) as Array<string | undefined>);
  const gap = Math.max(0, options.gap ?? FALLBACK_LANE_GAP);
  const scratchFlags = channels.map((channel) =>
    channel === undefined ? false : isScratchLaneForVariant(channel, options.playVariant),
  );
  const sideFlags = channels.map((channel) => resolveFallbackLaneSide(channel, options.playVariant));
  const displayOrder = resolveFallbackLaneDisplayOrder(channels, scratchFlags, options.playVariant);
  const hasBothSides = sideFlags.includes('1P') && sideFlags.includes('2P');
  const sideGap = Math.max(0, options.sideGap ?? (hasBothSides ? FALLBACK_DP_SIDE_GAP : 0));
  // The keyboard modes' wheel lanes stand in for the scratch on the outer edge, so they are as wide as one.
  const laneWeights = channels.map((channel, index) =>
    scratchFlags[index] ||
    (channel !== undefined && resolveWheelLaneDirection(channel, options.playVariant) !== undefined)
      ? FALLBACK_SCRATCH_LANE_WEIGHT
      : 1,
  );
  const referenceLaneCount = options.preserveSideWidth ? Math.max(1, Math.ceil(channels.length / 2)) : channels.length;
  const referenceWeights = laneWeights.slice(0, referenceLaneCount);
  const referenceWeight = referenceWeights.reduce((sum, weight) => sum + weight, 0);
  const totalInterLaneGap = resolveTotalInterLaneGap(displayOrder, sideFlags, gap, sideGap);
  const referenceInterLaneGap = options.preserveSideWidth
    ? gap * Math.max(0, referenceLaneCount - 1)
    : totalInterLaneGap;
  const availableWidth = Math.max(0, options.w - referenceInterLaneGap);
  const unit = referenceWeight > 0 ? availableWidth / referenceWeight : 0;
  const rects: FallbackLaneLayoutRect[] = Array.from({ length: channels.length });
  let x = options.x;
  let priorSide: '1P' | '2P' | undefined;

  const fixedWidths = options.fixedWidths;
  for (const index of displayOrder) {
    const side = sideFlags[index]!;
    if (priorSide !== undefined) {
      x += priorSide === side ? gap : sideGap;
    }
    const w = fixedWidths
      ? resolveFixedLaneWidth(fixedWidths, channels[index], scratchFlags[index]!, options.playVariant)
      : unit * laneWeights[index]!;
    rects[index] = { channel: channels[index], x, w, isScratch: scratchFlags[index]!, side };
    x += w;
    priorSide = side;
  }
  return rects;
}

function resolveFixedLaneWidth(
  widths: FixedLaneWidths,
  channel: string | undefined,
  isScratch: boolean,
  playVariant: ChartPlayVariant | undefined,
): number {
  if (isScratch) return widths.scratch;
  if (playVariant?.startsWith('generic-')) return widths[resolveGenericKeyTone(channel, playVariant)];
  const slot = channel === undefined ? -1 : resolveCoreSideKeySlot(channel, playVariant);
  return slot > 0 && slot % 2 === 0 ? widths.black : widths.white;
}

function resolveFallbackLaneSide(channel: string | undefined, playVariant?: ChartPlayVariant): '1P' | '2P' {
  return playVariant !== '9' && !playVariant?.startsWith('generic-') && channel?.startsWith('2') === true ? '2P' : '1P';
}

function resolveTotalInterLaneGap(
  displayOrder: readonly number[],
  sideFlags: ReadonlyArray<'1P' | '2P'>,
  gap: number,
  sideGap: number,
): number {
  let total = 0;
  for (let i = 1; i < displayOrder.length; i += 1) {
    const previous = sideFlags[displayOrder[i - 1]!]!;
    const next = sideFlags[displayOrder[i]!]!;
    total += previous === next ? gap : sideGap;
  }
  return total;
}

function resolveFallbackLaneDisplayOrder(
  channels: ReadonlyArray<string | undefined>,
  scratchFlags: ReadonlyArray<boolean>,
  playVariant?: ChartPlayVariant,
): number[] {
  if (playVariant === '9' || playVariant?.startsWith('generic-')) {
    return channels.map((_, index) => index);
  }
  return channels
    .map((channel, index) => ({
      index,
      side: channel?.startsWith('2') === true ? 1 : 0,
      // The scratch, and the keyboard modes' wheel, sit on the outer edge: left of the 1P keys, right of the 2P keys.
      scratchOrder:
        scratchFlags[index] || (channel !== undefined && resolveWheelLaneDirection(channel, playVariant) !== undefined)
          ? channel?.startsWith('2') === true
            ? 1
            : -1
          : 0,
      slot: channel === undefined ? index : resolveCoreSideKeySlot(channel, playVariant),
    }))
    .sort((a, b) => {
      if (a.side !== b.side) return a.side - b.side;
      if (a.scratchOrder !== b.scratchOrder) return a.scratchOrder - b.scratchOrder;
      if (a.slot !== b.slot) return a.slot - b.slot;
      return a.index - b.index;
    })
    .map((entry) => entry.index);
}

/** The tone of a generic keyboard's key: the play-mode table's for a compact keyboard, white for a larger one. */
function resolveGenericKeyTone(channel: string | undefined, playVariant: ChartPlayVariant): PlayKeyTone {
  if (channel === undefined) return 'white';
  return COMPACT_GENERIC_KEYBOARDS.get(playVariant)?.tones.get(channel) ?? 'white';
}

/**
 * Visual class of a lane. `laneIndex` is the LR2 lane id (0 / 10 = scratch, 1..9 / 11..19 = keys, -1 when the lane has
 * no LR2 rect): That-Which-Must-Not-Be-Named / pop'n keys alternate by it, odd keys white and even keys black, as the play-mode table's key
 * tones do. The 24 / 48-key keyboard modes take the table's piano colours instead, repeating every octave, and their
 * wheel lanes (`1P` / `1Q`, `2P` / `2Q`) are `'wheel-up'` / `'wheel-down'`. A generic keyboard of up to 8 keys takes the
 * table's mirrored tones, and a larger one is all white.
 */
export function resolveBeMusicLaneKind(
  channel: string,
  laneIndex: number,
  playVariant: ChartPlayVariant | undefined,
): BeMusicLaneKind {
  if (playVariant?.startsWith('generic-')) return resolveGenericKeyTone(channel, playVariant);
  if (isScratchLaneForVariant(channel, playVariant)) return 'scratch';
  if (playVariant === '24' || playVariant === '48') {
    const lane = findPlayModeLane(playVariant, channel);
    if (lane?.kind === 'wheel-up' || lane?.kind === 'wheel-down') return lane.kind;
    // A key's colour repeats every octave (12 keys), so a lane outside the layout takes that of its octave twin.
    const slot = resolveSideRelativeLaneIndex(channel, playVariant);
    return KEYBOARD_KEY_TONES_BY_SLOT.get(((((slot - 1) % 12) + 12) % 12) + 1) ?? 'white';
  }
  return (laneIndex % 10) % 2 === 0 ? 'black' : 'white';
}

/** Piano colour of each keyboard-mode key number (1..24), from the play-mode table. */
const KEYBOARD_KEY_TONES_BY_SLOT: ReadonlyMap<number, PlayKeyTone> = new Map(
  PLAY_MODE_LAYOUTS['24'].lanes.flatMap((lane) => (lane.tone === undefined ? [] : [[lane.slot, lane.tone] as const])),
);
