import type { ResolvedChart, ResolvedNote } from '@be-music/chart-model';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import type { ConditionalPlay, ConditionalPlayNotes } from './conditional-play.ts';
import { chartPosition, isLaneObject, laneObjectKey } from './conditional-shared-objects.ts';
import { isFromBlockOn, keepsJudgedHead } from './conditional-play.ts';
import { toJudgeUs } from './judge-core-score.ts';
import { collectZoneInnerNotes } from './judged-zones.ts';
import { measurePosition } from './scroll-modifier.ts';

/*
 * The notes of a play whose `#CONDITIONAL` blocks change more than their own notes: a long note that began before a block
 * and ends in a branch of it, or notes of several blocks at one place. A tag alone does not tell which of them are in
 * play, so at each choice the play takes them from the chart its branches make, written without blocks.
 */

/** The charts a play settles its notes by after a choice. */
export interface SettledCharts {
  /** The chart of the branches the player took. */
  readonly chart: ResolvedChart;
  /** The chart whose clock the notes are on: `chart` itself, or that of the 1P player, or of the scroll modifier. */
  readonly clock: ResolvedChart;
}

/** Where in the chart a long note ends, whatever the length of its measures. */
export type TailPlace = readonly [measure: number, position: number];

/** What {@link createNoteSettler} works on. */
export interface NoteSettlerInput {
  /** The chart of every branch. */
  readonly all: BeMusicJSON;
  /** The objects of every branch as the chart has them (`PreparedPlaybackChartData.conditionalCandidates`). */
  readonly candidates: ResolvedChart;
  /** Where the tail of a long note lies in the chart, by note, for the clocks to come. */
  readonly tails: Map<object, TailPlace>;
  /** The background sounds that follow this player's branches. */
  readonly sounds?: readonly SettledSound[];
  /** Reads the charts after a choice. */
  readonly resolveCharts: () => SettledCharts;
}

/** A sound of a lane object played in the background. */
export interface SettledSound {
  readonly event: BeMusicEvent;
  /** The object lost its place to another note; else its note was moved to the background. */
  readonly shadowed: boolean;
}

/** How long a long note stays at least when a branch's clock or its end moves the tail to before the judged head. */
export const SHORTEST_LONG_NOTE_SECONDS = 1e-6;

type Note = TimedPlayableNote | TimedLandmineNote;

/** A note with whether the judge judges it; an inner note of a judged FREE ZONE and a dummy note are only drawn. */
interface Candidate {
  readonly note: Note;
  readonly judges: boolean;
}

/** Returns {@link ConditionalPlay.settleNotes} of `conditional`. */
export function createNoteSettler(
  conditional: ConditionalPlay,
  { all, candidates, tails, sounds = [], resolveCharts }: NoteSettlerInput,
): NonNullable<ConditionalPlay['settleNotes']> {
  const blocks = all.prepared!.conditionalBlocks!;
  const charted = new Set(all.events.filter(isLaneObject).map(laneObjectKey));
  const chartedTails = new Set(
    candidates.notes.flatMap(({ event, endSeconds }) =>
      endSeconds === undefined ? [] : [`${laneObjectKey(event)}/${toJudgeUs(endSeconds)}`],
    ),
  );
  /** The object of the chart `event` comes from; `undefined` for one a play option added. */
  const keyOf = (event: BeMusicEvent): string | undefined => {
    const key = laneObjectKey(event);
    if (charted.has(key)) return key;
    // A battle option copies the 1P objects to the 2P lanes.
    const original = laneObjectKey({ ...event, channel: firstPlayerChannel(event.channel) });
    return charted.has(original) ? original : undefined;
  };
  /** The tails moved so far, as they were at the start. */
  const moved = new Map<
    TimedPlayableNote,
    { readonly tail: Pick<TimedPlayableNote, 'endBeat' | 'endSeconds'>; readonly place: TailPlace | undefined }
  >();
  /** The long notes whose tail a play option did not change. */
  let followed: Set<TimedPlayableNote> | undefined;

  const start = (notes: ConditionalPlayNotes): void => {
    for (const [note, { tail, place }] of moved) {
      Object.assign(note, tail);
      if (place !== undefined) tails.set(note, place);
    }
    moved.clear();
    conditional.settledAt?.clear();
    conditional.soundsInPlay?.clear();
    for (const { note } of collectCandidates(notes))
      if (!note.event.prepared?.conditional) delete note.conditionalHidden;
    followed ??= new Set(
      notes.scorableNotes.filter((note) => {
        if (note.endSeconds === undefined || note.generatedLongNote || note.zone || note.judgedZone) return false;
        const key = keyOf(note.event);
        return key !== undefined && chartedTails.has(`${key}/${toJudgeUs(note.endSeconds)}`);
      }),
    );
  };

  return (notes, index) => {
    if (index === undefined) return start(notes);
    const { chart, clock } = resolveCharts();
    const from = blocks[index]!.measure;
    const mines = [chart.mines, chart.potions, chart.dummyNotes];
    const lists: ReadonlyArray<readonly [Iterable<Candidate>, ReadonlyArray<readonly ResolvedNote[]>]> = [
      [judgedCandidates(notes), [chart.notes]],
      [notes.landmineNotes.map((note) => ({ note, judges: true })), mines],
      [notes.invisibleNotes.map((note) => ({ note, judges: true })), [chart.invisibleNotes]],
      [(notes.dummyNotes ?? []).map((note) => ({ note, judges: false })), [chart.dummyNotes]],
    ];
    for (const [played, charts] of lists) {
      const settled = groupByObject(charts.flat());
      const objects = new Map<string, Candidate[]>();
      for (const candidate of played) {
        const { event, channel } = candidate.note;
        const key = chartPosition(event) < from ? undefined : keyOf(event);
        if (key === undefined) continue;
        const object = `${channel[0]}/${key}`;
        const versions = objects.get(object);
        if (versions === undefined) objects.set(object, [candidate]);
        else versions.push(candidate);
      }
      settleObjects(conditional, index, objects, settled);
    }
    settleTails(notes, index, chart, clock);
    settleSounds(chart, from);
  };

  function settleTails(notes: ConditionalPlayNotes, index: number, chart: ResolvedChart, clock: ResolvedChart): void {
    const settled = new Map(chart.notes.map((note) => [laneObjectKey(note.event), note]));
    const block = blocks[index]!;
    const { seconds } = conditional.blocks[index]!;
    for (const note of notes.scorableNotes) {
      if (followed?.has(note) !== true || note.conditionalHidden || conditional.judgedTails?.has(note)) continue;
      const endBeat = settled.get(keyOf(note.event)!)?.endBeat;
      // Without an end in the branches taken, a long note begun before the block goes no further than it.
      if (
        endBeat === undefined &&
        (isFromBlockOn(note, seconds) || !isFromBlockOn({ seconds: note.endSeconds! }, seconds))
      )
        continue;
      const measure = Math.floor(block.measure);
      const place =
        endBeat === undefined
          ? ([measure, block.measure - measure] as const)
          : measurePosition(chart.beatResolver, endBeat);
      const beat = endBeat !== undefined && clock === chart ? endBeat : clock.beatResolver.measureToBeat(...place);
      const end = clock.timing.beatToSeconds(beat);
      if (toJudgeUs(end) === toJudgeUs(note.endSeconds!) && beat === note.endBeat) continue;
      if (!moved.has(note)) {
        const { endBeat: startBeat, endSeconds: startSeconds } = note;
        moved.set(note, { tail: { endBeat: startBeat, endSeconds: startSeconds }, place: tails.get(note) });
      }
      if (note.visibleUntilBeat === note.endBeat) note.visibleUntilBeat = beat;
      note.endBeat = beat;
      note.endSeconds = keepsJudgedHead(conditional, note)
        ? Math.max(end, note.seconds + SHORTEST_LONG_NOTE_SECONDS)
        : end;
      if (tails.has(note)) tails.set(note, place);
    }
  }

  /** A lane object without a note sounds in the background, once however many blocks changed it. */
  function settleSounds(chart: ResolvedChart, from: number): void {
    const inPlay = (conditional.soundsInPlay ??= new Map());
    const heard = new Set<string>();
    const keys = (notes: readonly ResolvedNote[]): Set<string> =>
      new Set(notes.map(({ event }) => laneObjectKey(event)));
    const played = keys(chart.notes);
    const shadowed = keys(chart.shadowedNotes);
    for (const { event, shadowed: isShadowed } of sounds) {
      const key = chartPosition(event) < from ? undefined : keyOf(event);
      if (key === undefined) continue;
      const object = laneObjectKey(event);
      const isHeard = (isShadowed ? shadowed : played).has(key) && !heard.has(object);
      if (isHeard) heard.add(object);
      inPlay.set(event, isHeard);
    }
  }
}

/** Shows the version of each object the chart has, and hides the others and the objects it does not have. */
function settleObjects(
  conditional: ConditionalPlay,
  index: number,
  objects: ReadonlyMap<string, readonly Candidate[]>,
  settled: ReadonlyMap<string, readonly ResolvedNote[]>,
): void {
  const settle = ({ note, judges }: Candidate, shown: boolean): void => {
    if ((note.conditionalHidden !== true) === shown) return;
    if (shown) delete note.conditionalHidden;
    else note.conditionalHidden = true;
    if (judges) note.judged = !shown;
    (conditional.settledAt ??= new Map()).set(note, index);
  };
  // A note judged ahead of the block keeps its place.
  const isJudged = ({ note, judges }: Candidate): boolean => judges && note.judged && note.conditionalHidden !== true;
  const placeOf = ({ note: { channel, event } }: Candidate): string => `${channel}/${chartPosition(event)}`;
  const occupied = new Set([...objects.values()].flat().filter(isJudged).map(placeOf));
  for (const [object, versions] of objects) {
    const charted = settled.get(object.slice(object.indexOf('/') + 1));
    const kept = versions.some(isJudged);
    const picked = charted === undefined || kept ? undefined : pickVersions(versions, charted);
    for (const version of versions) {
      if (kept && isJudged(version)) continue;
      settle(version, picked?.has(versionOf(version)) === true && !occupied.has(placeOf(version)));
    }
  }
}

/** The branch that has the note and its kind: two that no branch alone has can share their tag. */
function versionOf({ note }: Candidate): string {
  const { prepared: { conditional: tag } = {} } = note.event;
  return `${tag === undefined ? '' : `${tag.block}/${tag.branch}`}/${isLong(note)}`;
}

function isLong(note: Note): boolean {
  return 'endBeat' in note && note.endBeat !== undefined;
}

/**
 * The versions of an object nearest to `charted`: of its kind first, with its sounds, and in play already. A lane keeps
 * every mine written at one place, also those written alike, so there can be more than one.
 */
function pickVersions(versions: readonly Candidate[], charted: readonly ResolvedNote[]): ReadonlySet<string> {
  const sounds = (events: readonly BeMusicEvent[] | undefined): string => events?.map(laneObjectKey).join() ?? '';
  const [{ endBeat, soundEvents }] = charted as readonly [ResolvedNote];
  const rankOf = ({ note }: Candidate): number =>
    (isLong(note) === (endBeat !== undefined) ? 4 : 0) +
    (sounds('soundEvents' in note ? note.soundEvents : undefined) === sounds(soundEvents) ? 2 : 0) +
    (note.conditionalHidden === true ? 0 : 1);
  const picked = new Set<string>();
  const ranked = versions
    .map((version) => ({ version, rank: rankOf(version) }))
    .sort((left, right) => right.rank - left.rank);
  let count = 0;
  for (const { version } of ranked) {
    if (count >= charted.length) break;
    const name = versionOf(version);
    if (picked.has(name)) continue;
    picked.add(name);
    count += versions.filter(
      (other) => other.note.channel === version.note.channel && versionOf(other) === name,
    ).length;
  }
  return picked;
}

function groupByObject(notes: readonly ResolvedNote[]): Map<string, ResolvedNote[]> {
  const groups = new Map<string, ResolvedNote[]>();
  for (const note of notes) {
    const key = laneObjectKey(note.event);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [note]);
    else group.push(note);
  }
  return groups;
}

function* judgedCandidates(notes: ConditionalPlayNotes): Generator<Candidate> {
  // The note a judged FREE ZONE is judged as stands for its column, which has the object.
  for (const note of notes.scorableNotes) if (note.zone === undefined) yield { note, judges: true };
  for (const note of collectZoneInnerNotes(notes.scorableNotes)) yield { note, judges: false };
}

function* collectCandidates(notes: ConditionalPlayNotes): Generator<Candidate> {
  yield* judgedCandidates(notes);
  for (const list of [notes.landmineNotes, notes.invisibleNotes, notes.dummyNotes ?? []])
    for (const note of list) yield { note, judges: true };
}

/** The 1P lane channel a battle option copied a 2P one from. */
function firstPlayerChannel(channel: string): string {
  const first = { 2: '1', 4: '3', 6: '5', E: 'D' }[channel[0]!.toUpperCase()];
  return first === undefined ? channel : first + channel.slice(1);
}
