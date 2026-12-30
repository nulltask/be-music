import { createBeatAtSecondsResolverFromTimingResolver, type ResolvedChart } from '@be-music/chart-model';
import { resolveReplaySourceChannel } from '../replay/source-channel.ts';
import { addNanasiMines, NANASI_UNITS_PER_BEAT } from './nanasi-add-mine.ts';
import { resolveModifierLanes, collectModifierTimelines, type ModifierTimeline } from './chart-modifier-timelines.ts';
import {
  createTimedLandmineNote,
  toTimedLandmineNote,
  type TimedLandmineNote,
  type TimedPlayableNote,
} from '../playable-notes.ts';

/**
 * `NANASI_ADD` is nanasigroove's ADDMINE (`addNanasiMines`), which a chart's `774:CRAZY_ADDMINE` selects; the others are
 * beatoraja's.
 */
export type MineModifier = 'OFF' | 'REMOVE' | 'ADD_RANDOM' | 'ADD_NEAR' | 'ADD_BLANK' | 'NANASI_ADD';

/** The gauge damage of a mine beatoraja's modifier adds. */
const BEATORAJA_MINE_DAMAGE = 10;

/**
 * Effective mine placements from a replay, the chart's own mines among them; random generation is bypassed when these
 * are supplied.
 */
export interface MinePlacement {
  /** The lane to put the mine on. */
  channel: string;
  /** The lane the mine had before the lane options, when it is not `channel`. */
  sourceChannel?: string;
  timeUs: number;
  /** The beat of its row, when `timeUs` does not tell the row. */
  beat?: number;
  damage?: number;
  silent?: boolean;
}

/**
 * Whether LR2's ADD MINES made this mine of a recorded play that ran with it and with the mine option `mode`. Its mines
 * are silent, as beatoraja's are, but never deal the damage of those.
 */
export function isLR2AddedMine(
  { silent, damage }: Pick<MinePlacement, 'silent' | 'damage'>,
  mode: MineModifier,
): boolean {
  return silent === true && (mode === 'NANASI_ADD' || damage !== BEATORAJA_MINE_DAMAGE);
}

/**
 * beatoraja 0.8.9 MineNoteModifier. Generation visits every decoder timeline in
 * source lane order, including empty measure starts, and reserves LN tails.
 * Its ADD_RANDOM uses an independent unseeded draw per blank cell (> 0.9).
 * The caller supplies that randomness; a replay supplies effective placements.
 */
export function prepareMineModifier(
  resolved: ResolvedChart,
  mode: MineModifier,
  options: {
    laneModeExtension?: string;
    notes?: readonly TimedPlayableNote[];
    random?: () => number;
    placements?: readonly MinePlacement[];
    /**
     * With `placements`: whether LR2's ADD MINES ran after this modifier. Its mines ({@link isLR2AddedMine}) are left out
     * of the placements for its seed to rebuild.
     */
    lr2AddMines?: boolean;
    /** The lanes whose mines the play moves to the background: a replay holds only the added ones, if any. */
    unrecordedLanes?: ReadonlySet<string>;
  } = {},
): { mines: TimedLandmineNote[]; added: readonly TimedLandmineNote[]; changes: number } {
  const original = resolved.mines.map(toTimedLandmineNote);
  if (mode === 'OFF') return { mines: original, added: [], changes: 0 };
  if (mode === 'REMOVE') return { mines: [], added: [], changes: original.length };
  const withAdded = (added: readonly TimedLandmineNote[]) => ({
    mines: [...original, ...added].sort(byRow),
    added,
    changes: added.length,
  });
  const notes = options.notes ?? resolved.notes.map((note) => ({ ...note, judged: false }));
  const lanes = resolveModifierLanes(resolved, options.laneModeExtension);
  const timelines = collectModifierTimelines(resolved, lanes);
  const byRow = (a: TimedLandmineNote, b: TimedLandmineNote): number =>
    a.beat - b.beat || lanes.indexOf(a.channel) - lanes.indexOf(b.channel);
  const rows = new Map(timelines.map((row) => [toMicroseconds(resolved.timing.beatToSeconds(row.beat)), row]));
  // nanasigroove's ADDMINE places mines on a grid of its own, on, between and right beside the source rows.
  const beatAt = mode === 'NANASI_ADD' ? createBeatAtSecondsResolverFromTimingResolver(resolved.timing) : undefined;
  const rowAt = (timeUs: number): ModifierTimeline | undefined =>
    beatAt ? locateNanasiMine(resolved, beatAt, timeUs, rows) : rows.get(timeUs);
  // EXTRA NOTE fills the cells the mines leave open, row by row, so a replay has to tell the row of each mine.
  // Scroll REMOVE takes the beats from the times, so a very fast tempo puts the rows of one microsecond next to nothing
  // apart in beats too.
  const markLostRow = (mine: TimedLandmineNote): TimedLandmineNote => {
    const row = rowAt(toMicroseconds(mine.seconds));
    if (row === undefined || Math.abs(row.beat - mine.beat) > (beatAt ? SAME_BEAT : 0)) mine.recordsBeat = true;
    return mine;
  };
  if (options.placements !== undefined) {
    const placements = takeAuthoredMines(resolved, original, options.placements, options.unrecordedLanes).filter(
      (placement) => options.lr2AddMines !== true || !isLR2AddedMine(placement, mode),
    );
    const rowOf = ({ timeUs, beat }: MinePlacement): ModifierTimeline | undefined => {
      if (beat === undefined || toMicroseconds(resolved.timing.beatToSeconds(beat)) !== timeUs) return rowAt(timeUs);
      const row = findRow(timelines, beat);
      return row ?? (beatAt ? locateRow(resolved, beat) : rowAt(timeUs));
    };
    const added = placements.map((placement) => {
      const row = rowOf(placement);
      if (!row) throw new RangeError('Recorded mine is not on a source timeline.');
      if (
        !/^[12][0-9A-Z]$/.test(placement.channel) ||
        (placement.sourceChannel !== undefined && !/^[12][0-9A-Z]$/.test(placement.sourceChannel))
      )
        throw new RangeError('Invalid recorded mine lane.');
      const damage = placement.damage ?? 4;
      if (!Number.isFinite(damage) || damage < 0) throw new RangeError('Invalid recorded mine damage.');
      // The time the generation gave it, which the recording rounds: LR2's ADD MINES measures from it.
      const rowSeconds = resolved.timing.beatToSeconds(row.beat);
      const seconds = toMicroseconds(rowSeconds) === placement.timeUs ? rowSeconds : placement.timeUs / 1e6;
      return markLostRow(
        makeMine(row, placement.channel, seconds, damage, placement.silent === true, placement.sourceChannel),
      );
    });
    // ADD NEAR and ADD BLANK draw nothing, so what they put on a lane the replay does not record is made again. Where an
    // older replay lacks a long note of the play, a mine can take the place of its hold: the cell is as full.
    if (options.unrecordedLanes !== undefined && (mode === 'ADD_NEAR' || mode === 'ADD_BLANK')) {
      const { mines } = prepareMineModifier(resolved, mode, { ...options, placements: undefined });
      added.push(...mines.filter((mine) => mine.silent && options.unrecordedLanes!.has(mine.channel)));
    }
    return withAdded(added);
  }
  if ((mode === 'ADD_RANDOM' || mode === 'NANASI_ADD') && !options.random)
    throw new RangeError('Mine ADD RANDOM requires supplied randomness or recorded placements.');
  if (mode === 'NANASI_ADD') {
    const noteBeats = new Map<string, number[]>();
    let endBeat = 0;
    for (const row of timelines) endBeat = Math.max(endBeat, row.beat);
    for (const note of notes) {
      endBeat = Math.max(endBeat, note.endBeat ?? note.beat);
      const beats = noteBeats.get(note.channel);
      if (beats) beats.push(note.beat);
      else noteBeats.set(note.channel, [note.beat]);
    }
    const added = addNanasiMines(lanes, noteBeats, endBeat, options.random!).map((mine) =>
      markLostRow(
        makeMine(
          locateRow(resolved, mine.beat),
          mine.lane,
          resolved.timing.beatToSeconds(mine.beat),
          mine.damage,
          false,
        ),
      ),
    );
    return withAdded(added);
  }
  const scoring = new Map<number, (typeof notes)[number][]>();
  for (const note of notes) {
    const row = scoring.get(note.beat);
    if (row) row.push(note);
    else scoring.set(note.beat, [note]);
  }
  const existing = new Map<number, Set<string>>();
  for (const mine of original) {
    const row = existing.get(mine.beat) ?? new Set<string>();
    row.add(mine.channel);
    existing.set(mine.beat, row);
  }
  const held = new Map<string, number>();
  const added: TimedLandmineNote[] = [];
  for (const row of timelines) {
    for (const [lane, end] of held) if (end < row.beat) held.delete(lane);
    const occupied = new Set(existing.get(row.beat));
    for (const note of scoring.get(row.beat) ?? []) {
      occupied.add(note.channel);
      if (note.endBeat !== undefined && note.endBeat > row.beat) held.set(note.channel, note.endBeat);
    }
    // Snapshot before generation: newly inserted mines must not expand ADD NEAR.
    const blank = lanes.map((lane) => !occupied.has(lane) && !held.has(lane));
    for (const [index, lane] of lanes.entries()) {
      if (!blank[index]) continue;
      let add = false;
      if (mode === 'ADD_BLANK') {
        add = true;
      } else if (mode === 'ADD_NEAR') {
        add = (index > 0 && !blank[index - 1]) || (index < lanes.length - 1 && !blank[index + 1]);
      } else {
        const draw = options.random!();
        if (!Number.isFinite(draw) || draw < 0 || draw >= 1) throw new RangeError('Mine randomness must be in [0, 1).');
        add = draw > 0.9;
      }
      if (add)
        added.push(
          markLostRow(makeMine(row, lane, resolved.timing.beatToSeconds(row.beat), BEATORAJA_MINE_DAMAGE, true)),
        );
    }
  }
  return withAdded(added);
}

const toMicroseconds = (seconds: number): number => Math.round(seconds * 1e6);

/** Beats nearer than this are one row: positions that mean the same can differ by a rounding error. */
const SAME_BEAT = 1e-9;

/** The row of `timelines`, which are in beat order, at `beat`: the nearest one of those that count as the same beat. */
function findRow(timelines: readonly ModifierTimeline[], beat: number): ModifierTimeline | undefined {
  let low = 0;
  let high = timelines.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (timelines[middle]!.beat < beat) low = middle + 1;
    else high = middle;
  }
  const distanceTo = (row: ModifierTimeline | undefined): number => (row ? Math.abs(row.beat - beat) : Infinity);
  const [before, after] = [timelines[low - 1], timelines[low]];
  const nearest = distanceTo(before) < distanceTo(after) ? before : after;
  return distanceTo(nearest) <= SAME_BEAT ? nearest : undefined;
}

/**
 * Takes the chart's own mines out of the recorded ones and puts each on its recorded lane: they come from the chart, with
 * the sound and the `#CONDITIONAL` branch a placement does not hold. Returns the placements left, the added mines.
 */
function takeAuthoredMines(
  resolved: ResolvedChart,
  original: readonly TimedLandmineNote[],
  placements: readonly MinePlacement[],
  unrecordedLanes: ReadonlySet<string> | undefined,
): MinePlacement[] {
  const cells = new Map<string, MinePlacement[]>();
  for (const placement of placements) {
    // An added mine can share the cell of the chart's (nanasigroove's ADDMINE), but a silent one never is the chart's.
    if (placement.silent === true) continue;
    const key = `${placement.sourceChannel ?? placement.channel}:${placement.timeUs}`;
    const cell = cells.get(key);
    if (cell) cell.push(placement);
    else cells.set(key, [placement]);
  }
  const authored = new Set<MinePlacement>();
  for (const [index, mine] of original.entries()) {
    if (unrecordedLanes?.has(mine.channel)) continue;
    const cell = cells.get(`${resolveReplaySourceChannel(mine)}:${toMicroseconds(mine.seconds)}`) ?? [];
    const placement = cell.find(({ damage }) => damage === resolved.mines[index]!.damage) ?? cell[0];
    // Left where it is: a battle that copies the chart drops the mines of a lane neither side has, after this. A replay
    // of another chart is refused when its notes are matched.
    if (!placement) continue;
    cell.splice(cell.indexOf(placement), 1);
    authored.add(placement);
    mine.channel = placement.channel;
  }
  return placements.filter((placement) => !authored.has(placement));
}

/**
 * The row of a nanasigroove mine: its position on ADDMINE's grid, else the source row of its time, else that time. A
 * source row less than a microsecond away is another cell, which the mine leaves open.
 */
function locateNanasiMine(
  resolved: ResolvedChart,
  beatAt: (seconds: number) => number,
  timeUs: number,
  rows: ReadonlyMap<number, ModifierTimeline>,
): ModifierTimeline {
  const beat = beatAt(timeUs / 1e6);
  const onGrid = Math.round(beat * NANASI_UNITS_PER_BEAT) / NANASI_UNITS_PER_BEAT;
  if (toMicroseconds(resolved.timing.beatToSeconds(onGrid)) === timeUs) return locateRow(resolved, onGrid);
  return rows.get(timeUs) ?? locateRow(resolved, beat);
}

/** A modifier row at `beat`, with its measure and position, for a mine placed between source rows. */
function locateRow(resolved: ResolvedChart, beat: number): ModifierTimeline {
  const POSITION_STEPS = 1_000_000;
  // The last measure that starts at or before `beat`: a later measure never starts earlier.
  let measure = 0;
  let last = 4999;
  while (measure < last) {
    const middle = Math.ceil((measure + last) / 2);
    if (resolved.beatResolver.measureToBeat(middle, 0) <= beat) measure = middle;
    else last = middle - 1;
  }
  const start = resolved.beatResolver.measureToBeat(measure, 0);
  const length = resolved.beatResolver.measureToBeat(measure + 1, 0) - start;
  const fraction = length > 0 ? Math.min(1 - 1 / POSITION_STEPS, Math.max(0, (beat - start) / length)) : 0;
  return { beat, event: { measure, position: [Math.round(fraction * POSITION_STEPS), POSITION_STEPS] } };
}

function makeMine(
  row: ModifierTimeline,
  channel: string,
  seconds: number,
  damage: number,
  silent: boolean,
  sourceChannel = channel,
): TimedLandmineNote {
  return createTimedLandmineNote(
    {
      measure: row.event.measure,
      position: [...row.event.position],
      channel: `${sourceChannel[0] === '1' ? 'D' : 'E'}${sourceChannel[1]}`,
      value: '0A',
      bmson: { damage },
    },
    channel,
    row.beat,
    seconds,
    silent ? true : undefined,
  );
}
