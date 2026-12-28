import type { TimedPlayableNote } from '../playable-notes.ts';
import { maxJudgeReachSeconds, resolveAnyKeyPressRoute } from './judge-core.ts';
import { findPressNote } from './judge-core-press.ts';
import type { JudgeCoreState } from './judge-core-types.ts';
import type { PlayLaneCommand } from './play-strategy.ts';
import { createPracticeLoopPreviewNotes } from './practice.ts';

/** A lane command of a round that ends, kept for the next one. */
export interface CarriedLaneCommand {
  readonly command: PlayLaneCommand;
  /** The chart second it happened at, in the round that ends. */
  readonly seconds: number;
  /** The note a press is kept for. */
  readonly note?: TimedPlayableNote;
}

/**
 * The lane input a seamless PRACTICE loop carries into its next round. The play goes back the moment it reaches its
 * end, while the lanes already show the next round's notes past it, so a press around that instant can be meant for
 * them: early for the first beat, on it, or late by less than a tick. The judge of the round that ends does not hold
 * those notes. Such a press is kept here with the key events after it, for the next round to judge at their own instants.
 */
export interface PracticeLoopInput {
  /**
   * Keeps a press on `channels` at chart second `seconds` when, as if the chart went on past the round's end, it hits a
   * note of the next round, and returns that note. Otherwise `judgeCore`, the round's own judge, takes the press.
   */
  keepPress(
    judgeCore: JudgeCoreState,
    command: PlayLaneCommand,
    channels: ReadonlySet<string>,
    seconds: number,
  ): TimedPlayableNote | undefined;
  /** Keeps a key going down or up after a kept press. The round that ends takes it too. */
  keepKeyChange(command: PlayLaneCommand, seconds: number): void;
  /** Takes what was kept, in the order it happened, and forgets it. */
  take(): readonly CarriedLaneCommand[];
}

/** `shift` is how far the loop moves the play back (`resolvePracticeLoopShift`), and `endSeconds` the round's end. */
export function createPracticeLoopInput(
  shift: { readonly seconds: number; readonly beats: number },
  endSeconds: () => number,
): PracticeLoopInput {
  let kept: CarriedLaneCommand[] = [];
  return {
    keepPress: (judgeCore, command, channels, seconds) => {
      const { config } = judgeCore;
      const reachSeconds = seconds + maxJudgeReachSeconds(config, seconds);
      if (reachSeconds < endSeconds()) return undefined;
      // A press on a lane whose long note is held belongs to that long note. ANY KEY leaves such a lane out itself.
      if (config.anyKey !== true && [...channels].some((channel) => judgeCore.activeLongNotes.has(channel)))
        return undefined;
      const next = config.scorableNotes.filter(
        (note) =>
          note.seconds + shift.seconds <= reachSeconds &&
          note.conditionalHidden !== true &&
          !kept.some((carried) => carried.note === note),
      );
      const ahead = createPracticeLoopPreviewNotes(next, shift);
      const state = { ...judgeCore, config: { ...config, scorableNotes: [...config.scorableNotes, ...ahead] } };
      const hit =
        config.anyKey === true
          ? resolveAnyKeyPressRoute(state, channels, seconds).note
          : findPressNote(state, channels, seconds);
      const note = hit === undefined ? undefined : next[ahead.indexOf(hit)];
      if (note !== undefined) kept.push({ command, seconds, note });
      return note;
    },
    keepKeyChange: (command, seconds) => {
      if (kept.length > 0) kept.push({ command, seconds });
    },
    take: () => {
      const carried = kept;
      kept = [];
      return carried;
    },
  };
}
