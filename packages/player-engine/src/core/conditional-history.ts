import { isSideChannel } from './two-player.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { awaitedConditionalBlock, nextConditionalSeconds, type ConditionalPlay } from './conditional-play.ts';
import { toJudgeUs } from './judge-core-score.ts';

/*
 * What the choices of a play did to its notes, for its replay. A tag tells which branch a note is in, and the judge
 * switches the notes by it. A choice can do more: a branch's tempo moves the notes behind it, and a branch can end the
 * long note begun before it or bring in a note that no tag names. All of that is kept here as it happened, so a play
 * judged again has every note where the judge saw it at each input.
 */

type Note = TimedPlayableNote | TimedLandmineNote;

/** Where a note is in chart seconds; `endSeconds` is that of a long note only. */
export interface ConditionalNotePlace {
  readonly seconds: number;
  readonly endSeconds?: number;
}

/** What the choice at a block did to a note besides switching it by its tag. */
export interface ConditionalNoteChange {
  readonly block: number;
  /** In a two-player play: the 1P player's choice did it to a note of the 2P player, whose clock is theirs. */
  readonly clock?: true;
  /** Where the note is from the choice on. */
  readonly place?: ConditionalNotePlace;
  /** Whether the note is in play from the choice on. */
  readonly inPlay?: boolean;
}

/** The second a block was due at until the choice at another one moved it or closed it. */
export interface ConditionalBlockTime {
  readonly until: number;
  readonly seconds: number;
}

/** A note a replay holds, with the one that has its state: the note a judged FREE ZONE is judged as, for its column. */
export interface WatchedNote {
  readonly note: Note;
  readonly state: Note;
}

/** The {@link ConditionalPlay.history} of a play that is recorded. The players of a two-player play share one. */
export interface ConditionalHistory {
  /** The changes of each note up to now, in the order they were made. They lead to where the notes in play are. */
  readonly readChanges: () => ReadonlyMap<Note, readonly ConditionalNoteChange[]>;
  /** The earlier times of a player's blocks, by block, in the order they had them. */
  readonly times: (conditional: ConditionalPlay) => ReadonlyMap<number, readonly ConditionalBlockTime[]>;
  /** Forgets everything: the play starts over. */
  readonly clear: () => void;
  /** Follows the choice of `conditional` at block `index`, from before the branch is taken. */
  readonly follow: (conditional: ConditionalPlay, index: number) => ConditionalChoiceWatch;
}

export interface ConditionalChoiceWatch {
  /** The notes are switched by their tags. */
  readonly switched: () => void;
  /** The notes are on the clock and in the layout of the branch taken. */
  readonly settled: () => void;
}

interface PendingMove {
  /** The note that has its state, as in {@link WatchedNote}. */
  readonly state: Note;
  readonly from: ConditionalNotePlace;
  readonly choice: Pick<ConditionalNoteChange, 'block' | 'clock'>;
}

/**
 * How far ahead a press can still see a note or a block, in chart time: the reach of the empty POOR of LR2 and plugout,
 * the longest of all.
 */
export const PRESS_REACH_US = 1_000_000;

export function createConditionalHistory(watched: readonly WatchedNote[]): ConditionalHistory {
  // All it keeps, so that forgetting leaves nothing.
  const start = () => ({
    changes: new Map<Note, ConditionalNoteChange[]>(),
    times: new Map<ConditionalPlay, Map<number, ConditionalBlockTime[]>>(),
    /** The notes that have moved where no press can tell yet, with the place last kept of each and the last choice made. */
    pending: new Map<Note, PendingMove>(),
  });
  let run = start();

  const keepTimes = (play: ConditionalPlay, index: number, before: readonly number[]): void => {
    const chosenUs = toJudgeUs(before[index]!);
    play.blocks.forEach(({ seconds }, block) => {
      const [fromUs, toUs] = [toJudgeUs(before[block]!), toJudgeUs(seconds)];
      if (fromUs === toUs || Math.min(fromUs, toUs) > chosenUs + PRESS_REACH_US) return;
      const kept = run.times.get(play) ?? new Map<number, ConditionalBlockTime[]>();
      run.times.set(play, kept);
      const earlier = kept.get(block) ?? [];
      kept.set(block, earlier);
      // Both players choose at one block: no input lies between them.
      if (earlier.at(-1)?.until !== index) earlier.push({ until: index, seconds: before[block]! });
    });
  };

  return {
    readChanges: () => withPendingMoves(run.changes, run.pending),
    times: (conditional) => run.times.get(conditional) ?? new Map(),
    clear: () => {
      run = start();
    },
    follow: (conditional, index) => {
      const second = conditional.shared?.second;
      const players = second === undefined ? [conditional] : [conditional, second];
      const timesBefore = players.map(({ blocks }) => blocks.map(({ seconds }) => seconds));
      let before: Array<ConditionalNotePlace & { readonly inPlay: boolean }> = [];
      return {
        switched: () => {
          before = watched.map(({ note, state }) => ({ ...readPlace(note), inPlay: isInPlay(state) }));
        },
        settled: () => {
          players.forEach((play, player) => keepTimes(play, index, timesBefore[player]!));
          // Up to here the inputs before the next choice of either player can tell where a note is.
          const nextSeconds = nextConditionalSeconds(second ?? conditional);
          const horizonUs = nextSeconds === undefined ? Infinity : toJudgeUs(nextSeconds) + PRESS_REACH_US;
          watched.forEach(({ note, state }, at) => {
            const { inPlay: wasInPlay, ...placeBefore } = before[at]!;
            const inPlay = isInPlay(state);
            const from = run.pending.get(note)?.from ?? placeBefore;
            const place = readPlace(note);
            const player = second !== undefined && isSideChannel(note.channel, 2) ? second : conditional;
            let isMoved = !isSamePlace(from, place);
            const isUnseen =
              isMoved &&
              (Math.min(toJudgeUs(from.seconds), toJudgeUs(place.seconds)) > horizonUs || isOutForGood(player, state));
            const choice = { block: index, ...(player === conditional ? {} : { clock: true as const }) };
            if (isUnseen) {
              run.pending.set(note, { state, from, choice });
              isMoved = false;
            } else run.pending.delete(note);
            if (!isMoved && inPlay === wasInPlay) return;
            const change: ConditionalNoteChange = {
              ...choice,
              ...(isMoved ? { place } : {}),
              ...(inPlay === wasInPlay ? {} : { inPlay }),
            };
            const kept = run.changes.get(note);
            if (kept === undefined) run.changes.set(note, [change]);
            else kept.push(change);
          });
        },
      };
    },
  };
}

/** `changes` with the moves no press could tell of the notes in play: a replay ends on the places the play ended on. */
function withPendingMoves(
  changes: ReadonlyMap<Note, readonly ConditionalNoteChange[]>,
  pending: ReadonlyMap<Note, PendingMove>,
): ReadonlyMap<Note, readonly ConditionalNoteChange[]> {
  const all = new Map(changes);
  for (const [note, { state, choice }] of pending) {
    if (!isInPlay(state)) continue;
    const kept = changes.get(note) ?? [];
    const last = kept.at(-1);
    const place = readPlace(note);
    all.set(
      note,
      last?.block === choice.block && last.clock === choice.clock
        ? [...kept.slice(0, -1), { ...last, place }]
        : [...kept, { ...choice, place }],
    );
  }
  return all;
}

/** Whether `note` is out of play wherever it is: no press waits for it, and no choice to come switches it by its tag. */
function isOutForGood(player: ConditionalPlay, note: Note): boolean {
  const tag = note.event.prepared?.conditional;
  return (
    !isInPlay(note) &&
    awaitedConditionalBlock(player, 0, note) === undefined &&
    (tag === undefined || player.run.selections[tag.block] !== undefined)
  );
}

function isInPlay(note: Note): boolean {
  return note.conditionalHidden !== true;
}

function readPlace(note: Note): ConditionalNotePlace {
  const endSeconds = 'endSeconds' in note ? note.endSeconds : undefined;
  return endSeconds === undefined ? { seconds: note.seconds } : { seconds: note.seconds, endSeconds };
}

/** Whether a replay holds the two alike: in microseconds, and as a long note or a tap. */
function isSamePlace(left: ConditionalNotePlace, right: ConditionalNotePlace): boolean {
  const isLong = ({ seconds, endSeconds }: ConditionalNotePlace): boolean =>
    endSeconds !== undefined && endSeconds > seconds;
  return (
    toJudgeUs(left.seconds) === toJudgeUs(right.seconds) &&
    toJudgeUs(left.endSeconds ?? left.seconds) === toJudgeUs(right.endSeconds ?? right.seconds) &&
    isLong(left) === isLong(right)
  );
}
