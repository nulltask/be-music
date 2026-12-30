import {
  resolveReplayBlockTimes,
  resolveReplayConditionalBranch,
  type ReplayConditionalBlock,
} from './conditional-blocks.ts';
import type { ReplayChart } from './format.ts';
import type { SimLane, SimMine } from './simulate-lane.ts';

/**
 * The replay simulator's side of the presses that wait for a KaleidBeat `#CONDITIONAL` block, as the engine's judge core
 * keeps them (`WaitingLaneInput` in `core/judge-core-types.ts`): a press that may be early for a note only the block
 * brings into play is judged once the block has picked its branch, after the judgments made in the meantime.
 */

/** An input waiting for the next block. */
export interface WaitingInput {
  /** The lanes whose later inputs wait behind it. Under ANY KEY, the keys' own lanes. */
  readonly lanes: readonly SimLane[];
  /** ANY KEY: the keys of a press the block has yet to route, or of their release. */
  readonly keys?: readonly string[];
  /** Judges the input at its own instant, seeing the branches up to chart µs `viewUs`. */
  readonly judge: (viewUs: number) => void;
}

/** Where the judge stops for a block. */
interface BlockStop {
  readonly timeUs: number;
  /** The play never got there: it had ended, so the inputs still waiting are judged with the notes in play. */
  readonly ended: boolean;
}

/**
 * The blocks of a replay's chart as one player's judge reaches them, and the inputs that wait for the next one. `channel`
 * is a lane of that player.
 */
export class ReplayBlockWaits {
  private readonly stops: readonly BlockStop[];
  /** The reversals before those of the chart as played, each until the block that changed it, the oldest first. */
  private readonly earlierReversals: readonly { readonly timeUs: number | undefined; readonly untilUs: number }[];
  private readonly reversalTimeUs: number | undefined;
  private cursor = 0;
  private waiting: (WaitingInput & { readonly closed: boolean })[] = [];
  /** The input being judged waited: it counts though the gauge has emptied since it was made. */
  judgesWaitingInput = false;
  /** The chart µs the last inputs that waited were judged at: no later judgment comes before it. */
  judgedAtUs = Number.NEGATIVE_INFINITY;

  constructor({ conditionalBlocks = [], reversalTimeUs }: ReplayChart, channel: string, endUs = Infinity) {
    const stops: BlockStop[] = [];
    // The 2P player's judge stops at the 1P player's blocks too: their branches move the clock of both.
    const clockUs = resolveReplayBlockTimes(conditionalBlocks, '');
    for (const [index, ownUs] of resolveReplayBlockTimes(conditionalBlocks, channel).entries()) {
      const ended = resolveReplayConditionalBranch(conditionalBlocks[index]!, channel) === undefined;
      // The judge never gets to a block past an LR2 negative-BPM reversal, so nothing waits for one.
      if (ownUs > (reversalTimeUs ?? Infinity)) break;
      // A nested block that closed with an outer one is no stop of its own.
      if (ownUs < (stops.at(-1)?.timeUs ?? ownUs)) continue;
      stops.push({ timeUs: ended ? Math.min(ownUs, endUs) : ownUs, ended });
      if (ended) break;
      if (clockUs[index]! > ownUs) stops.push({ timeUs: clockUs[index]!, ended: false });
    }
    this.stops = stops;
    this.reversalTimeUs = reversalTimeUs;
    this.earlierReversals = conditionalBlocks.flatMap(({ previousReversal }, index) =>
      previousReversal === undefined ? [] : [{ timeUs: previousReversal.timeUs, untilUs: clockUs[index]! }],
    );
  }

  /**
   * The chart µs of the LR2 reversal that an input judged at chart µs `viewUs` knows of: a block still ahead then can
   * bring one, take it away or move it ({@link ReplayConditionalBlock.previousReversal}).
   */
  reversalAt(viewUs: number): number | undefined {
    const earlier = this.earlierReversals.find(({ untilUs }) => viewUs < untilUs);
    return earlier === undefined ? this.reversalTimeUs : earlier.timeUs;
  }

  /** The chart µs of the next block, or `undefined` when none is left to wait for. */
  get nextUs(): number | undefined {
    return this.cursor < this.stops.length ? this.stops[this.cursor]!.timeUs : undefined;
  }

  /** Whether an input on one of `lanes` is waiting. An ANY KEY press is on no lane until it is routed. */
  holdsLane(lanes: readonly SimLane[]): boolean {
    if (this.waiting.length === 0) return false;
    return this.waiting.some((input) => input.keys === undefined && input.lanes.some((lane) => lanes.includes(lane)));
  }

  /** ANY KEY: whether a press of one of `keys` is waiting to be routed. */
  holdsKey(keys: readonly string[]): boolean {
    return this.waiting.some((input) => input.keys?.some((key) => keys.includes(key)) === true);
  }

  /** ANY KEY: whether an earlier press is waiting, which may take the note a later one reaches. */
  holdsPress(): boolean {
    return this.waiting.some((input) => input.lanes.length > 0);
  }

  /** Leaves `input` waiting for the next block. One made after judging stopped (`closed`) counts for nothing. */
  add(input: WaitingInput, closed: boolean): void {
    this.waiting.push({ ...input, closed });
  }

  /**
   * Passes the blocks up to `untilUs` and judges the inputs that waited for each, in the order they happened. Each may
   * wait again, for the next one. `settleUntil` settles what fell due before a chart µs. A judgment due in the very last
   * microsecond before the block comes after them, as in the engine, which reaches both in one step.
   */
  pass(untilUs: number, settleUntil: (untilUs: number) => void): void {
    for (let stop = this.stops[this.cursor]; stop !== undefined && stop.timeUs <= untilUs;) {
      if (this.waiting.length > 0) settleUntil(stop.timeUs - 1);
      this.cursor = stop.ended ? this.stops.length : this.cursor + 1;
      this.judge(stop.timeUs);
      stop = this.stops[this.cursor];
    }
  }

  /** Judges the inputs still waiting as the play stops at `atUs`, with the notes then in play. */
  abandon(atUs: number): void {
    this.cursor = this.stops.length;
    this.judge(atUs);
  }

  private judge(atUs: number): void {
    if (this.waiting.length === 0) return;
    const { waiting } = this;
    this.waiting = [];
    this.judgedAtUs = atUs;
    for (const { judge, closed } of waiting) {
      this.judgesWaitingInput = !closed;
      judge(atUs);
    }
    this.judgesWaitingInput = false;
  }
}

/**
 * ANY KEY: the mines that passed while a press waited for its lane. The press holds its lane from its own instant on, so
 * they are checked again once it has one, as the engine does (`reopenRetiredLandmines` and `processLandminePassage`).
 */
export class ReopenedMines {
  private mines: { readonly lane: SimLane; readonly mine: SimMine }[] = [];
  private holds: { readonly lane: SimLane; readonly key: string; readonly fromUs: number; untilUs: number }[] = [];
  private readonly deadlineUs: (mine: SimMine) => number;

  /** `deadlineUs` reads the chart µs a mine leaves its lane at. */
  constructor(deadlineUs: (mine: SimMine) => number) {
    this.deadlineUs = deadlineUs;
  }

  /** Puts back the mines of `lanes` that left at or after `sinceUs` without going off. */
  reopen(lanes: readonly SimLane[], sinceUs: number): void {
    for (const lane of lanes) {
      for (const mine of lane.mines) {
        if (!mine.applied || mine.detonated === true || this.deadlineUs(mine) < sinceUs) continue;
        mine.applied = false;
        lane.mineCursor = 0;
        this.mines.push({ lane, mine });
      }
    }
  }

  /** The key of a press that waited holds `lanes` down from `fromUs` on. */
  hold(lanes: readonly SimLane[], key: string, fromUs: number): void {
    for (const lane of lanes) this.holds.push({ lane, key, fromUs, untilUs: Number.POSITIVE_INFINITY });
  }

  /** The key came up at `atUs`. */
  release(key: string, atUs: number): void {
    for (const hold of this.holds) if (hold.key === key) hold.untilUs = Math.min(hold.untilUs, atUs);
  }

  /** Whether the key of a press that waited held `lane` as chart µs `atUs` passed. */
  wasHeld(lane: SimLane, atUs: number): boolean {
    return this.holds.some((hold) => hold.lane === lane && hold.fromUs <= atUs && atUs < hold.untilUs);
  }

  /** Sets off the mines before `untilUs` whose lane was held as they passed, and settles those that have left by then. */
  settle(untilUs: number, detonate: (mine: SimMine) => void): void {
    this.mines = this.mines.filter(({ lane, mine }) => {
      const { timeUs } = mine;
      if (timeUs >= untilUs) return true;
      if (this.wasHeld(lane, timeUs)) detonate(mine);
      if (this.deadlineUs(mine) >= untilUs) return true;
      mine.applied = true;
      return false;
    });
  }

  /** Settles every mine left: the inputs that waited are all judged. */
  settleAll(detonate: (mine: SimMine) => void): void {
    this.settle(Number.POSITIVE_INFINITY, detonate);
    this.holds = [];
  }

  /** The lane of a mine still to be settled, if there is one. */
  get pendingLane(): SimLane | undefined {
    return this.mines.length === 0 ? undefined : this.mines[0]!.lane;
  }
}
