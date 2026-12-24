import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resolveSkinTextStyle } from './skin-text.ts';
import { capCenterOffset, capCenterOffsetEm, fontShorthand, keepPerFace, skinFontRevision } from './text-metrics.ts';

describe('capCenterOffset', () => {
  it('is zero when the capitals are centred in the line box', () => {
    // Box from -80 (ascent) to +20 (descent): centre at -30 above the baseline; caps 60 tall centre at -30 too.
    expect(capCenterOffset(80, 20, 60)).toBe(0);
  });

  it('is positive for a top-heavy box (tall accent, shallow descender)', () => {
    // Anton-like metrics: the capitals sit 12 units below the box centre.
    expect(capCenterOffset(122.9, 12.2, 86.7)).toBeCloseTo(12, 6);
  });

  it('is zero for non-finite input', () => {
    expect(capCenterOffset(Number.NaN, 10, 10)).toBe(0);
  });
});

describe('fontShorthand', () => {
  it('quotes named families and leaves generic ones bare', () => {
    expect(fontShorthand('400', 100, 'Dela Gothic One, M PLUS 1p, sans-serif')).toBe(
      '400 100px "Dela Gothic One", "M PLUS 1p", sans-serif',
    );
  });

  it('does not double-quote pre-quoted names', () => {
    expect(fontShorthand('800', 12, '"Azeret Mono", monospace')).toBe('800 12px "Azeret Mono", monospace');
  });
});

describe('capCenterOffsetEm', () => {
  it('falls back to no correction without a DOM', () => {
    expect(capCenterOffsetEm('Anton', '400')).toBe(0);
  });
});

describe('skinFontRevision', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('stays put without a DOM', () => {
    expect(skinFontRevision()).toBe(skinFontRevision());
  });

  it('moves on when a web font arrives, and forgets what was laid out before it', () => {
    const fonts = new EventTarget();
    vi.stubGlobal('document', { fonts });
    const before = skinFontRevision();
    const cache = keepPerFace(new Map([['LEVEL', 28]]));
    const style = resolveSkinTextStyle({ size: 9 });
    expect(resolveSkinTextStyle({ size: 9 })).toBe(style);
    fonts.dispatchEvent(new Event('loadingdone'));
    expect(skinFontRevision()).toBe(before + 1);
    expect(cache.size).toBe(0);
    // A new style, so Pixi measures and rasterizes the text again.
    expect(resolveSkinTextStyle({ size: 9 })).not.toBe(style);
  });
});
