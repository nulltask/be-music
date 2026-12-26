import type { LibraryChart } from '@be-music/player-scene-model';
import { LR2_NUM, LR2_OP, LR2_TIMER } from '../ids/index.ts';
import { isLR2CatalogGap, lr2UnansweredNumber } from './chart-facts.ts';
import { resolveLR2KeyModeOp } from './chart.ts';
import { resolveLR2OptionSlider } from './options.ts';
import { isLR2HostNumber, lr2ClockNumber, type LR2Clock, type LR2SceneState } from './scene-state.ts';
import {
  resolveLR2SongSceneBargraph,
  resolveLR2SongSceneButton,
  resolveLR2SongSceneNumber,
  resolveLR2SongSceneOps,
  resolveLR2SongSceneText,
  type LR2SongSceneInput,
} from './song-scene.ts';

/** What the LR2 decide screen shows: the chart about to be played, what the player has on it and the options. */
export interface LR2DecideInput extends LR2SongSceneInput {
  /** The chart about to be played. */
  readonly chart: LibraryChart;
  /** Whether the play about to start is a replay (ops 41, 60 / 61, 82 / 84). */
  readonly replay?: boolean;
  /** The time of day (numbers 21-26). */
  readonly clock?: LR2Clock;
  /** The frame rate (number 20). */
  readonly fps?: number;
}

/** The LR2 decide screen's state: a {@link LR2SceneState}, the fill of each bar graph and the cell of each button. */
export interface LR2DecideState extends LR2SceneState {
  /** How full a `#SRC_BARGRAPH` of this `type` is, 0..1; `undefined` leaves it undrawn. */
  bargraph(type: number): number | undefined;
  /** The cell a `#SRC_BUTTON` of this `type` draws; `undefined` for a button that shows no option the input has. */
  button(type: number): number | undefined;
}

/**
 * The LR2 decide screen's state: LR2 answers the ids it answered on select for the bar still chosen there, so the ops
 * are the chart's, the player's facts on it, the options' and the course's, and the numbers, texts, sliders, bar graphs
 * and buttons read the same. Nothing has loaded (op 80) or been played yet.
 */
export function resolveLR2DecideState(input: LR2DecideInput): LR2DecideState {
  const { chart } = input;
  const ops = resolveLR2SongSceneOps(chart, input, {
    autoPlay: input.options?.autoPlay === true,
    replay: input.replay === true,
  });
  ops.add(LR2_OP.LOADING);
  return {
    ops,
    number: (num) => {
      if (num === LR2_NUM.FPS) return input.fps !== undefined ? Math.round(input.fps) : undefined;
      if (isLR2HostNumber(num)) return lr2ClockNumber(num, input.clock);
      if (isLR2CatalogGap(num, chart)) return undefined;
      return resolveLR2SongSceneNumber(num, chart, input) ?? lr2UnansweredNumber(num);
    },
    text: (st) => resolveLR2SongSceneText(st, chart, input, undefined, resolveLR2KeyModeOp(chart)),
    slider: (type) => resolveLR2OptionSlider(type, input.options ?? {}),
    bargraph: (type) => resolveLR2SongSceneBargraph(type, chart, input),
    button: (type) => resolveLR2SongSceneButton(type, input),
  };
}

/** A moment of the decide screen, as its LR2 timers read it; every time is on the clock the screen stamps timers with. */
export interface LR2DecideTimerInput {
  /** The time now, and when the screen was entered. */
  readonly clock: { readonly nowMs: number; readonly enteredAtMs: number };
  /** When input opens: the skin's `#STARTINPUT` after the entry. */
  readonly inputOpenAtMs: number;
  /** When the screen started leaving; absent until it does. */
  readonly leaving?: { readonly atMs: number };
}

/**
 * The LR2 timers running on a moment of the decide screen, each with when it started: timer 0 (the scene) from the
 * screen's entry, timer 1 (input) once input has opened, and timer 2 (the fade-out) once the screen is leaving.
 */
export function resolveLR2DecideTimers(input: LR2DecideTimerInput): ReadonlyMap<number, number> {
  const timers = new Map<number, number>([[LR2_TIMER.SCENE_START, input.clock.enteredAtMs]]);
  if (input.clock.nowMs >= input.inputOpenAtMs) timers.set(LR2_TIMER.START_INPUT, input.inputOpenAtMs);
  if (input.leaving !== undefined) timers.set(LR2_TIMER.FADE_OUT, input.leaving.atMs);
  return timers;
}
