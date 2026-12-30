import { describe, expect, it } from 'vite-plus/test';
import type { ClearLamp } from '../ruleset/clear-lamp.ts';
import { resolveLR2ClearOptions, type LR2ClearOptionsReplay } from './lr2-clear-options.ts';

const LR2_OP_BASE = 118;

/** The LR2 ops the bits light. */
function ops(play: Partial<LR2ClearOptionsReplay['play']>, lamp: ClearLamp): number[] {
  const bits = resolveLR2ClearOptions(
    { play: { gauge: { p1: 'GROOVE' }, autoScratch: { p1: false, p2: false }, ...play } },
    lamp,
  );
  return Array.from({ length: 28 }, (_, bit) => bit)
    .filter((bit) => (bits & (1 << bit)) !== 0)
    .map((bit) => LR2_OP_BASE + bit);
}

const cover = (hidden: number, sudden: number) => ({ covers: [{ side: '1P' as const, hidden, sudden, lift: 0 }] });

describe('resolveLR2ClearOptions', () => {
  it('keeps the gauge, lane arrangement and lane cover of a clear better than EASY', () => {
    expect(ops({}, 'NORMAL')).toEqual([118, 126, 134]);
    expect(ops({ gauge: { p1: 'lr2:HARD' }, randomLane: { p1: 'MIRROR' }, view: cover(0.2, 0) }, 'HARD')).toEqual([
      119, 127, 135,
    ]);
    expect(
      ops({ gauge: { p1: 'P-ATTACK' }, randomLane: { p1: 'lr2:S-RANDOM' }, view: cover(0, 0.3) }, 'FULL_COMBO'),
    ).toEqual([122, 129, 136]);
    expect(ops({ randomLane: { p1: 'RANDOM' }, view: cover(0.2, 0.3) }, 'FULL_COMBO')).toEqual([118, 128, 137]);
  });

  it('reads the lane cover the play ended on', () => {
    const viewChanges = [{ timeUs: 5_000_000, covers: cover(0, 0).covers }];
    expect(ops({ view: cover(0, 0.3), viewChanges }, 'NORMAL')).toEqual([118, 126, 134]);
  });

  it('keeps only the EASY gauge of an EASY clear, and only when the play ran on it', () => {
    expect(ops({ gauge: { p1: 'EASY' }, randomLane: { p1: 'MIRROR' } }, 'EASY')).toEqual([121]);
    expect(ops({ randomLane: { p1: 'SCATTER' } }, 'EASY')).toEqual([]);
  });

  it('keeps only AUTO SCRATCH of a clear with it, on either side', () => {
    expect(ops({ autoScratch: { p1: true, p2: false } }, 'EASY')).toEqual([142]);
    expect(ops({ autoScratch: { p1: false, p2: true }, gauge: { p1: 'HARD' } }, 'HARD')).toEqual([142]);
    expect(ops({ autoScratch: { p1: true, p2: true } }, 'FAILED')).toEqual([]);
  });

  it('keeps nothing of a failed play', () => {
    expect(ops({ gauge: { p1: 'HARD' } }, 'FAILED')).toEqual([]);
  });

  it('reads another source’s gauge as the nearest one and no bit for an arrangement LR2 does not have', () => {
    expect(ops({ gauge: { p1: 'beatoraja:EX-HARD' }, randomLane: { p1: 'R-RANDOM' } }, 'EX_HARD')).toEqual([119, 134]);
    expect(ops({ gauge: { p1: 'plugout:EX-DEATH' } }, 'PERFECT')).toEqual([120, 126, 134]);
    expect(ops({ gauge: { p1: 'plugout:EX-GROOVE' } }, 'NORMAL')).toEqual([118, 126, 134]);
    expect(ops({ gauge: { p1: 'plugout:EX-EASY' } }, 'EASY')).toEqual([121]);
  });
});
