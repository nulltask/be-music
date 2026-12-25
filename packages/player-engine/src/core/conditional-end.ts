import type { BeMusicConditionalTag, BeMusicEvent } from '@be-music/chart-source';
import type { TimedPlayableNote } from '../playable-notes.ts';
import type { ConditionalPlay } from './conditional-play.ts';

/*
 * Where a play with `#CONDITIONAL` blocks ends. Its chart holds the objects of every branch, and only those of the
 * branches taken are played, so the play is as long as the chart those branches make. A block that has yet to pick
 * keeps the play going until it does when one of its other branches would bring something into play.
 */

/** The objects that make a play's length. */
export interface ConditionalPlayContent {
  readonly notes: readonly TimedPlayableNote[];
  /** The other objects the play waits for, by kind: mines, invisible objects and background sounds. */
  readonly objects: ReadonlyArray<ReadonlyArray<{ readonly event: BeMusicEvent; readonly seconds: number }>>;
  /** The background sounds, when the host is the one to say when those in play end (its own audio tail). */
  readonly hostSounds?: ConditionalPlayContent['objects'][number];
  /** The branches with text or option changes. */
  readonly changeTags: readonly BeMusicConditionalTag[];
  /** Where the text and the option changes of the branches taken hold the play open until. */
  readonly changesEnd: () => number;
}

/**
 * Until when an object of `tag` from `startSeconds` to `endSeconds` keeps the play going: its end while it is in play,
 * the second of the block that can still bring it in, or 0 once another branch was taken.
 */
export function resolveConditionalObjectEnd(
  conditional: Pick<ConditionalPlay, 'blocks' | 'selections'>,
  tag: BeMusicConditionalTag | undefined,
  startSeconds: number,
  endSeconds = startSeconds,
): number {
  let end = endSeconds;
  for (let owner = tag; owner !== undefined; owner = conditional.blocks[owner.block]?.parent) {
    const block = conditional.blocks[owner.block];
    if (block === undefined) return 0;
    const selected = conditional.selections[owner.block];
    // A choice leaves what comes before it to the default branch.
    const branch = startSeconds < block.seconds ? block.defaultBranch : (selected ?? block.defaultBranch);
    if (branch === owner.branch) continue;
    if (selected !== undefined || startSeconds < block.seconds) return 0;
    end = block.seconds;
  }
  return end;
}

/** Creates {@link ConditionalPlay.playEndSeconds}: worked out again after each choice. */
export function createConditionalPlayEnd(
  conditional: ConditionalPlay,
  content: ConditionalPlayContent,
): NonNullable<ConditionalPlay['playEndSeconds']> {
  let end = 0;
  let soundChoiceEnd = 0;
  let revision: number | undefined;
  let decided = -1;
  const resolve = (): number => {
    let last = 0;
    for (const note of content.notes) {
      const noteEnd = note.endSeconds ?? note.seconds;
      // A default note judged before its block switched stays in play, its tail too.
      const kept = conditional.earlyHeads?.get(note) === 'keep';
      last = Math.max(
        last,
        kept ? noteEnd : resolveConditionalObjectEnd(conditional, note.event.conditional, note.seconds, noteEnd),
      );
    }
    for (const objects of content.objects)
      for (const { event, seconds } of objects)
        last = Math.max(last, resolveConditionalObjectEnd(conditional, event.conditional, seconds));
    // `changesEnd` times the changes in play: here, only what a block can still bring in.
    for (const tag of content.changeTags)
      last = Math.max(last, resolveConditionalObjectEnd(conditional, tag, Infinity, 0));
    return last;
  };
  // The last block that can still bring in a sound: the host knows those in play only.
  const resolveSoundChoice = (): number =>
    (content.hostSounds ?? []).reduce(
      (last, { event, seconds }) =>
        Math.max(last, resolveConditionalObjectEnd(conditional, event.conditional, seconds, 0)),
      0,
    );
  return (hostWaitsForSounds) => {
    const taken = conditional.selections.reduce<number>((count, branch) => count + (branch === undefined ? 0 : 1), 0);
    if (conditional.revision !== revision || taken !== decided) {
      revision = conditional.revision;
      decided = taken;
      end = resolve();
      soundChoiceEnd = resolveSoundChoice();
    }
    return Math.max(end, hostWaitsForSounds === true ? soundChoiceEnd : 0, content.changesEnd());
  };
}
