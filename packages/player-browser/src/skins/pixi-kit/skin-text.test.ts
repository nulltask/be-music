import { describe, expect, it } from 'vite-plus/test';
import { noteFontArrival } from './font-arrival.ts';
import { addHitArea, collectHitAreas, resolveSkinTextStyle } from './skin-text.ts';

describe('resolveSkinTextStyle', () => {
  it('shares one style per look until a face arrives that draws the text differently', () => {
    const options = { size: 12, fontFamily: 'M PLUS 1p, sans-serif' };
    const [label, title] = [resolveSkinTextStyle('LEVEL', options), resolveSkinTextStyle('曲名', options)];
    expect(resolveSkinTextStyle('BPM', options)).toBe(label);
    noteFontArrival([{ unicodeRange: 'U+66F2, U+540D' }]);
    expect(resolveSkinTextStyle('LEVEL', options)).toBe(label);
    expect(resolveSkinTextStyle('曲名', options)).not.toBe(title);
  });
});

describe('collectHitAreas', () => {
  it('gathers the hit areas declared while building', () => {
    const play = (): void => {};
    const hits = collectHitAreas(() => {
      addHitArea(10, 20, 30, 40, 'pointer', play);
    });
    expect(hits).toEqual([{ x: 10, y: 20, w: 30, h: 40, cursor: 'pointer', action: play }]);
  });

  it('ignores hit areas declared outside a build and keeps nested builds apart', () => {
    addHitArea(0, 0, 1, 1, 'pointer', () => {});
    const outer = collectHitAreas(() => {
      const inner = collectHitAreas(() => addHitArea(1, 1, 1, 1, 'text', () => {}));
      expect(inner).toHaveLength(1);
      addHitArea(2, 2, 2, 2, 'pointer', () => {});
    });
    expect(outer.map((hit) => hit.x)).toEqual([2]);
  });
});
