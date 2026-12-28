import { BMZ_NUM, BMZ_OP, BMZ_TIMER } from '../bmz-ids.ts';
import { isPerfectJudge } from '../runtime-ids.ts';
import type { BeatorajaJudgeInput, BeatorajaLanePlacement } from './play-timers.ts';
import { shownBeatorajaDeltaMs } from './split-judge.ts';

/** What a judgment changes for BMZ's ids of the keys or the scratch of its plate. */
export interface BMZSplitJudge {
  /** The area: the plate's scratch, then its keys. */
  readonly slot: number;
  /** The timer it starts (19010-). */
  readonly timer: number;
  /** The number (19050-) that shows {@link durationMs}. */
  readonly number: number;
  /** The timing as beatoraja's numbers 525-527 show it: positive is early. Absent for a judgment without one. */
  readonly durationMs?: number;
  /** The PERFECT, FAST or SLOW op, which replaces the area's previous one. */
  readonly op?: number;
}

/**
 * What a judgment changes for BMZ's ids of the keys or the scratch of its plate alone. They differ from beatoraja's own
 * (240-245, 528-533, {@link resolveBeatorajaSplitJudge}) in numbering, in the op of a PERFECT, and in giving any other
 * judgment its direction even when its timing rounds to 0 ms. `undefined` for a judgment on no lane.
 */
export function resolveBMZSplitJudge(
  judge: BeatorajaJudgeInput,
  placement: BeatorajaLanePlacement | undefined,
): BMZSplitJudge | undefined {
  if (placement?.lane === undefined) return undefined;
  const slot = (placement.plate - 1) * 2 + (placement.lane === 0 ? 0 : 1);
  const perfect = isPerfectJudge(judge.judge);
  const deltaMs = shownBeatorajaDeltaMs(judge) ?? (perfect ? 0 : undefined);
  const op = perfect
    ? BMZ_OP.SPLIT_PERFECT
    : deltaMs === undefined || deltaMs === 0
      ? undefined
      : deltaMs < 0
        ? BMZ_OP.SPLIT_FAST
        : BMZ_OP.SPLIT_SLOW;
  return {
    slot,
    timer: BMZ_TIMER.SPLIT_JUDGE + slot,
    number: BMZ_NUM.SPLIT_DURATION + slot,
    // `|| 0` keeps a judgment on time from reading -0.
    ...(deltaMs !== undefined ? { durationMs: Math.trunc(-deltaMs) || 0 } : {}),
    ...(op !== undefined ? { op: op + slot } : {}),
  };
}
