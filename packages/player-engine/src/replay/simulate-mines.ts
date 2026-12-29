import type { RulesetConfig } from './rulesets.ts';
import {
  findWaitingNoteAtOrBefore,
  isInView,
  isUndecided,
  minesAhead,
  SEES_EVERY_BRANCH,
  type SimLane,
  type SimMine,
  type SimNote,
  type SimView,
} from './simulate-lane.ts';
import type { PressReach } from './simulate-select.ts';

/**
 * Which mines and KaleidBeat potions a press of the replay simulator (`simulate.ts`) meets, as the engine's judge core
 * decides it (`core/judge-core-mines.ts`).
 */

/** A press on its way to the mines of its lanes. */
export interface MinePress extends PressReach {
  readonly lanes: readonly SimLane[];
  /** False past an LR2 negative-BPM reversal, where no press reaches a mine. */
  readonly minesLive: boolean;
}

/** What the mines of its lanes did with a press. */
export interface MinePressResult {
  readonly goOff: readonly SimMine[];
  /** The lanes whose press a mine took: it judges no note there. */
  readonly absorbed: readonly SimLane[];
}

const NOTHING: MinePressResult = { goOff: [], absorbed: [] };

/** Whether a press can meet mines at all: under LR2's rule, or by the chart's `#OPTION STRICTMINE`. */
function mayPressMines({ mineTrigger, strictMine }: RulesetConfig): boolean {
  return mineTrigger === 'press-ahead-or-hold' || strictMine === true;
}

/** Whether a mine that crosses the line behind an unjudged note waits for that note to leave the lane: LR2's rule. */
export function minesWaitBehindNotes({ mineTrigger, strictMine }: RulesetConfig): boolean {
  return mineTrigger === 'press-ahead-or-hold' && strictMine !== true;
}

/** Whether a press can take `mine`: a potion only under `STRICTMINE`. */
function isPressable(config: RulesetConfig, mine: SimMine): boolean {
  return mine.potion !== true || config.strictMine === true;
}

/** The chart µs `mine` leaves its lane at: `STRICTMINE` keeps it through the late GREAT window. */
export function mineDeadlineUs(config: RulesetConfig, { timeUs }: SimMine): number {
  return timeUs - (config.strictMine === true ? config.windowsAt(timeUs).note.judges[1][0] : 0);
}

/**
 * What the mines of its lanes do with `press` (the engine's `pressLandmines`), or `undefined` when a `#CONDITIONAL` block
 * ahead decides it: nothing goes off then.
 */
export function pressMines(
  config: RulesetConfig,
  press: MinePress,
  reversalUs: number | undefined,
): MinePressResult | undefined {
  if (!press.minesLive || !mayPressMines(config)) return NOTHING;
  // The replay says the press did not wait: no block ahead decided what its lanes had for it.
  if (press.waits === false)
    return pressMines(config, { ...press, waits: undefined, decidedUs: SEES_EVERY_BRANCH }, reversalUs);
  const { timeUs } = press;
  const taking: SimMine[] = [];
  const absorbed: SimLane[] = [];
  for (const lane of press.lanes) {
    const ahead = minesAhead(lane, press, reversalUs).filter(
      (mine) => isPressable(config, mine) && (mine.timeUs >= timeUs || mineDeadlineUs(config, mine) > timeUs),
    );
    if (lane.hold !== undefined) {
      // LR2 has no mine inside a long note; one that a replay recorded goes off, and the press stays with the long note.
      const { endTimeUs = lane.hold.note.timeUs } = lane.hold.note;
      if (config.strictMine === true) continue;
      taking.push(...ahead.filter((mine) => mine.timeUs <= endTimeUs && !isUndecided(mine, press)));
      continue;
    }
    const [front] = ahead;
    if (front === undefined) continue;
    const waiting = findWaitingNoteAtOrBefore(lane, front.timeUs, press);
    if (waiting === 'in-play') continue;
    if (waiting === 'undecided' || isUndecided(front, press)) return undefined;
    taking.push(front);
    absorbed.push(lane);
  }
  // The replay says the press waited, so a mine that would take it whole was not the one ahead for sure.
  const isTaken = (lane: SimLane): boolean => lane.hold !== undefined || absorbed.includes(lane);
  if (press.waits === true && absorbed.length > 0 && press.lanes.every(isTaken)) return undefined;
  const greatUs = press.windows.note.judges[1][1];
  return {
    goOff: taking.filter((mine) => mine.timeUs - timeUs < greatUs && mine.entry?.untilUs === undefined),
    absorbed,
  };
}

/** The first mine left on `lane` at or after the note `consumed` that a press going on from it can meet. */
export function findChainedMine(
  config: RulesetConfig,
  lane: SimLane,
  consumed: SimNote,
  press: MinePress,
  reversalUs: number | undefined,
): SimMine | undefined {
  if (!press.minesLive || !mayPressMines(config)) return undefined;
  return minesAhead(lane, press, reversalUs).find(
    (mine) => mine.timeUs >= consumed.timeUs && isPressable(config, mine),
  );
}

/**
 * Whether `mine`, which has crossed the line, waits for a note of its lane at or before it that is still to be judged
 * (the engine's `waitsBehindNote`).
 */
function waitsBehindNote(config: RulesetConfig, lane: SimLane, mine: SimMine, view: SimView): boolean {
  if (!minesWaitBehindNotes(config) || !isPressable(config, mine)) return false;
  return findWaitingNoteAtOrBefore(lane, mine.timeUs, view) === 'in-play';
}

/** `mine` crosses the line: whether it goes off now. One that waits behind a note is left for {@link settleMinesBehind}. */
export function crossesLine(config: RulesetConfig, lane: SimLane, mine: SimMine, view: SimView): boolean {
  const held = lane.downTokens.size > 0;
  if (waitsBehindNote(config, lane, mine, view)) {
    mine.behindNote = { held };
    return false;
  }
  return held;
}

/**
 * Settles the mines of `lane` that waited behind a note that has left since: each goes off (`detonate`) if the lane is
 * held (`isHeld`), and passes otherwise.
 */
export function settleMinesBehind(
  config: RulesetConfig,
  lane: SimLane,
  view: SimView,
  isHeld: (mine: SimMine) => boolean,
  detonate: (mine: SimMine) => void,
): void {
  for (let index = lane.mineCursor; index < lane.mines.length; index += 1) {
    const mine = lane.mines[index]!;
    if (mine.applied || mine.behindNote === undefined) continue;
    if (waitsBehindNote(config, lane, mine, view)) return;
    if (isHeld(mine) && isInView(mine, view.viewUs)) detonate(mine);
    else mine.applied = true;
  }
}
