import type { BeMusicConditionalTag, BeMusicEvent } from '@be-music/chart-source';
import type { TimedPlayableNote } from '../playable-notes.ts';
import type { ConditionalPlay } from './conditional-play.ts';
import { isSideChannel } from './two-player.ts';

/*
 * Where a play with `#CONDITIONAL` blocks ends. Its chart holds the objects of every branch, and only those of the
 * branches taken are played, so the play is as long as the chart those branches make. A block that has yet to pick
 * keeps the play going until it does when one of its other branches would bring something into play. In a two-player play
 * each side's objects follow its player's branches, and the sounds and the text the 1P player's.
 */

interface TimedObject {
  readonly event: BeMusicEvent;
  readonly seconds: number;
  readonly conditionalHidden?: true;
}

/** The objects that make a play's length. */
export interface ConditionalPlayContent {
  readonly notes: readonly TimedPlayableNote[];
  /** The other objects on the lanes the play waits for, by kind: mines and invisible objects. */
  readonly objects: ReadonlyArray<ReadonlyArray<TimedObject & { readonly channel: string }>>;
  /** The background sounds the play waits for. */
  readonly sounds?: readonly TimedObject[];
  /** The background sounds, when the host is the one to say when those in play end (its own audio tail). */
  readonly hostSounds?: readonly TimedObject[];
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

/**
 * {@link resolveConditionalObjectEnd} for a note or an object of a lane. Where the play settled what is in play, that
 * goes before its tag, which can only say that a block may still bring it in.
 */
function resolveLaneObjectEnd(player: ConditionalPlay, object: TimedObject, endSeconds: number): number {
  const tagged = resolveConditionalObjectEnd(player, object.event.prepared?.conditional, object.seconds, endSeconds);
  if (player.settleNotes === undefined) return tagged;
  if (object.conditionalHidden !== true) return endSeconds;
  return tagged === endSeconds ? 0 : tagged;
}

/**
 * Creates {@link ConditionalPlay.playEndSeconds}: worked out again after each choice. `conditional2P` holds the 2P
 * player's blocks in a two-player play.
 */
export function createConditionalPlayEnd(
  conditional: ConditionalPlay,
  content: ConditionalPlayContent,
  conditional2P?: ConditionalPlay,
): NonNullable<ConditionalPlay['playEndSeconds']> {
  const players = conditional2P === undefined ? [conditional] : [conditional, conditional2P];
  const playerOf = (channel: string): ConditionalPlay =>
    conditional2P !== undefined && isSideChannel(channel, 2) ? conditional2P : conditional;
  let end = 0;
  let soundChoiceEnd = 0;
  let choices: string | undefined;
  const resolve = (): number => {
    let last = 0;
    for (const note of content.notes) {
      const player = playerOf(note.channel);
      const noteEnd = note.endSeconds ?? note.seconds;
      // A default note judged before its block switched stays in play, its tail too.
      const kept = player.earlyHeads?.get(note) === 'keep';
      last = Math.max(last, kept ? noteEnd : resolveLaneObjectEnd(player, note, noteEnd));
    }
    for (const objects of content.objects)
      for (const object of objects)
        last = Math.max(last, resolveLaneObjectEnd(playerOf(object.channel), object, object.seconds));
    for (const { event, seconds } of content.sounds ?? []) {
      const settled = conditional.soundsInPlay?.get(event);
      if (settled !== false)
        last = Math.max(
          last,
          settled === true ? seconds : resolveConditionalObjectEnd(conditional, event.prepared?.conditional, seconds),
        );
    }
    // `changesEnd` times the changes in play: here, only what a block can still bring in.
    for (const tag of content.changeTags)
      last = Math.max(last, resolveConditionalObjectEnd(conditional, tag, Infinity, 0));
    return last;
  };
  // The last block that can still bring in a sound: the host knows those in play only.
  const resolveSoundChoice = (): number =>
    (content.hostSounds ?? []).reduce(
      (last, { event, seconds }) =>
        Math.max(last, resolveConditionalObjectEnd(conditional, event.prepared?.conditional, seconds, 0)),
      0,
    );
  return (hostWaitsForSounds) => {
    const now = players
      .map(({ revision, selections }) => `${revision}:${selections.filter((branch) => branch !== undefined).length}`)
      .join();
    if (now !== choices) {
      choices = now;
      end = resolve();
      soundChoiceEnd = resolveSoundChoice();
    }
    return Math.max(end, hostWaitsForSounds === true ? soundChoiceEnd : 0, content.changesEnd());
  };
}
