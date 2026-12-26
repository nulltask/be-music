import { describe, expect, test } from 'vite-plus/test';
import { mergePomyuMotionDurations, resolveLR2CharacterType } from './dialect-characters.ts';

describe('resolveLR2CharacterType', () => {
  test('gives each command its pmchara type: play 0, stills 1 to 5, single motions 6 to 15', () => {
    const element = { side: '1P', color: 1 } as const;
    expect(resolveLR2CharacterType({ ...element, kind: 'play', type: 0 }).type).toBe(0);
    expect([0, 4].map((type) => resolveLR2CharacterType({ ...element, kind: 'still', type }).type)).toEqual([1, 5]);
    expect([0, 9].map((type) => resolveLR2CharacterType({ ...element, kind: 'motion', type }).type)).toEqual([6, 15]);
  });

  test('keeps the side and the colour', () => {
    expect(resolveLR2CharacterType({ kind: 'play', type: 0, side: '2P', color: 2 })).toEqual({
      type: 0,
      side: 2,
      color: 2,
    });
  });
});

describe('mergePomyuMotionDurations', () => {
  const all = (ms: number) => Array.from({ length: 8 }, () => ms);

  test('takes each side’s motions from its own character', () => {
    const merged = mergePomyuMotionDurations([
      { side: '1P', durationsMs: all(300) },
      { side: '2P', durationsMs: all(500) },
    ]);
    expect(merged).toEqual([300, 300, 300, 300, 300, 500, 500, 500]);
  });

  test('leaves a motion no character has at 1 ms', () => {
    expect(mergePomyuMotionDurations([{ side: '1P', durationsMs: [400, undefined, 0] }])).toEqual([
      400, 1, 1, 1, 1, 1, 1, 1,
    ]);
  });
});
