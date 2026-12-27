import type { BmsonBGAEventInput } from './bmson-bga.ts';
import type { ChartTextInput } from './chart-text.ts';
import type { ReplayPlay } from '../replay/format.ts';
import type { PlayerInputCommand } from './input-signal-bus.ts';
import type { PlayerUILongNoteMode, PlayerUISeekJudgment } from './ui-signal-bus.ts';
import type { PlaySession } from './play-session.ts';

/**
 * Judgment strategies: what differs between manual, replay and AUTO play. The play loop (`play-loop.ts`) owns the clock,
 * the lead-in, audio, input commands, the horizon and the hold after the chart; a strategy decides how the notes are
 * judged on each tick, which input it takes and how the judging ends.
 */

/** One tick of the play loop. */
export interface PlayTick {
  /** Play-clock milliseconds: what is audible now. */
  nowMs: number;
  /** Chart seconds at `nowMs`. */
  nowSec: number;
  /** Chart seconds at the audio write head (`nowSec` or later): realtime audio is queued against it. */
  scheduledSec: number;
}

/** A lane command a strategy may take (`lane-input`, `kitty-state`); the play loop handles every other command. */
export type PlayLaneCommand = Extract<PlayerInputCommand, { kind: 'lane-input' | 'kitty-state' }>;

/** The judge of one play, as the play loop drives it. */
export interface PlayJudge {
  /** Judges up to the tick before its realtime audio is queued (a replay re-drives its recorded inputs here). */
  beforeAudio?(tick: PlayTick): void;
  /**
   * Judges the tick, after its realtime audio was queued, but for the background sounds of a chart with `#CONDITIONAL`
   * blocks: those follow the branches taken here.
   */
  judge(tick: PlayTick): void;
  /**
   * Seeks to chart second `seconds`, backwards or forwards: the judge state becomes the one a play from the start
   * reaches there (the loop resets the score and the notes' marks first, `play-seek.ts`), and the keysounds the judge plays that
   * still ring there start partway. Returns the judgments it rebuilt and the long notes held across `seconds`. Absent:
   * the strategy cannot seek.
   *
   * `alongside` seeks the 2P player's judge of a two-player play. A strategy whose rebuild judges inputs runs it before
   * its own rebuild, passing the step that takes that rebuild to a chart second, so both pass a `#CONDITIONAL` block at
   * one time; a strategy that does not call it seeks first.
   */
  seek?(seconds: number, alongside?: (advanceTo: (seconds: number) => void) => void): PlayJudgeSeek;
  /**
   * Takes the lane input of a PRACTICE round that ends which belongs to the next round (`practice-loop-input.ts`), and
   * returns the step that judges it there once the play went back: `shiftSeconds` of chart time earlier than it
   * happened, with the play now at chart second `nowSec`. Absent: the strategy ignores live key input.
   */
  takeLoopInput?(): (shiftSeconds: number, nowSec: number) => void;
  /** Judges up to chart second `seconds`, ahead of the tick: the 2P player's judge reached a `#CONDITIONAL` block there. */
  advanceTo?(seconds: number): void;
  /**
   * Hands the lanes to AUTO (`enabled`) or back to the player at chart second `nowSec`, in place: the score, the gauge,
   * the combo and the marks on the notes stay, and the long notes in flight are finished by whoever has the lanes.
   * Returns whether the lanes changed hands. Absent: the strategy plays one way only.
   */
  setAutoPlay?(enabled: boolean, nowSec: number): boolean;
  /** A key command from the input runtime. Absent: the strategy ignores live key input. */
  handleLaneCommand?(command: PlayLaneCommand): void;
  /** The chart second the judge has settled through on this tick. */
  judgedThroughSeconds(tick: PlayTick): number;
  /** Nothing is left to judge. */
  isSettled(): boolean;
  /** Judging stopped for good: a survival gauge emptied under `endOnFailure`. */
  isClosed(): boolean;
  /** Runs once the loop is over and before `finish`, when the play was not interrupted. */
  beforeFinish?(): void;
  /** Applies the end-of-play rules. */
  finish(): void;
  /** Judges the inputs still waiting for a `#CONDITIONAL` block when the play is aborted. */
  abort?(): void;
  /** The chart second the judge had settled through, recorded when the play is aborted. */
  settledThroughSeconds(): number;
}

/** What a judge rebuilt when it sought ({@link PlayJudge.seek}). */
export interface PlayJudgeSeek {
  chartTextInputs?: readonly ChartTextInput[];
  bmsonBGAInputs?: readonly BmsonBGAEventInput[];
  /**
   * The judgments before the second sought, in the order a play from the start made them; the 1P player's in a
   * two-player play.
   */
  judgments: PlayerUISeekJudgment[];
  /** The 2P player's, in a two-player play. */
  judgments2P?: PlayerUISeekJudgment[];
  /** The long notes held across the second sought: their lane, head beat, end beat and the mode they play in. */
  heldLongNotes: Array<{ channel: string; beat: number; endBeat: number | undefined; mode: PlayerUILongNoteMode }>;
  /** The hell charge notes passing the judgement line at the second sought, and whether each gains or drains there. */
  hellChargeNotes?: Array<{ channel: string; beat: number; state: 'gaining' | 'draining' }>;
}

/** How a play is judged: manual play from live input, a replay of a recorded input stream, or AUTO play. */
export interface JudgeStrategy {
  /** The replay's `play.mode`, and the mode the input runtime and the audio session are created for. */
  readonly mode: ReplayPlay['mode'];
  /** Whether the play shows the active-audio debug readout from a chart estimate when the session reports none. */
  readonly estimatesActiveAudio: boolean;
  /** Writes the no-TUI introduction (mode, lane map, keys). */
  writeIntro(session: PlaySession): void;
  /** Creates the judge of a play once its session is up. */
  createJudge(session: PlaySession): PlayJudge;
}
