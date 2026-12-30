import type { BeMusicEvent } from '@be-music/chart-source';
import {
  advanceConditionalPlay,
  createConditionalRun,
  endBehindHead,
  isJudgedInPlay,
  keepsJudgedTail,
  type ConditionalPlay,
} from '../core/conditional-play.ts';
import { collectZoneInnerNotes, moveJudgedZoneNotes } from '../core/judged-zones.ts';
import { orderNotesByTime } from '../core/note-order.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { resolveReplayArrangedNotes } from './arranged-notes.ts';
import {
  isReplayNotePlayed,
  type ReplayBlockTime,
  type ReplayConditionalBlock,
  type ReplayNoteChange,
} from './conditional-blocks.ts';
import type { ReplayChart, ReplayNote } from './format.ts';
import { createReplayJudgeNotes, type ReplayJudgeNotes } from './replay-judge-notes.ts';

type Note = TimedPlayableNote | TimedLandmineNote;

/** A play with `#CONDITIONAL` blocks as its replay holds it, for the judge core. */
export interface ReplayConditionalPlay {
  readonly conditional: ConditionalPlay;
  readonly notes: ReplayJudgeNotes;
  /** The second the chart reverses at, by the branches taken so far (LR2's negative BPM). */
  readonly readReversalSeconds: () => number | undefined;
}

/** What a choice did to a note of the replay. */
interface RecordedChange {
  readonly note: Note;
  /** The note that has its state: the one a judged FREE ZONE is judged as, for its column. */
  readonly state: Note;
  readonly change: ReplayNoteChange;
}

/**
 * Plays the `#CONDITIONAL` blocks of a replay again, for `player` of a two-player play, whose notes alone `chart` then
 * has. The notes start as the play laid them out. At each block the branch it took switches them by their tags, as in the play, and what else the
 * play did to them there follows from the replay ({@link ReplayNote.changes}). A note judged ahead of a block stays as it
 * was judged, also under a ruleset that judged another one there than the play's.
 */
export function createReplayConditionalPlay(
  chart: ReplayChart,
  blocks: readonly ReplayConditionalBlock[],
  player: 1 | 2 | undefined,
): ReplayConditionalPlay {
  const secondPlayer = player === 2;
  const entries =
    chart.arrangedNotes?.changesRecorded === true
      ? resolveReplayArrangedNotes(chart)
      : untagClockNotes(chart.notes, blocks, secondPlayer);
  const notes = createReplayJudgeNotes({ notes: entries, lnMode: chart.lnMode });
  const changes = indexChanges(notes);
  const innerNotes = new Set<Note>(collectZoneInnerNotes(notes.scorableNotes));
  const reversal = createReversalReader(chart, blocks);

  const follow = (block: number, byClock: boolean): void => {
    const made = changes.get(changeKey(block, byClock));
    if (made === undefined) return;
    applyChanges(conditional, made, innerNotes);
    moveJudgedZoneNotes(notes.scorableNotes);
    orderNotesByTime({ ...notes, invisibleNotes: [] });
    // A tail taken back to its head makes the note count once.
    conditional.revision = (conditional.revision ?? 0) + 1;
  };
  const conditional = createRecordedPlay(
    blocks.map((block) => (secondPlayer ? { ...block, ...readSecondPlayer(block) } : block)),
    (block) => {
      follow(block, false);
      if (!secondPlayer) reversal.pass(block);
    },
    player,
  );
  conditional.readDecidingBlocks = createDecidingBlocksReader(notes, conditional);
  if (secondPlayer) {
    const first = createRecordedPlay(blocks, (block) => {
      conditional.timeBlocksAfter(block);
      follow(block, true);
      reversal.pass(block);
    });
    let cursor = 0;
    conditional.clock = {
      play: first,
      reach: (seconds) => {
        const none = { scorableNotes: [], landmineNotes: [], invisibleNotes: [] };
        cursor = advanceConditionalPlay(first, none, cursor, seconds, reversal.readSeconds, neverEvaluated);
      },
    };
  }
  return { conditional, notes, readReversalSeconds: reversal.readSeconds };
}

function neverEvaluated(): never {
  throw new Error('The blocks of a replay take their recorded branches.');
}

/** The blocks of one player: each takes the branch it took, when it was due then, and `follow` puts the notes after it. */
function createRecordedPlay(
  blocks: readonly ReplayConditionalBlock[],
  follow: (block: number) => void,
  player?: 1 | 2,
): ConditionalPlay & { readonly timeBlocksAfter: (block: number) => void } {
  const secondsAfter = ({ earlierTimes, timeUs }: ReplayConditionalBlock, choice: number): number =>
    (earlierTimes?.find(({ until }) => until > choice)?.timeUs ?? timeUs) / 1e6;
  const startSeconds = blocks.map((block) => secondsAfter(block, -1));
  const played = blocks.map(({ defaultBranch, parent }, index) => ({
    seconds: startSeconds[index]!,
    branches: [],
    defaultBranch,
    ...(parent !== undefined ? { parent } : {}),
  }));
  const timeBlocksAfter = (choice: number): void => {
    played.forEach((block, index) => {
      block.seconds = secondsAfter(blocks[index]!, choice);
    });
  };
  return {
    blocks: played,
    startSeconds,
    // Only the conditions read these two, and a replay takes the branches without them.
    lamp: 'NO_PLAY',
    auto: false,
    run: createConditionalRun(blocks.length),
    forcedSelections: blocks.map(({ branch }) => branch),
    ...(player !== undefined ? { closesAlone: false as const } : {}),
    followRecording: (block) => {
      timeBlocksAfter(block);
      follow(block);
    },
    timeBlocksAfter,
  };
}

/** `block` as the 2P player played it, with the clock's time where theirs is not told apart. */
function readSecondPlayer({ secondPlayer, timeUs }: ReplayConditionalBlock): Pick<ReplayConditionalBlock, 'timeUs'> & {
  branch: number | undefined;
  earlierTimes: ReplayBlockTime[] | undefined;
} {
  return {
    timeUs: secondPlayer?.timeUs ?? timeUs,
    branch: secondPlayer?.branch,
    earlierTimes: secondPlayer?.earlierTimes,
  };
}

function changeKey(block: number, byClock: boolean): string {
  return `${block}/${byClock}`;
}

/** The changes of the notes by the choice that made them. */
function indexChanges({ noteOf, scorableNotes }: ReplayJudgeNotes): ReadonlyMap<string, readonly RecordedChange[]> {
  const zoneNotes = new Map<Note, Note>();
  for (const note of scorableNotes) if (note.zone !== undefined) zoneNotes.set(note.zone.column, note);
  const byChoice = new Map<string, RecordedChange[]>();
  for (const [{ changes }, note] of noteOf) {
    for (const change of changes ?? []) {
      const key = changeKey(change.block, change.clock === true);
      const made = byChoice.get(key) ?? [];
      made.push({ note, state: zoneNotes.get(note) ?? note, change });
      byChoice.set(key, made);
    }
  }
  return byChoice;
}

function applyChanges(
  conditional: ConditionalPlay,
  made: readonly RecordedChange[],
  innerNotes: ReadonlySet<Note>,
): void {
  for (const { note, state, change } of made) moveNote(conditional, note, state, change);
  /** The places of the notes that stay, judged by now, though the play took them out here: no other comes in there. */
  const occupied = new Set<string>();
  for (const { state, change } of made) {
    if (change.inPlay !== false) continue;
    if (!innerNotes.has(state) && isJudgedInPlay(state)) occupied.add(placeOf(state));
    else {
      state.conditionalHidden = true;
      if (!innerNotes.has(state)) state.judged = true;
    }
  }
  for (const { state, change } of made) {
    if (change.inPlay !== true || state.conditionalHidden !== true || occupied.has(placeOf(state))) continue;
    delete state.conditionalHidden;
    if (!innerNotes.has(state)) state.judged = false;
  }
}

/** Puts `note` where it was from the choice on. A head or tail judged by now stays where it was judged. */
function moveNote(
  conditional: ConditionalPlay,
  note: Note,
  state: Note,
  { timeUs, endTimeUs }: ReplayNoteChange,
): void {
  if (timeUs === undefined) return;
  const headJudged = isJudgedInPlay(state);
  if (!headJudged) note.seconds = timeUs / 1e6;
  if (endTimeUs === undefined || !('endSeconds' in note) || note.endSeconds === undefined) return;
  if (keepsJudgedTail(conditional, note) || (headJudged && note.endSeconds <= note.seconds)) return;
  note.endSeconds = endBehindHead(note, endTimeUs / 1e6, headJudged);
}

function placeOf({ channel, event: { position } }: Note): string {
  return `${channel}/${position[0]}`;
}

/** Returns {@link ConditionalPlay.readDecidingBlocks} from what the replay holds. */
function createDecidingBlocksReader(
  { noteOf }: ReplayJudgeNotes,
  conditional: ConditionalPlay,
): NonNullable<ConditionalPlay['readDecidingBlocks']> {
  const recorded = new Map<BeMusicEvent, NonNullable<ReplayNote['deciding']>>();
  for (const [{ deciding }, { event }] of noteOf) if (deciding !== undefined) recorded.set(event, deciding);
  return ({ event }) => {
    const deciding = recorded.get(event);
    if (deciding === undefined) return undefined;
    const { blocks, leaves } = deciding;
    return leaves !== undefined && conditional.run.selections[leaves] !== undefined ? { blocks, leaves } : { blocks };
  };
}

/** The LR2 reversal of the chart, which the choices can bring in, move or take away. */
function createReversalReader(
  { reversalTimeUs }: Pick<ReplayChart, 'reversalTimeUs'>,
  blocks: readonly ReplayConditionalBlock[],
): { readonly readSeconds: () => number | undefined; readonly pass: (block: number) => void } {
  const readAfter = (choice: number): number | undefined => {
    const next = blocks.findIndex(({ previousReversal }, index) => index > choice && previousReversal !== undefined);
    return next < 0 ? reversalTimeUs : blocks[next]!.previousReversal!.timeUs;
  };
  let currentUs = readAfter(-1);
  return {
    readSeconds: () => (currentUs === undefined ? undefined : currentUs / 1e6),
    pass: (block) => {
      currentUs = readAfter(block);
    },
  };
}

/**
 * The notes of a replay that does not hold what the blocks did to them ({@link ReplayArrangedNotes.changesRecorded}): as
 * the play left them. The 1P player's branches moved the 2P player's notes too, whom their tags would then switch by the
 * branches the 2P player took.
 */
function untagClockNotes(
  notes: readonly ReplayNote[],
  blocks: readonly ReplayConditionalBlock[],
  secondPlayer: boolean,
): ReplayNote[] {
  if (!secondPlayer) return [...notes];
  return notes
    .filter((note) => note.conditional?.clock !== true || isReplayNotePlayed(note, blocks))
    .map((note) => (note.conditional?.clock === true ? { ...note, conditional: undefined } : note)) as ReplayNote[];
}
