import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_OP } from '../runtime-ids.ts';
import { resolveBeatorajaLanePlacement, type BeatorajaJudgeInput } from './play-timers.ts';
import { resolveBeatorajaSplitJudge } from './split-judge.ts';

const judge = (overrides: Partial<BeatorajaJudgeInput> = {}): BeatorajaJudgeInput => ({
  judge: 'GREAT',
  combo: 1,
  deltaMs: -8.4,
  ...overrides,
});

describe('resolveBeatorajaSplitJudge', () => {
  const key = { side: 1, plate: 1, lane: 3 } as ReturnType<typeof resolveBeatorajaLanePlacement>;
  const scratch = { side: 1, plate: 1, lane: 0 } as typeof key;

  it("keeps each plate's keys and scratch apart, with their own timer and FAST / SLOW op", () => {
    expect(resolveBeatorajaSplitJudge(judge(), key)).toEqual({
      slot: 0,
      deltaMs: -8.4,
      timer: 240,
      fastSlowOp: BEATORAJA_OP.P1_KEYS_EARLY,
    });
    expect(resolveBeatorajaSplitJudge(judge({ deltaMs: 12 }), scratch)).toEqual({
      slot: 3,
      deltaMs: 12,
      timer: 243,
      fastSlowOp: BEATORAJA_OP.P1_SCRATCH_LATE,
    });
    expect(resolveBeatorajaSplitJudge(judge(), { ...key!, plate: 3 })).toMatchObject({ slot: 2, timer: 242 });
    expect(resolveBeatorajaSplitJudge(judge(), { ...scratch!, plate: 2 })).toMatchObject({
      slot: 4,
      timer: 244,
      fastSlowOp: BEATORAJA_OP.P2_SCRATCH_EARLY,
    });
  });

  it('lights neither op on a PERFECT or within the millisecond, and keeps the timing', () => {
    expect(resolveBeatorajaSplitJudge(judge({ judge: 'PERFECT' }), key)).toEqual({
      slot: 0,
      deltaMs: -8.4,
      timer: 240,
    });
    expect(resolveBeatorajaSplitJudge(judge({ deltaMs: 0.9 }), key)).toEqual({ slot: 0, deltaMs: 0.9, timer: 240 });
  });

  it('times an empty POOR by its press, and leaves a judgment on no lane or without a timing out', () => {
    const empty = judge({ judge: 'POOR', emptyPoor: true, emptyPoorDeltaMs: 40 });
    expect(resolveBeatorajaSplitJudge(empty, key)).toMatchObject({
      deltaMs: 40,
      fastSlowOp: BEATORAJA_OP.P1_KEYS_LATE,
    });
    expect(resolveBeatorajaSplitJudge(judge(), undefined)).toBeUndefined();
    const untimed: BeatorajaJudgeInput = { judge: 'POOR', combo: 0 };
    expect(resolveBeatorajaSplitJudge(untimed, key)).toBeUndefined();
    // AUTO's PERFECT has no offset, and is on time.
    expect(resolveBeatorajaSplitJudge({ judge: 'PERFECT', combo: 1 }, scratch)).toMatchObject({ slot: 3, deltaMs: 0 });
  });
});
