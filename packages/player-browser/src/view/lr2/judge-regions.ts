/**
 * Where an LR2 play skin shows the judgments. LR2 has one place a player. A 9-key skin written for beatoraja may
 * declare two or three for its one player, each for the judgments of its share of the lanes (`#SRC_NOWJUDGE_1P` to
 * `_3P`).
 */

import type { ChartPlayVariant } from '@be-music/chart-model';
import type { LR2JudgeRegion, LR2Skin } from '@be-music/skin-lr2';
import type { LR2TimerUpdate } from '@be-music/skin-lr2/state';
import { LR2_TIMER } from '@be-music/skin-lr2/ids';
import type { PlayfieldRuntime } from '../shared/playfield/context.ts';

/** The last judgment of a place, as its plate and combo show it. */
export type LR2JudgeRegionState = Pick<
  PlayfieldRuntime['judgeSideState']['1P'],
  'judge' | 'emptyPoor' | 'combo' | 'courseCombo'
>;

const REGIONS: readonly LR2JudgeRegion[] = ['1P', '2P', '3P'];
const POPN_LANES = 9;

/** Each place's judgment timer. */
export const JUDGE_REGION_TIMERS: Readonly<Record<LR2JudgeRegion, number>> = {
  '1P': LR2_TIMER.JUDGE_1P,
  '2P': LR2_TIMER.JUDGE_2P,
  '3P': 247,
};
/** The timer beatoraja starts with it for the combo. */
const COMBO_TIMERS: Record<LR2JudgeRegion, number> = { '1P': 446, '2P': 447, '3P': 448 };

/** How many places a skin splits one player's judgments into: more than one on a 9-key skin of beatoraja's dialect. */
export function countLR2JudgeRegions(
  skin: Pick<LR2Skin, 'dialect' | 'judges2P' | 'judges3P'>,
  playVariant: ChartPlayVariant,
): 1 | 2 | 3 {
  if (skin.dialect !== 'beatoraja' || playVariant !== '9' || Object.keys(skin.judges2P).length === 0) return 1;
  return Object.keys(skin.judges3P ?? {}).length === 0 ? 2 : 3;
}

/** The place for a judgment on 9-key lane `lane` (1-9): beatoraja gives each of the `regions` an equal share. */
export function resolveLR2JudgeRegion(lane: number, regions: number): LR2JudgeRegion {
  const index = Math.trunc(((lane - 1) * regions) / POPN_LANES);
  return REGIONS[Math.max(0, Math.min(regions - 1, index))]!;
}

/**
 * The timers a judgment at `at` changes on a skin of beatoraja's dialect: its place's judgment and combo timers start.
 * With three places the combos of the other two go out, so only the last one shows.
 */
export function resolveBeatorajaJudgeTimers(region: LR2JudgeRegion, regions: number, at: number): LR2TimerUpdate {
  return {
    start: new Map([
      [JUDGE_REGION_TIMERS[region], at],
      [COMBO_TIMERS[region], at],
    ]),
    stop: regions >= 3 ? REGIONS.filter((other) => other !== region).map((other) => COMBO_TIMERS[other]) : [],
  };
}
