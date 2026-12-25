import { CanvasTextMetrics } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { coversLatin, fontGeneration, noteFontArrival, textFontGeneration } from './font-arrival.ts';

const LATIN = { unicodeRange: 'U+0-FF, U+131, U+152-153' };
const KANJI = { unicodeRange: 'U+25EE8, U+4E00-4E8C' };

describe('coversLatin', () => {
  it('reads ranges, single code points and wildcards', () => {
    expect(coversLatin('U+0-10FFFF')).toBe(true);
    expect(coversLatin('U+0000-00FF,U+0131')).toBe(true);
    expect(coversLatin('u+41')).toBe(true);
    expect(coversLatin('U+4?')).toBe(true);
    expect(coversLatin('U+3040-309F, U+30??')).toBe(false);
    expect(coversLatin('')).toBe(false);
  });
});

describe('font arrivals', () => {
  it('give every text a new generation when a face with Latin characters arrives', () => {
    const latin = textFontGeneration('SCORE 1234');
    const japanese = textFontGeneration('曲名');
    noteFontArrival([KANJI, LATIN]);
    expect(textFontGeneration('SCORE 1234')).toBeGreaterThan(latin);
    expect(textFontGeneration('曲名')).toBeGreaterThan(japanese);
  });

  it('leave Latin texts alone when only a slice of other characters arrives', () => {
    const clearMetrics = vi.spyOn(CanvasTextMetrics, 'clearMetrics');
    const latin = textFontGeneration('SCORE 1234');
    const japanese = textFontGeneration('LEVEL ★12');
    const screen = fontGeneration();
    noteFontArrival([KANJI]);
    expect(textFontGeneration('SCORE 1234')).toBe(latin);
    expect(textFontGeneration('LEVEL ★12')).toBeGreaterThan(japanese);
    expect(fontGeneration()).toBeGreaterThan(screen);
    expect(clearMetrics).not.toHaveBeenCalled();
    noteFontArrival([LATIN]);
    expect(clearMetrics).toHaveBeenCalledOnce();
    clearMetrics.mockRestore();
  });

  it('count nothing when every face failed, and everything when the browser names none', () => {
    const before = textFontGeneration('SCORE');
    noteFontArrival([]);
    expect(textFontGeneration('SCORE')).toBe(before);
    noteFontArrival(undefined);
    expect(textFontGeneration('SCORE')).toBeGreaterThan(before);
  });
});
