import { describe, expect, it } from 'vite-plus/test';
import type { LR2BarBodySource, LR2BarLampKind, LR2BarLayout } from '../skin.ts';
import {
  isLR2NewChart,
  pickLR2DialectBarBody,
  resolveLR2BarLamps,
  resolveLR2BarRival,
  resolveLR2DialectBarLamps,
} from './select-bars.ts';

describe('isLR2NewChart', () => {
  const addedAtMs = Date.UTC(2026, 0, 1, 12, 0, 0, 900);
  const day = 24 * 3600 * 1000;

  it('holds for less than 24 hours, in whole seconds', () => {
    expect(isLR2NewChart({ addedAtMs }, addedAtMs)).toBe(true);
    expect(isLR2NewChart({ addedAtMs }, addedAtMs + day - 1000)).toBe(true);
    expect(isLR2NewChart({ addedAtMs }, addedAtMs + day - 900)).toBe(false);
  });

  it('does not hold for a chart whose date is unknown', () => {
    expect(isLR2NewChart({}, 0)).toBe(false);
  });
});

describe('resolveLR2BarRival', () => {
  it('compares the EX scores', () => {
    expect(resolveLR2BarRival(200, 100)).toBe('win');
    expect(resolveLR2BarRival(100, 200)).toBe('lose');
    expect(resolveLR2BarRival(100, 100)).toBe('draw');
  });

  it('marks a chart only the rival played, and none the rival did not', () => {
    expect(resolveLR2BarRival(undefined, 100)).toBe('noplay');
    expect(resolveLR2BarRival(0, 100)).toBe('noplay');
    expect(resolveLR2BarRival(100, undefined)).toBeUndefined();
    expect(resolveLR2BarRival(100, 0)).toBeUndefined();
  });
});

describe('resolveLR2BarLamps', () => {
  it('draws the lamp alone without a score of the rival’s', () => {
    expect(resolveLR2BarLamps('HARD', undefined)).toEqual({ lamp: 'hard' });
    expect(resolveLR2BarLamps(undefined, { exScore: 0, lamp: 'FAILED' })).toEqual({ lamp: 'noplay' });
  });

  it('draws both players’ lamps in its place against a rival', () => {
    expect(resolveLR2BarLamps(undefined, { exScore: 1, lamp: 'EX_HARD' })).toEqual({
      myLamp: 'noplay',
      rivalLamp: 'hard',
    });
  });
});

describe('resolveLR2DialectBarLamps', () => {
  const parts = (...kinds: LR2BarLampKind[]) => kinds.map((kind) => ({ kind })) as LR2BarLayout['lamps'];
  const LR2_KINDS = ['noplay', 'failed', 'easy', 'clear', 'hard', 'fullcombo'] as const;

  it('draws beatoraja’s clears with their own pictures', () => {
    const layout = {
      lamps: parts(...LR2_KINDS, 'exhard', 'perfect', 'max', 'assist', 'lightassist'),
      myLamps: [],
      rivalLamps: [],
    };
    const kinds = Array.from({ length: 11 }, (_, clear) => resolveLR2DialectBarLamps(layout, clear).lamp);
    expect(kinds).toEqual([
      'noplay',
      'failed',
      'assist',
      'lightassist',
      'easy',
      'clear',
      'hard',
      'exhard',
      'fullcombo',
      'perfect',
      'max',
    ]);
  });

  it('falls back to the lamp each stands beside', () => {
    const layout = { lamps: parts(...LR2_KINDS), myLamps: [], rivalLamps: [] };
    const kinds = [2, 3, 7, 9, 10].map((clear) => resolveLR2DialectBarLamps(layout, clear).lamp);
    expect(kinds).toEqual(['easy', 'easy', 'hard', 'fullcombo', 'fullcombo']);
  });

  it('draws the player’s and the rival’s own pictures against a rival', () => {
    const layout = { lamps: parts(...LR2_KINDS), myLamps: parts('hard'), rivalLamps: parts('noplay', 'failed') };
    expect(resolveLR2DialectBarLamps(layout, 6)).toEqual({ lamp: 'hard' });
    expect(resolveLR2DialectBarLamps(layout, 6, 1)).toEqual({ myLamp: 'hard', rivalLamp: 'failed' });
  });

  it('lets either of the player’s lamps stand in for the other', () => {
    const plain = { lamps: parts('clear'), myLamps: [], rivalLamps: parts('noplay') };
    expect(resolveLR2DialectBarLamps(plain, 5, 0)).toEqual({ lamp: 'clear', rivalLamp: 'noplay' });
    const own = { lamps: [], myLamps: parts('clear'), rivalLamps: [] };
    expect(resolveLR2DialectBarLamps(own, 5)).toEqual({ myLamp: 'clear' });
  });
});

describe('pickLR2DialectBarBody', () => {
  const bodies = ['song', 'folder', 'newSongFolder'].map((kind) => ({ kind })) as LR2BarBodySource[];

  it('takes the body at beatoraja’s index of the bar’s kind', () => {
    expect(pickLR2DialectBarBody(bodies, 0)?.kind).toBe('song');
    // A course is the 4th kind to beatoraja, the 9th to LR2.
    expect(pickLR2DialectBarBody(bodies, 3)?.kind).toBe('newSongFolder');
  });

  it('draws none for a kind the skin has no picture of', () => {
    expect(pickLR2DialectBarBody(bodies, 4)).toBeUndefined();
  });
});
