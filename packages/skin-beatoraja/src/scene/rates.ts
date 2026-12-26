import type { BeatorajaScoreInput } from './inputs.ts';
import type { BeatorajaVolumes } from './screen-numbers.ts';

/**
 * A running play's score, `undefined` before its first judgment (an empty POOR is one). beatoraja hands a play's score to
 * `ScoreDataProperty` on a judgment alone (`BMSPlayer.update`), so until then the score's numbers and rates hide, its
 * bars rest at 0 and no rank lights.
 */
export function beatorajaPlayScore(score: BeatorajaScoreInput | undefined): BeatorajaScoreInput | undefined {
  if (score === undefined) return undefined;
  const { perfect, great, good, bad, poor, emptyPoor = 0 } = score;
  return perfect + great + good + bad + poor + emptyPoor > 0 ? score : undefined;
}

/** A volume slider's position (17 system, 18 key, 19 BGM), 0..1; `undefined` for another type or without volumes. */
export function beatorajaVolumeRate(type: number, volumes: BeatorajaVolumes | undefined): number | undefined {
  switch (type) {
    case 17:
      return volumes?.system;
    case 18:
      return volumes?.key;
    case 19:
      return volumes?.background;
    default:
      return undefined;
  }
}

/**
 * The judgments' share of the notes (140 PERFECT … 144 POOR) and the longest combo's (145), 0 without a score or notes;
 * `undefined` for another type.
 */
export function beatorajaJudgeRate(
  type: number,
  score: BeatorajaScoreInput | undefined,
  maxCombo: number,
): number | undefined {
  if (type < 140 || type > 145) return undefined;
  if (score === undefined || score.total <= 0) return 0;
  const counts = [score.perfect, score.great, score.good, score.bad, score.poor, maxCombo];
  return counts[type - 140]! / score.total;
}
