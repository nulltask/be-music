import {
  BEATORAJA_OP,
  isPerfectJudge,
  TIMER_JUDGE_1P_KEYS,
  TIMER_JUDGE_1P_SCRATCH,
  type BeatorajaSide,
} from '../runtime-ids.ts';
import type { BeatorajaJudgeInput, BeatorajaLanePlacement } from './play-timers.ts';

/** The offset (ms, > 0 late) a judgment shows on a beatoraja skin: an empty POOR's is its press's. */
export function shownBeatorajaDeltaMs(judge: Omit<BeatorajaJudgeInput, 'combo'>): number | undefined {
  const deltaMs = judge.emptyPoor === true ? judge.emptyPoorDeltaMs : judge.deltaMs;
  return deltaMs !== undefined && Number.isFinite(deltaMs) ? deltaMs : undefined;
}

/**
 * The offset (ms, > 0 late) of the latest judgment on each plate's keys (0-2) and scratch (3-5), in the order of the
 * numbers 528-533 and the timers 240-245; `undefined` for one not judged yet.
 */
export type BeatorajaSplitTimings = readonly (number | undefined)[];

/** What a judgment changes for the keys or the scratch of its plate alone. */
export interface BeatorajaSplitJudge {
  /** Its place among {@link BeatorajaSplitTimings}. */
  readonly slot: number;
  readonly deltaMs: number;
  /** The timer it starts (240-245). */
  readonly timer: number;
  /** The FAST or SLOW op, which replaces the slot's previous one: none on a PERFECT or on time. */
  readonly fastSlowOp?: number;
}

const SPLIT_OPS: Readonly<
  Record<BeatorajaSide, { keys: readonly [number, number]; scratch: readonly [number, number] }>
> = {
  1: {
    keys: [BEATORAJA_OP.P1_KEYS_EARLY, BEATORAJA_OP.P1_KEYS_LATE],
    scratch: [BEATORAJA_OP.P1_SCRATCH_EARLY, BEATORAJA_OP.P1_SCRATCH_LATE],
  },
  2: {
    keys: [BEATORAJA_OP.P2_KEYS_EARLY, BEATORAJA_OP.P2_KEYS_LATE],
    scratch: [BEATORAJA_OP.P2_SCRATCH_EARLY, BEATORAJA_OP.P2_SCRATCH_LATE],
  },
  3: {
    keys: [BEATORAJA_OP.P3_KEYS_EARLY, BEATORAJA_OP.P3_KEYS_LATE],
    scratch: [BEATORAJA_OP.P3_SCRATCH_EARLY, BEATORAJA_OP.P3_SCRATCH_LATE],
  },
};

/**
 * What a judgment changes for the keys or the scratch of its plate alone (beatoraja's `AbstractJudgeManager`, which
 * keeps the latest of each): the timing (numbers 528-533), the timer (240-245) and the FAST / SLOW op (1244-1247,
 * 1264-1267, 1364-1367). `undefined` for a judgment on no lane, and for an untimed one that is no PERFECT (a mine).
 */
export function resolveBeatorajaSplitJudge(
  judge: BeatorajaJudgeInput,
  placement: BeatorajaLanePlacement | undefined,
): BeatorajaSplitJudge | undefined {
  if (placement?.lane === undefined) return undefined;
  const perfect = isPerfectJudge(judge.judge);
  const deltaMs = shownBeatorajaDeltaMs(judge) ?? (perfect ? 0 : undefined);
  if (deltaMs === undefined) return undefined;
  const scratch = placement.lane === 0;
  const { plate } = placement;
  const [early, late] = SPLIT_OPS[plate][scratch ? 'scratch' : 'keys'];
  const onTime = perfect || Math.trunc(deltaMs) === 0;
  return {
    slot: plate - 1 + (scratch ? 3 : 0),
    deltaMs,
    timer: (scratch ? TIMER_JUDGE_1P_SCRATCH : TIMER_JUDGE_1P_KEYS) + plate - 1,
    ...(onTime ? {} : { fastSlowOp: deltaMs < 0 ? early : late }),
  };
}
