import { describe, expect, it } from 'vite-plus/test';
import { resolveBMZSplitJudge } from './bmz-split-judge.ts';
import type { BeatorajaLanePlacement } from './play-timers.ts';

const on = (plate: number, lane: number) => ({ side: 1, plate, lane }) as BeatorajaLanePlacement;
const great = { judge: 'GREAT', combo: 1, deltaMs: -8.4 };

describe('resolveBMZSplitJudge', () => {
  it('numbers the scratch and then the keys of each plate, positive for early', () => {
    expect(resolveBMZSplitJudge(great, on(1, 0))).toEqual({
      slot: 0,
      timer: 19010,
      number: 19050,
      durationMs: 8,
      op: 19030,
    });
    expect(resolveBMZSplitJudge({ ...great, deltaMs: 12 }, on(2, 3))).toEqual({
      slot: 3,
      timer: 19013,
      number: 19053,
      durationMs: -12,
      op: 19043,
    });
  });

  it('lights a PERFECT as one whatever its timing', () => {
    expect(resolveBMZSplitJudge({ ...great, judge: 'PERFECT' }, on(1, 1))).toMatchObject({ durationMs: 8, op: 19021 });
  });

  it('gives a judgment within the millisecond its direction', () => {
    expect(resolveBMZSplitJudge({ ...great, deltaMs: 0.4 }, on(1, 1))).toMatchObject({ durationMs: 0, op: 19041 });
  });

  it('changes nothing without a lane', () => {
    expect(resolveBMZSplitJudge(great, undefined)).toBeUndefined();
  });
});
