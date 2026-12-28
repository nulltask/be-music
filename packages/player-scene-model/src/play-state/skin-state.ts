import { playHistoryArray } from './history.ts';
import type { PlayState } from './state.ts';
import type { GaugeHistorySample, JudgmentTiming, PlayJudgment, ScoreHistorySample } from './types.ts';

/** A play state as a skin reads it: what grows with every judgment is an array. */
export interface SkinPlayState extends Omit<PlayState, 'gaugeHistory' | 'scoreHistory' | 'judgeTimings' | 'judgments'> {
  readonly gaugeHistory: readonly GaugeHistorySample[];
  readonly scoreHistory: readonly ScoreHistorySample[];
  /** Every timed judgment, oldest first. */
  readonly judgeTimings: readonly JudgmentTiming[];
  /** The judgment of every note so far, oldest first ({@link PlayState.judgments}). */
  readonly judgments: readonly PlayJudgment[];
}

const SKIN_STATES = new WeakMap<PlayState, SkinPlayState>();

/**
 * `state` for a skin: the same object for the same state. Each array is made when a skin first reads it, since a play
 * has a new state at every judgment and a skin may read none of them.
 */
export function skinPlayState(state: PlayState): SkinPlayState {
  let skinState = SKIN_STATES.get(state);
  if (skinState === undefined) {
    skinState = {
      ...state,
      get gaugeHistory() {
        return playHistoryArray(state.gaugeHistory);
      },
      get scoreHistory() {
        return playHistoryArray(state.scoreHistory);
      },
      get judgeTimings() {
        return playHistoryArray(state.judgeTimings);
      },
      get judgments() {
        return playHistoryArray(state.judgments);
      },
    };
    SKIN_STATES.set(state, skinState);
  }
  return skinState;
}
