// Where beatoraja's `LaneRenderer` puts a note on its lane: the skin's note offsets, the beat a 9 KEY skin's notes keep
// (`note.expansionrate`) and the fall of its missed notes (`note.dst2`). Screen coordinates, y growing downwards.

import type { BeMusicJudgeWindowSet } from '@be-music/player-skin-sdk';
import type { BeatorajaNoteRect, BeatorajaSkinOffsetValue } from '@be-music/skin-beatoraja';

/** How long a note grows once a quarter note has come, in ms (`LaneRenderer.noteExpansionTime`). */
const NOTE_EXPANSION_MS = 9;
/** How long it takes to shrink back, in ms (`LaneRenderer.noteContractionTime`). */
const NOTE_CONTRACTION_MS = 150;
/** Beats of a standard measure, which one lane height shows at hi-speed 1. */
const BEATS_PER_LANE = 4;

/** What moves and sizes every note of a frame alike. */
export interface BeatorajaNoteFit {
  /** The sum of the offsets the skin's `notes` destination lists, y up as the skin counts it. */
  readonly offset: Readonly<Pick<BeatorajaSkinOffsetValue, 'x' | 'y' | 'w' | 'h'>>;
  /** The size the beat gives the notes ({@link beatorajaNotePulse}): 1 between beats. */
  readonly pulse: { readonly x: number; readonly y: number };
  /**
   * Whether the destination names an `offsetcenter`: the beat then grows a note around the middle of its own box, and
   * the falling and hidden notes take the offsets too (`LaneRenderer`, beatoraja 0.9.0).
   */
  readonly anchored?: boolean;
}

export const PLAIN_NOTE_FIT: BeatorajaNoteFit = Object.freeze({
  offset: Object.freeze({ x: 0, y: 0, w: 0, h: 0 }),
  pulse: Object.freeze({ x: 1, y: 1 }),
});

/** A note's rect, `bottom` being the edge on the note's place in the lane. */
export interface BeatorajaNoteBox {
  readonly x: number;
  readonly bottom: number;
  readonly w: number;
  readonly h: number;
}

/**
 * How far a note has grown towards its `expansionrate`, 0 to 1, `elapsedMs` after the last quarter note: up within 9 ms
 * and back within 150 more.
 */
export function beatorajaNotePulse(elapsedMs: number): number {
  if (!(elapsedMs >= 0) || elapsedMs > NOTE_EXPANSION_MS + NOTE_CONTRACTION_MS) return 0;
  return elapsedMs < NOTE_EXPANSION_MS
    ? elapsedMs / NOTE_EXPANSION_MS
    : 1 - (elapsedMs - NOTE_EXPANSION_MS) / NOTE_CONTRACTION_MS;
}

/**
 * The box of a note `height` tall whose place in the lane is `y`. The offsets move its bottom left corner and add to
 * its size. While the beat has it grown, the box sits centred on the lane and on the note's own height, which leaves
 * the width and height offsets out unless the fit is `anchored`, as `LaneRenderer` has it.
 */
export function placeBeatorajaNote(
  lane: Pick<BeatorajaNoteRect, 'x' | 'w'>,
  y: number,
  height: number,
  { offset, pulse, anchored = false }: BeatorajaNoteFit = PLAIN_NOTE_FIT,
): BeatorajaNoteBox {
  const w = (lane.w + offset.w) * pulse.x;
  const h = (height + offset.h) * pulse.y;
  const x = lane.x + offset.x;
  const bottom = y - offset.y;
  if (pulse.x === 1 && pulse.y === 1) return { x, bottom, w, h };
  const restingW = lane.w + (anchored ? offset.w : 0);
  const restingH = height + (anchored ? offset.h : 0);
  return { x: x - (w - restingW) / 2, bottom: bottom + (h - restingH) / 2, w, h };
}

/**
 * Follows the quarter notes a play passes, which `RhythmTimerProcessor` counts from each bar line: a bar line, and
 * every beat from it to the next. One is timed by the frame that finds it passed.
 */
export class BeatorajaQuarterClock {
  private bar = -1;
  private quarter = -1;
  private passedAtMs: number | undefined;

  /** The ms since the last quarter note at `nowMs`, with the play at `beat`; `undefined` before the first. */
  public follow(barLines: ArrayLike<number>, beat: number, nowMs: number): number | undefined {
    const bar = lastIndexAtOrBefore(barLines, beat, this.bar);
    const quarter = bar < 0 ? -1 : Math.floor(beat - barLines[bar]!);
    if (bar !== this.bar || quarter !== this.quarter) {
      this.bar = bar;
      this.quarter = quarter;
      this.passedAtMs = bar < 0 ? undefined : nowMs;
    }
    return this.passedAtMs === undefined ? undefined : nowMs - this.passedAtMs;
  }
}

/** The last of the sorted `beats` at or before `beat`, looked for from `hint` on; -1 when all are later. */
function lastIndexAtOrBefore(beats: ArrayLike<number>, beat: number, hint: number): number {
  let index = hint >= 0 && hint < beats.length && beats[hint]! <= beat ? hint : -1;
  while (index + 1 < beats.length && beats[index + 1]! <= beat) index += 1;
  return index;
}

/** Which body image of a hell charge note the lane shows ({@link resolveBeatorajaHCNBody}). */
export type BeatorajaHCNBody = 'held' | 'unheld' | 'reactive' | 'miss';

/**
 * The body a hell charge note shows (`LaneRenderer.drawLongNote`): `held` while its first hold lasts; past its head,
 * `reactive` while it gains the gauge again and `miss` while it drains it; `unheld` otherwise.
 */
export function resolveBeatorajaHCNBody(held: boolean, passing: 'gaining' | 'draining' | undefined): BeatorajaHCNBody {
  if (held) return 'held';
  if (passing === undefined) return 'unheld';
  return passing === 'gaining' ? 'reactive' : 'miss';
}

/**
 * How long after its time a missed note stays on the judgement line, in ms: `LaneRenderer` waits for the late end of
 * the empty POOR window. A ruleset whose empty POOR has no late side lets go of the note once BAD ends.
 */
export function beatorajaNoteFallDelayMs(
  windows: Pick<BeMusicJudgeWindowSet, 'bad' | 'emptyPoor'> | undefined,
): number {
  return windows?.emptyPoor?.lateMs || windows?.bad.lateMs || 0;
}

/**
 * How far a missed note has fallen below the judgement line under `note.dst2`, in pixels: at the speed of hi-speed 1,
 * over the `beats` the play has gone since the note's late window ended.
 */
export function beatorajaNoteFall(laneHeight: number, beats: number): number {
  return beats > 0 ? (laneHeight * beats) / BEATS_PER_LANE : 0;
}

/**
 * How far below the judgement line at `lineY` a missed note may fall, in pixels: down to `dst2`, a y counted up from
 * the canvas's bottom, and no lower than one lane height under that bottom.
 */
export function beatorajaNoteFallLimit(
  dst2: number,
  { lineY, laneHeight, canvasHeight }: { lineY: number; laneHeight: number; canvasHeight: number },
): number {
  return Math.max(0, canvasHeight - Math.max(dst2, -laneHeight) - lineY);
}
