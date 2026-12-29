import { resolveModifierLanes, collectModifierTimelines } from './chart-modifier-timelines.ts';
import type { LongNoteMode, ResolvedChart } from '@be-music/chart-model';
import type { BeMusicConditionalTag } from '@be-music/chart-source';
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
  /** The `#CONDITIONAL` branch the note is in, whose lane and time another branch's note can share. */
  conditional?: BeMusicConditionalTag;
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
  } = {},
): number {
  if (mode !== 'ADD_LN' && mode !== 'ADD_CN' && mode !== 'ADD_HCN' && mode !== 'ADD_ALL')
    throw new RangeError('Unsupported long-note addition mode.');
  const addedMode: LongNoteMode = mode === 'ADD_LN' ? 1 : mode === 'ADD_CN' ? 2 : 3;
  const lanes = resolveModifierLanes(resolved, options.laneModeExtension);
  const timelines = collectModifierTimelines(resolved, lanes);
  const rate = clampLongNoteRate(options.rate ?? 1);
  const occupied = new Map<number, Set<string>>();
  const heads = new Map<number, Map<string, TimedPlayableNote>>();
  const occupy = (beat: number, channel: string): void => {
    const cells = occupied.get(beat) ?? new Set<string>();
    cells.add(channel);
    occupied.set(beat, cells);
  };
  for (const note of notes) {
    occupy(note.beat, note.channel);
    const row = heads.get(note.beat) ?? new Map<string, TimedPlayableNote>();
    row.set(note.channel, note);
    heads.set(note.beat, row);
    if (note.endBeat !== undefined) occupy(note.endBeat, note.channel);
  }
  for (const mine of resolved.mines) occupy(mine.beat, mine.channel);
  const lr2 = options.lr2AddLongNotes;
  const recorded = new Map<string, LongNotePlacement[]>();
  for (const placement of options.placements ?? []) {
    const key = `${placement.sourceChannel}:${placement.timeUs}`;
    const cell = recorded.get(key);
    const fits = mode === 'ADD_ALL' || placement.lnMode === addedMode;
    if (
      !/^[12][0-9A-Z]$/.test(placement.sourceChannel) ||
      !Number.isSafeInteger(placement.timeUs) ||
      !Number.isSafeInteger(placement.endTimeUs) ||
      placement.endTimeUs <= placement.timeUs ||
      ![1, 2, 3].includes(placement.lnMode) ||
      (lr2 === undefined && (!fits || cell !== undefined))
    )
      throw new RangeError('Invalid recorded long-note addition placement.');
    if (!fits) continue;
    if (cell) cell.push(placement);
    else recorded.set(key, [placement]);
  }
  const additions: LongNoteAddition[] = [];
  for (let index = 0; index < timelines.length - 1; index += 1) {
    const row = timelines[index]!,
      next = timelines[index + 1]!;
    for (const lane of lanes) {
      const note = heads.get(row.beat)?.get(lane);
      if (!note || (note.endBeat !== undefined && note.endBeat > note.beat) || occupied.get(next.beat)?.has(lane))
        continue;
      const key = `${lane}:${Math.round(note.seconds * 1e6)}`;
      const cell = recorded.get(key);
      const placement = cell && (cell.find((entry) => isSameBranch(entry.conditional, note)) ?? cell[0]);
      if (options.placements !== undefined) {
        if (!placement) continue;
        const nextTimeUs = Math.round(resolved.timing.beatToSeconds(next.beat) * 1e6);
        if (lr2 !== undefined) {
          // LR2 lengthens an added long note and never shortens it.
          if (rate === 0 || placement.endTimeUs < nextTimeUs) continue;
        } else if (placement.endTimeUs !== nextTimeUs) {
          throw new RangeError('Recorded long-note addition tail is not the next source timeline.');
        }
        recorded.delete(key);
      } else {
        const draw = options.random?.();
        if (draw === undefined || !Number.isFinite(draw) || draw < 0 || draw >= 1)
          throw new RangeError('Long-note addition requires supplied randomness in [0, 1) or recorded placements.');
        if (!(draw < rate)) continue;
      }
      let lnMode = placement?.lnMode ?? addedMode;
      if (mode === 'ADD_ALL' && options.placements === undefined) {
        const draw = options.random?.();
        if (draw === undefined || !Number.isFinite(draw) || draw < 0 || draw >= 1)
          throw new RangeError('Mixed long-note type randomness must be in [0, 1).');
        lnMode = (Math.floor(draw * 3) + 1) as LongNoteMode;
      }
      additions.push({ note, beat: next.beat, seconds: resolved.timing.beatToSeconds(next.beat), lnMode });
      occupy(next.beat, lane);
    }
  }
  if (
    lr2 === undefined &&
    (recorded.size > 0 || (options.placements !== undefined && rate === 0 && additions.length > 0))
  )
    throw new RangeError('Recorded long-note addition head is not an eligible source note.');
  const made =
    lr2?.rate === 100 && options.placements !== undefined
      ? dropLR2LastHolds(resolved, notes, additions, options.placements, lr2.keyLanes)
      : additions;
  for (const { note, beat, seconds, lnMode } of made) {
    note.endBeat = beat;
    note.endSeconds = seconds;
    note.longNoteMode = lnMode;
    note.generatedLongNote = true;
  }
  return made.length;
}

function isSameBranch(tag: BeMusicConditionalTag | undefined, note: TimedPlayableNote): boolean {
  const own = note.event.prepared?.conditional;
  return tag?.block === own?.block && tag?.branch === own?.branch;
}

/** A long note to make: the note it is made of, and where it ends. */
interface LongNoteAddition {
  readonly note: TimedPlayableNote;
  readonly beat: number;
  readonly seconds: number;
  readonly lnMode: LongNoteMode;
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
