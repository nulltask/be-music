import type { ResolvedChart, ResolvedNote } from '@be-music/chart-model';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { judgedZoneLane } from '../ruleset/judged-zone.ts';
import { unpickedBranch } from './conditional-branches.ts';
import type { ConditionalPlay, ConditionalPlayNotes } from './conditional-play.ts';
import {
  chartPosition,
  createDecidingBlockReader,
  findDecidingBranch,
  isLaneObject,
  laneObjectKey,
  taggedKey,
} from './conditional-shared-objects.ts';
import { endBehindHead, isFromBlockOn, isJudgedInPlay, keepsJudgedHead } from './conditional-play.ts';
import { collectZoneInnerNotes, moveJudgedZoneNotes } from './judged-zones.ts';
import { listJudgeNotes, type JudgeListField } from './note-lists.ts';
import { withPlacedNote, type NoteWithState, type PlacedNote, type PlacedPlayableNote } from './note-state.ts';
import { measurePosition } from './scroll-modifier.ts';
import { toMicroseconds } from '../microseconds.ts';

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

type Note = TimedPlayableNote | TimedLandmineNote;

/**
 * A note of the play, by the object the chart has. `judges` tells whether the judge judges it; an inner note of a judged
 * FREE ZONE, a dummy note and a FREE ZONE note of `17` or `27` are only drawn.
 */
interface Candidate extends NoteWithState {
  readonly judges: boolean;
}

/** Returns {@link ConditionalPlay.settleNotes} of `conditional`. */
export function createNoteSettler(
  conditional: ConditionalPlay,
  { all, candidates, tails, sounds = [], resolveCharts }: NoteSettlerInput,
): NonNullable<ConditionalPlay['settleNotes']> {
  const blocks = all.prepared!.conditionalBlocks!;
  const charted = new Map<string, BeMusicEvent[]>();
  for (const event of all.events.filter(isLaneObject)) {
    const key = laneObjectKey(event);
    const same = charted.get(key);
    if (same === undefined) charted.set(key, [event]);
    else same.push(event);
  }
  const chartedTails = new Set(
    candidates.notes.flatMap(({ event, endSeconds }) =>
      endSeconds === undefined ? [] : [`${laneObjectKey(event)}/${toMicroseconds(endSeconds)}`],
    ),
  );
  /** The object of the chart `event` comes from; `undefined` for one the chart has not. */
  const keyOf = (event: BeMusicEvent): string | undefined => {
    const key = laneObjectKey(event);
    if (charted.has(key)) return key;
    // A battle option copies the 1P objects to the 2P lanes.
    const original = laneObjectKey({ ...event, channel: firstPlayerChannel(event.channel) });
    return charted.has(original) ? original : undefined;
  };
  const { notes, mines, potions, dummyNotes, invisibleNotes, shadowedNotes } = candidates;
  const chartedVersions = new Set(
    [notes, mines, potions, dummyNotes, invisibleNotes, shadowedNotes].flat().map(({ event }) => taggedKey(event)),
  );
  /**
   * {@link keyOf} of a note; `undefined` for one a play option added or made of another object, which can look like an
   * object of the chart: LR2's ADD MINES gives a mine its value, and EXTRA MODE makes long-note objects taps.
   */
  const objectKeyOf = (note: Pick<Note, 'event'>): string | undefined => {
    if ('silent' in note && note.silent === true) return undefined;
    const key = keyOf(note.event);
    return key !== undefined && chartedVersions.has(taggedKey(note.event, key)) ? key : undefined;
  };
  conditional.readDecidingBlocks = createDecidingBlocksReader(all, conditional, (note) =>
    charted.get(objectKeyOf(note) ?? ''),
  );
  /** The tails moved so far, as they were at the start. */
  const moved = new Map<
    PlacedPlayableNote,
    { readonly tail: Pick<TimedPlayableNote, 'endBeat' | 'endSeconds'>; readonly place: TailPlace | undefined }
  >();
  /** The long notes whose tail a play option did not change. */
  let followed: Set<PlacedPlayableNote> | undefined;

  const start = (notes: ConditionalPlayNotes): void => {
    for (const [note, { tail, place }] of moved) {
      Object.assign(note, tail);
      if (place !== undefined) tails.set(note, place);
    }
    moved.clear();
    moveJudgedZoneNotes(notes.scorableNotes);
    for (const { notes: list } of listJudgeNotes(notes))
      for (const note of list) if (!note.event.prepared?.conditional) delete note.conditionalHidden;
    followed ??= new Set(
      notes.scorableNotes
        .map((judged) => withPlacedNote(judged).note)
        .filter((note) => {
          if (note.endSeconds === undefined || note.generatedLongNote) return false;
          const key = keyOf(note.event);
          return key !== undefined && chartedTails.has(`${key}/${toMicroseconds(note.endSeconds)}`);
        }),
    );
  };

  return (notes, index) => {
    if (index === undefined) return start(notes);
    const { chart, clock } = resolveCharts();
    const from = blocks[index]!.measure;
    const mines = [chart.mines, chart.potions, chart.dummyNotes];
    // The inner notes of the zones are settled with the judged notes: a tap is the one or the other by the branch.
    const lists = {
      scorableNotes: [
        judgedCandidates(notes),
        [releaseTapsOfPastZones(notes, chart.notes, conditional.blocks[index]!)],
      ],
      landmineNotes: [notes.landmineNotes.map((note) => ownCandidate(note, true)), mines],
      invisibleNotes: [notes.invisibleNotes.map((note) => ownCandidate(note, true)), [chart.invisibleNotes]],
      dummyNotes: [(notes.dummyNotes ?? []).map((note) => ownCandidate(note, false)), [chart.dummyNotes]],
      freeZoneNotes: [(notes.freeZoneNotes ?? []).map((note) => ownCandidate(note, false)), [chart.notes]],
    } satisfies Record<
      Exclude<JudgeListField, 'zoneInnerNotes'>,
      [played: Iterable<Candidate>, charts: ReadonlyArray<readonly ResolvedNote[]>]
    >;
    for (const [played, charts] of Object.values(lists)) {
      const settled = groupByObject(charts.flat());
      const objects = new Map<string, Candidate[]>();
      const occupied = new Set<string>();
      for (const candidate of played) {
        const { event, channel } = candidate.note;
        if (chartPosition(event) < from) continue;
        const key = objectKeyOf(candidate.note);
        // One judged ahead of the block keeps its place, also when a play option made another object of it.
        const keepsPlace = key !== undefined || conditional.run.earlyHeads.get(candidate.state) === 'keep';
        if (keepsPlace && isJudgedCandidate(candidate)) occupied.add(placeOf(candidate));
        if (key === undefined) continue;
        const object = `${channel[0]}/${key}`;
        const versions = objects.get(object);
        if (versions === undefined) objects.set(object, [candidate]);
        else versions.push(candidate);
      }
      settleObjects(objects, settled, occupied);
    }
    settleTails(notes, index, chart, clock);
    settleSounds(chart, from);
  };

  function settleTails(notes: ConditionalPlayNotes, index: number, chart: ResolvedChart, clock: ResolvedChart): void {
    const settled = new Map(chart.notes.map((note) => [laneObjectKey(note.event), note]));
    const block = blocks[index]!;
    const { seconds } = conditional.blocks[index]!;
    for (const { note, state } of notes.scorableNotes.map(withPlacedNote)) {
      if (followed?.has(note) !== true || state.conditionalHidden || conditional.run.judgedTails.has(state)) continue;
      // A judged FREE ZONE is judged at its end.
      if (state.zone !== undefined && state.judged) continue;
      // One that ended where it starts was judged as a tap, and stays one.
      const headJudged = keepsJudgedHead(conditional, state);
      if (headJudged && note.endSeconds! <= note.seconds) continue;
      // One that ended before the block stays as it was played, also when the branch has an object it could end at.
      if (!isFromBlockOn({ seconds: note.endSeconds! }, seconds)) continue;
      const endBeat = settled.get(keyOf(note.event)!)?.endBeat;
      // Without an end in the branches taken, a long note begun before the block goes no further than it.
      if (endBeat === undefined && isFromBlockOn(note, seconds)) continue;
      const settledPlace = endBeat === undefined ? undefined : measurePosition(chart.beatResolver, endBeat);
      // The branch can have the end ahead of its block, where the play has been already.
      const isAhead = settledPlace === undefined || settledPlace[0] + settledPlace[1] < block.measure;
      const measure = Math.floor(block.measure);
      const place = isAhead ? ([measure, block.measure - measure] as const) : settledPlace;
      const beat = !isAhead && clock === chart ? endBeat! : clock.beatResolver.measureToBeat(...place);
      const end = clock.timing.beatToSeconds(beat);
      if (toMicroseconds(end) === toMicroseconds(note.endSeconds!) && beat === note.endBeat) continue;
      if (!moved.has(note)) {
        const { endBeat: startBeat, endSeconds: startSeconds } = note;
        moved.set(note, { tail: { endBeat: startBeat, endSeconds: startSeconds }, place: tails.get(note) });
      }
      if (note.visibleUntilBeat === note.endBeat) note.visibleUntilBeat = beat;
      note.endBeat = beat;
      note.endSeconds = endBehindHead(note, end, headJudged);
      if (tails.has(note)) tails.set(note, place);
    }
    moveJudgedZoneNotes(notes.scorableNotes);
  }

  /** A lane object without a note sounds in the background, once however many blocks changed it. */
  function settleSounds(chart: ResolvedChart, from: number): void {
    const inPlay = conditional.run.soundsInPlay;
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

/**
 * Returns {@link ConditionalPlay.readDecidingBlocks}. `objectsOf` gives the objects of the chart a note can come from:
 * branches can have the same one.
 */
function createDecidingBlocksReader(
  all: BeMusicJSON,
  conditional: ConditionalPlay,
  objectsOf: (note: Pick<Note, 'event'>) => readonly BeMusicEvent[] | undefined,
): NonNullable<ConditionalPlay['readDecidingBlocks']> {
  const blocks = all.prepared!.conditionalBlocks!;
  const readBlocks = createDecidingBlockReader(all);
  interface Known {
    /** The branches that bring an object of the note into play, but for those the play never takes in time. */
    readonly branches: ReadonlyArray<Exclude<ReturnType<typeof findDecidingBranch>, 'never'>>;
    readonly blocks: readonly number[];
  }
  const known = new Map<BeMusicEvent, Known | null>();
  const read = (note: Pick<Note, 'event'>): Known | null => {
    const { event } = note;
    let found = known.get(event);
    if (found !== undefined) return found;
    const objects = objectsOf(note);
    if (objects === undefined) found = null;
    else {
      const { block, branch } = event.prepared?.conditional ?? {};
      // The branch of a version no block has on its own names none that decides it, and one before its block has none.
      const isOwn = block !== undefined && branch !== unpickedBranch(blocks[block]!);
      const own = isOwn && blocks[block]!.measure <= chartPosition(objects[0]!) ? [block] : [];
      found = {
        branches: objects.map((object) => findDecidingBranch(all, object)).filter((decided) => decided !== 'never'),
        blocks: [...new Set([...objects.flatMap(readBlocks), ...own])].sort((left, right) => left - right),
      };
    }
    known.set(event, found);
    return found;
  };
  const findLeavingBlock = ({ branches }: Known): number | undefined => {
    let last: number | undefined;
    for (const branch of branches) {
      if (branch === 'always') return undefined;
      let left: number | undefined;
      // A block nested in a branch that was not taken closes with it.
      for (let tag: typeof branch | undefined = branch; tag !== undefined; tag = blocks[tag.block]?.parent) {
        const taken = conditional.run.selections[tag.block];
        if (taken !== undefined && taken !== tag.branch) left = tag.block;
      }
      if (left === undefined) return undefined;
      last = Math.max(left, last ?? left);
    }
    return last;
  };
  return (note) => {
    const found = read(note);
    if (found === null) return undefined;
    return found.branches.length === 0 ? { blocks: [] } : { blocks: found.blocks, leaves: findLeavingBlock(found) };
  };
}

/**
 * `charted`, the notes of the branches taken, for a play in which some FREE ZONEs were over before `block`. Such a zone
 * keeps the end it was judged at, whatever end the branches have for it, so a tap from the block on that no other zone
 * covers is a tap, which the judge judges, and not an inner note of a zone nobody will.
 */
function releaseTapsOfPastZones(
  { scorableNotes }: ConditionalPlayNotes,
  charted: readonly ResolvedNote[],
  block: { readonly seconds: number },
): readonly ResolvedNote[] {
  const past = new Set<string>();
  for (const { zone, conditionalHidden } of scorableNotes)
    if (
      zone !== undefined &&
      conditionalHidden !== true &&
      !isFromBlockOn({ seconds: zone.column.endSeconds! }, block.seconds)
    )
      past.add(laneObjectKey(zone.column.event));
  if (past.size === 0) return charted;
  const zones = charted.filter(({ judgedZone, event }) => judgedZone === true && !past.has(laneObjectKey(event)));
  return charted.map((note) => {
    if (note.zoneInner !== true) return note;
    const isInner = zones.some(
      ({ channel, beat, endBeat }) =>
        judgedZoneLane(channel) === note.channel && beat <= note.beat && note.beat <= endBeat!,
    );
    if (isInner) return note;
    const { zoneInner: _inner, ...tap } = note;
    return tap;
  });
}

/** Whether the note is judged already. One judged ahead of a block keeps its place. */
function isJudgedCandidate({ state, judges }: Candidate): boolean {
  return judges && isJudgedInPlay(state);
}

/** Where a press judges the note; for a judged FREE ZONE, its start on the scratch lane. */
function placeOf({ state: { channel, event } }: Candidate): string {
  return `${channel}/${chartPosition(event)}`;
}

/**
 * Shows the version of each object the chart has, and hides the others and the objects it does not have. No note comes
 * into play at a place in `occupied`.
 */
function settleObjects(
  objects: ReadonlyMap<string, readonly Candidate[]>,
  settled: ReadonlyMap<string, readonly ResolvedNote[]>,
  occupied: ReadonlySet<string>,
): void {
  const settle = (candidate: Candidate, shown: boolean): void => {
    const { state, judges } = candidate;
    if ((state.conditionalHidden !== true) === shown) return;
    if (shown) delete state.conditionalHidden;
    else state.conditionalHidden = true;
    if (judges) state.judged = !shown;
  };
  for (const [object, versions] of objects) {
    const charted = settled.get(object.slice(object.indexOf('/') + 1));
    const kept = versions.some(isJudgedCandidate);
    const picked = charted === undefined || kept ? undefined : pickVersions(versions, charted);
    for (const version of versions) {
      if (kept && isJudgedCandidate(version)) continue;
      settle(version, picked?.has(versionOf(version)) === true && !occupied.has(placeOf(version)));
    }
  }
}

/** The branch that has the note and its kind: two that no branch alone has can share their tag. */
function versionOf({ note }: Candidate): string {
  const { prepared: { conditional: tag } = {} } = note.event;
  return `${tag === undefined ? '' : `${tag.block}/${tag.branch}`}/${isLong(note)}/${isZoneInner(note)}`;
}

function isZoneInner(note: PlacedNote): boolean {
  return 'zoneInner' in note && note.zoneInner === true;
}

function isLong(note: PlacedNote): boolean {
  return 'endBeat' in note && note.endBeat !== undefined;
}

/**
 * The versions of an object nearest to `charted`: of its kind first, inside a judged FREE ZONE or not, with its sounds,
 * and in play already. A lane keeps every mine written at one place, also those written alike, so there can be more than
 * one.
 */
function pickVersions(versions: readonly Candidate[], charted: readonly ResolvedNote[]): ReadonlySet<string> {
  const sounds = (events: readonly BeMusicEvent[] | undefined): string => events?.map(laneObjectKey).join() ?? '';
  const [{ endBeat, soundEvents, zoneInner }] = charted as readonly [ResolvedNote];
  const rankOf = ({ note, state }: Candidate): number =>
    (isLong(note) === (endBeat !== undefined) ? 8 : 0) +
    (isZoneInner(note) === (zoneInner === true) ? 4 : 0) +
    (sounds('soundEvents' in note ? note.soundEvents : undefined) === sounds(soundEvents) ? 2 : 0) +
    (state.conditionalHidden === true ? 0 : 1);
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
  for (const note of notes.scorableNotes) yield { ...withPlacedNote(note), judges: true };
  for (const note of collectZoneInnerNotes(notes.scorableNotes)) yield ownCandidate(note, false);
}

/** The candidate of a note that is one object. */
function ownCandidate(note: Note, judges: boolean): Candidate {
  return { note, state: note, judges };
}

/** The 1P lane channel a battle option copied a 2P one from. */
function firstPlayerChannel(channel: string): string {
  const first = { 2: '1', 4: '3', 6: '5', E: 'D' }[channel[0]!.toUpperCase()];
  return first === undefined ? channel : first + channel.slice(1);
}
