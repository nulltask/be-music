import type { InputSource } from '../core/input-source.ts';
import type { GaugeJudgeIndex, HCNTickCounter } from '../ruleset/index.ts';
import { resolveReplayNoteEntry } from './conditional-blocks.ts';
import type { ReplayInputEvent } from './format.ts';
import type { SimZone } from './simulate-zone.ts';

/** The lanes of the replay simulator (`simulate.ts`): their notes and mines, and which of them a press sees. */

export type SimLongStyle = 1 | 2 | 3;

export interface SimHCNPassing {
  note: SimNote;
  endUs: number;
  counter: HCNTickCounter;
  tailGood: boolean;
  /** The lane's next Hell Charge note, judged before this one has passed. */
  next?: SimHCNPassing;
}

export interface SimNote {
  timeUs: number;
  endTimeUs?: number;
  scratch: boolean;
  isLong: boolean;
  /** How the note is judged, from its mode: 1 once (LN, HLN), 2 / 3 head and tail (CN, HCN). */
  longStyle?: SimLongStyle;
  /** The gauge ticks while the note passes: an HCN, and a KaleidBeat HLN (which is judged as style 1). */
  hellTicks?: true;
  /** KaleidBeat's HLN: an early release keeps the head judgment. */
  freeRelease?: true;
  judged: boolean;
  holding: boolean;
  /** AUTO: a charge note's head was cleared; its tail clears at the tail. */
  autoHeadDone?: boolean;
  /**
   * Miss-sweep deadline (input time past which the head can no longer be judged). For a judged FREE ZONE's note, the
   * time the zone is judged past (`judgedZoneDueUs`), which moves as its inner notes are hit.
   */
  missDeadlineUs: number;
  /** The note a judged FREE ZONE is judged as: at the zone's end on its scratch lane, never a press candidate. */
  zone?: SimZone<SimNote>;
  /** An inner note of a judged FREE ZONE: a press candidate that is not in its lane's `notes`. */
  innerOf?: SimZone<SimNote>;
  /** When a `#CONDITIONAL` branch put the note here ({@link resolveReplayNoteEntry}); absent from the start. */
  entry?: SimEntry;
}

export type SimEntry = NonNullable<ReturnType<typeof resolveReplayNoteEntry>>;

/** The chart µs up to which a press sees the branches ahead: its own time, or every branch once it waited for them. */
export const SEES_EVERY_BRANCH = Number.POSITIVE_INFINITY;

/** Whether a press that sees the branches up to `viewUs` finds the note or mine of `entry` where it is recorded. */
export function isInView({ entry }: { readonly entry?: SimEntry }, viewUs: number): boolean {
  return entry === undefined || entry.fromUs <= viewUs;
}

/** Whether a press at `timeUs` waits for the branch that brings in the note or mine of `entry`, if it reaches it. */
export function isAwaited({ entry }: { readonly entry?: SimEntry }, timeUs: number): boolean {
  return entry?.awaitedUntilUs !== undefined && entry.awaitedUntilUs > timeUs;
}

export interface SimMine {
  timeUs: number;
  damage: number;
  /** Settled: detonated, or past the crossing, where it no longer can. */
  applied: boolean;
  /** A KaleidBeat potion: `damage` is its recovery, negated; no POOR, no press-ahead reach. */
  potion?: true;
  /** As {@link SimNote.entry}. */
  entry?: SimEntry;
}

export interface ActiveHold {
  note: SimNote;
  /** Deferred LN head judge (style 1). */
  headJudge?: GaugeJudgeIndex;
  headDmUs?: number;
  /** That-Which-Must-Not-Be-Named charge heads that BAD/POOR'd skip the tail — such notes never become holds. */
  /** Held-past-end deadline for charge tails. */
  tailMissDeadlineUs: number;
  /**
   * A release waiting out the ruleset's long-note release margin: settled with `judge` at `atUs` unless the lane is
   * pressed again first, which resumes the hold.
   */
  pendingRelease?: { atUs: number; judge: GaugeJudgeIndex; dmUs: number };
  /** A back-spin scratch: its tail is judged on a press from another source than {@link headSource} (`endsBackSpinScratch`). */
  backSpinScratch?: true;
  /** The source that hit the head of a scratch long note (beatoraja's `sckey`), as the engine's judge core keeps it. */
  headSource?: InputSource;
}

export interface SimLane {
  channel: string;
  scratch: boolean;
  notes: SimNote[];
  mines: SimMine[];
  sweepCursor: number;
  mineCursor: number;
  held: boolean;
  /**
   * The input sources holding the lane down now, by key (`inputKey`). Mines ask whether ANY key on the lane is down, so
   * a second key keeps the lane down while the first is released, as the engine's lane history does.
   */
  downTokens: Set<string>;
  /** The Hell Charge notes passing the lane, in tail order, while their gauge ticks run (see `HCNTickCounter`). */
  passing?: SimHCNPassing;
  hold?: ActiveHold;
  /** Auto-played lane (AUTO mode or AUTO SCRATCH): every note resolves PGREAT on schedule. */
  auto: boolean;
  autoCursor: number;
  /** The judged FREE ZONEs played on the lane, by start. */
  zones?: SimZone<SimNote>[];
}

/** How far a press sees the branches of the blocks ahead of it. A replay from before this was recorded does not tell. */
export function resolvePressView({ timeUs, undecided }: ReplayInputEvent): number {
  return undecided === undefined || undecided.waited === true ? SEES_EVERY_BRANCH : timeUs;
}

/**
 * Index of a lane's first note a press at `timeUs` can reach: the first whose `timeUs - pressUs` is not below `lateUs`
 * (the window's late edge, negative). A lane's notes are sorted by time, so a binary search finds it where a walk from
 * the lane's start would cost every note already passed, on every press.
 */
export function firstNoteInReach(notes: readonly SimNote[], pressUs: number, lateUs: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (notes[middle]!.timeUs - pressUs < lateUs) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}
