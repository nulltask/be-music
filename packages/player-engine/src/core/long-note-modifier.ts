import { resolveModifierLanes, collectModifierTimelines } from './chart-modifier-timelines.ts';
import { rankAlternates } from './conditional-shared-objects.ts';
import type { LongNoteMode, ResolvedChart } from '@be-music/chart-model';
import type { BMSConditionalBlock, BeMusicConditionalTag } from '@be-music/chart-source';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { resolveLR2ManiaEndSeconds, resolveRecordedLR2ManiaEndSeconds } from './lr2-mania-chart.ts';

/**
 * Applies the source's head-only modifier to fresh play notes, retaining the head's keysound and timing. A FREE ZONE has
 * a tail but is no long note, judged or not, and stays as it is.
 */
export function removeLongNoteTails(
  notes: TimedPlayableNote[],
  mode: 'OFF' | 'LEGACY' | 'REMOVE',
  chartLNMode: LongNoteMode,
): number {
  if (mode === 'OFF') return 0;
  let changed = 0;
  for (const note of notes) {
    if (note.endSeconds === undefined || note.endSeconds <= note.seconds) continue;
    if (note.freeZone === true || note.judgedZone === true) continue;
    if (mode === 'LEGACY' && (note.longNoteMode ?? chartLNMode) !== 2) continue;
    // Assign rather than `delete`, which would drop the note into dictionary mode.
    note.endSeconds = undefined;
    note.endBeat = undefined;
    note.longNoteMode = undefined;
    note.visibleUntilBeat = undefined;
    note.tailRemoved = true;
    changed += 1;
  }
  return changed;
}

export type LongNoteModifier = 'OFF' | 'LEGACY' | 'REMOVE' | 'ADD_LN' | 'ADD_CN' | 'ADD_HCN' | 'ADD_ALL';

/** Recorded head identity and generated endpoint, before lane transforms. */
export interface LongNotePlacement {
  sourceChannel: string;
  timeUs: number;
  endTimeUs: number;
  lnMode: LongNoteMode;
  /**
   * The `#CONDITIONAL` branch the note is in, whose lane and time another branch's note can share, and the number of the
   * note among those of the tag there (`rankAlternates`), absent for the first.
   */
  conditional?: BeMusicConditionalTag & { alternate?: number };
  /**
   * The number of a note without a tag among those that share its lane and its microsecond, 0 for the first. Absent where
   * the replay does not tell.
   */
  alternate?: number;
}

/** Source PlayerConfig default 1.0, validation range 0..1. */
export function clampLongNoteRate(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
}

/**
 * beatoraja 0.8.9: replace an eligible NormalNote with an LN ending on the immediately
 * following decoder timeline, if that cell is empty. The supplied notes are fresh mutable
 * playback objects; the source chart and source events remain unchanged.
 */
export function addLongNotes(
  resolved: ResolvedChart,
  notes: TimedPlayableNote[],
  mode: Extract<LongNoteModifier, `ADD_${string}`>,
  options: {
    rate?: number;
    random?: () => number;
    laneModeExtension?: string;
    placements?: readonly LongNotePlacement[];
    /**
     * With `placements`: the rate LR2's ADD LONGNOTES ran at after this modifier, on the key lanes. LR2 marks the long
     * notes it makes as this modifier does, and lengthens these: only the additions are taken from the placements.
     */
    lr2AddLongNotes?: { readonly rate: number; readonly keyLanes: ReadonlySet<string> };
    /** The clocks of the `#CONDITIONAL` branches that change the tempo (`PreparedPlaybackChartData.conditionalTimings`). */
    branchTimings?: ReadonlyMap<number, ReadonlyMap<number, ResolvedChart['timing']>> | undefined;
    /** The chart's `#CONDITIONAL` blocks, which the tags of its notes index. */
    conditionalBlocks?: readonly BMSConditionalBlock[] | undefined;
  } = {},
): number {
  if (mode !== 'ADD_LN' && mode !== 'ADD_CN' && mode !== 'ADD_HCN' && mode !== 'ADD_ALL')
    throw new RangeError('Unsupported long-note addition mode.');
  const addedMode: LongNoteMode = mode === 'ADD_LN' ? 1 : mode === 'ADD_CN' ? 2 : 3;
  const lanes = resolveModifierLanes(resolved, options.laneModeExtension);
  const timelines = collectModifierTimelines(resolved, lanes);
  const rate = clampLongNoteRate(options.rate ?? 1);
  const occupied = new Map<number, Set<string>>();
  // The last note of a cell is the one there, as LR2's EXTRA MODE can put two in one. The branches of a `#CONDITIONAL`
  // block can each have their own, and so can a way for several blocks to take theirs (`unpickedBranch`).
  const isUnpicked = ({ event: { prepared: { conditional: tag } = {} } }: TimedPlayableNote): boolean =>
    tag !== undefined && tag.branch > (options.conditionalBlocks?.[tag.block]?.branches.length ?? Infinity);
  const heads = new Map<number, Map<string, TimedPlayableNote[]>>();
  const occupy = (beat: number, channel: string): void => {
    const cells = occupied.get(beat) ?? new Set<string>();
    cells.add(channel);
    occupied.set(beat, cells);
  };
  for (const note of notes) {
    occupy(note.beat, note.channel);
    const row = heads.get(note.beat) ?? new Map<string, TimedPlayableNote[]>();
    const tag = note.event.prepared?.conditional;
    const others = (row.get(note.channel) ?? []).filter((other) => isUnpicked(other) || !isSameBranch(tag, other));
    row.set(note.channel, [...others, note]);
    heads.set(note.beat, row);
    if (note.endBeat !== undefined) occupy(note.endBeat, note.channel);
  }
  for (const mine of resolved.mines) occupy(mine.beat, mine.channel);
  const lr2 = options.lr2AddLongNotes;
  const candidates: LongNoteCandidate[] = [];
  for (let index = 0; index < timelines.length - 1; index += 1) {
    const { beat } = timelines[index + 1]!;
    for (const lane of lanes) {
      if (occupied.get(beat)?.has(lane)) continue;
      const versions = heads
        .get(timelines[index]!.beat)
        ?.get(lane)
        ?.filter((note) => note.endBeat === undefined || note.endBeat <= note.beat);
      if (!versions?.length) continue;
      candidates.push({
        beat,
        versions: versions.map((note) => {
          const tag = note.event.prepared?.conditional;
          const timing = (tag && options.branchTimings?.get(tag.block)?.get(tag.branch)) ?? resolved.timing;
          return { note, beat, seconds: timing.beatToSeconds(beat) };
        }),
      });
    }
  }
  const additions =
    options.placements === undefined
      ? drawLongNotes(candidates, mode, addedMode, rate, options.random)
      : placeLongNotes(candidates, mode, addedMode, rate, options.placements, lr2 !== undefined, rankAlternates(notes));
  const made =
    lr2?.rate === 100 && options.placements !== undefined
      ? dropLR2LastHolds(resolved, notes, additions, options.placements, lr2.keyLanes)
      : additions;
  let changes = 0;
  for (const { note, beat, seconds, lnMode } of made) {
    // A STOP that takes time back can put the next timeline no later than the head. A long note without a length plays
    // as a tap, so the note stays one.
    if (seconds <= note.seconds) continue;
    changes += 1;
    note.endBeat = beat;
    note.endSeconds = seconds;
    note.longNoteMode = lnMode;
    note.generatedLongNote = true;
  }
  return changes;
}

/** A tap that a long note can be made of, and where it would end. */
interface LongNoteHead {
  readonly note: TimedPlayableNote;
  readonly beat: number;
  readonly seconds: number;
}

/** A cell with an empty one after it: the taps the branches have there, which are made long notes together. */
interface LongNoteCandidate {
  readonly beat: number;
  readonly versions: readonly LongNoteHead[];
}

/** A long note to make. */
interface LongNoteAddition extends LongNoteHead {
  readonly lnMode: LongNoteMode;
}

type LongNoteAdditionMode = Extract<LongNoteModifier, `ADD_${string}`>;

function drawLongNotes(
  candidates: readonly LongNoteCandidate[],
  mode: LongNoteAdditionMode,
  addedMode: LongNoteMode,
  rate: number,
  random: (() => number) | undefined,
): LongNoteAddition[] {
  return candidates.flatMap(({ versions }) => {
    const draw = random?.();
    if (draw === undefined || !Number.isFinite(draw) || draw < 0 || draw >= 1)
      throw new RangeError('Long-note addition requires supplied randomness in [0, 1) or recorded placements.');
    if (!(draw < rate)) return [];
    let lnMode = addedMode;
    if (mode === 'ADD_ALL') {
      const kind = random?.();
      if (kind === undefined || !Number.isFinite(kind) || kind < 0 || kind >= 1)
        throw new RangeError('Mixed long-note type randomness must be in [0, 1).');
      lnMode = (Math.floor(kind * 3) + 1) as LongNoteMode;
    }
    return versions.map((version) => ({ ...version, lnMode }));
  });
}

/**
 * The long notes of a recorded play. A cell of a replay is a lane and a microsecond, which several taps can share: the
 * versions of the branches, and notes that a high tempo puts next to each other. A placement goes to the tap of its
 * branch that ends where it does, and to no other than the one it numbers.
 */
function placeLongNotes(
  candidates: readonly LongNoteCandidate[],
  mode: LongNoteAdditionMode,
  addedMode: LongNoteMode,
  rate: number,
  placements: readonly LongNotePlacement[],
  lengthened: boolean,
  ranks: ReadonlyMap<TimedPlayableNote, number>,
): LongNoteAddition[] {
  const recorded = new Map<string, LongNotePlacement[]>();
  for (const placement of placements) {
    const fits = mode === 'ADD_ALL' || placement.lnMode === addedMode;
    if (
      !/^[12][0-9A-Z]$/.test(placement.sourceChannel) ||
      !Number.isSafeInteger(placement.timeUs) ||
      !Number.isSafeInteger(placement.endTimeUs) ||
      placement.endTimeUs < placement.timeUs ||
      ![1, 2, 3].includes(placement.lnMode) ||
      (!lengthened && !fits)
    )
      throw new RangeError('Invalid recorded long-note addition placement.');
    if (!fits) continue;
    const key = `${placement.sourceChannel}:${placement.timeUs}`;
    const cell = recorded.get(key);
    if (cell) cell.push(placement);
    else recorded.set(key, [placement]);
  }
  if (rate === 0) {
    if (recorded.size > 0 && !lengthened) throw new RangeError(INELIGIBLE_HEAD);
    return [];
  }
  const heads = candidates.flatMap(({ versions }) => versions);
  const made = new Map<LongNoteHead, LongNoteAddition>();
  const keyOf = ({ note }: LongNoteHead): string => `${note.channel}:${toMicroseconds(note.seconds)}`;
  const take = (head: LongNoteHead, ofBranch: boolean, numbered = true): void => {
    const cell = recorded.get(keyOf(head));
    if (cell === undefined || made.has(head)) return;
    const endTimeUs = toMicroseconds(head.seconds);
    const index = cell.findIndex(
      (placement) =>
        // LR2 lengthens an added long note and never shortens it.
        (lengthened ? placement.endTimeUs >= endTimeUs : placement.endTimeUs === endTimeUs) &&
        (placement.alternate === undefined ||
          (numbered ? placement.alternate === ranks.get(head.note) : placement.alternate > ranks.get(head.note)!)) &&
        (!ofBranch || isSameVersion(placement.conditional, head.note, ranks.get(head.note)!)),
    );
    if (index < 0) return;
    made.set(head, { ...head, lnMode: cell[index]!.lnMode });
    cell.splice(index, 1);
  };
  for (const head of heads) take(head, true);
  for (const head of heads) take(head, false);
  // The recorded numbers count the notes that EXTRA NOTE put in the cell after this modifier, too.
  for (const head of heads) take(head, false, false);
  if (!lengthened && [...recorded.values()].some((cell) => cell.length > 0)) {
    const isKnown = heads.some((head) => (recorded.get(keyOf(head))?.length ?? 0) > 0);
    throw new RangeError(
      isKnown ? 'Recorded long-note addition tail is not the next source timeline.' : INELIGIBLE_HEAD,
    );
  }
  return heads.flatMap((head) => made.get(head) ?? []);
}

const INELIGIBLE_HEAD = 'Recorded long-note addition head is not an eligible source note.';

function isSameBranch(tag: BeMusicConditionalTag | undefined, note: TimedPlayableNote): boolean {
  const own = note.event.prepared?.conditional;
  return tag?.block === own?.block && tag?.branch === own?.branch;
}

/** Whether a placement with `tag` is of `note`, which is the `rank`th note of that tag in its cell. */
function isSameVersion(tag: LongNotePlacement['conditional'], note: TimedPlayableNote, rank: number): boolean {
  return isSameBranch(tag, note) && (tag === undefined || (tag.alternate ?? 0) === rank);
}

/**
 * The additions of a recorded play whose LR2 ADD LONGNOTES ran at a rate of 100, without those that LR2 made instead.
 *
 * LR2 gives its long notes mode 1, so one on a key lane that reaches the next timeline looks the same whichever made it.
 * It plays the same too, but for one thing: at 100 LR2 holds the last note of a lane to the end of the chart, which an
 * addition past the last note moves. The recorded ends tell where it was.
 */
function dropLR2LastHolds(
  resolved: ResolvedChart,
  notes: readonly TimedPlayableNote[],
  additions: readonly LongNoteAddition[],
  placements: readonly LongNotePlacement[],
  keyLanes: ReadonlySet<string>,
): readonly LongNoteAddition[] {
  const isEither = ({ note, lnMode }: LongNoteAddition): boolean => lnMode === 1 && keyLanes.has(note.channel);
  const known = [...notes, ...additions.filter((addition) => !isEither(addition))];
  const end = resolveRecordedLR2ManiaEndSeconds(resolved, known, placements, keyLanes);
  // Without one, no lane's last note was held to the end of the chart, and it does not matter where that was.
  if (end === undefined) return additions;
  const moves = ({ seconds }: LongNoteAddition): boolean =>
    toMicroseconds(resolveLR2ManiaEndSeconds(resolved, [{ seconds, endSeconds: undefined }])) > toMicroseconds(end);
  return additions.filter((addition) => !isEither(addition) || !moves(addition));
}

const toMicroseconds = (seconds: number): number => Math.round(seconds * 1e6);
