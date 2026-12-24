import { describe, expect, it } from 'vite-plus/test';
import { BURST_SECONDS, burstMotes, moteColor, moteLight, motePositionInto, moteShare } from './motes.ts';

const SEED = 0.37;
const at = (mote: Parameters<typeof motePositionInto>[1], seconds: number) =>
  motePositionInto({ x: 0, y: 0 }, mote, seconds);

describe('burstMotes', () => {
  it('is the same burst for the same seed, and another for another', () => {
    expect(burstMotes(SEED, 40)).toEqual(burstMotes(SEED, 40));
    expect(burstMotes(SEED, 40)).not.toEqual(burstMotes(SEED + 1, 40));
  });

  it('grows a burst without changing the motes it has', () => {
    const few = burstMotes(SEED, 10);
    const first = structuredClone(few);
    expect(burstMotes(SEED, 30, few)).toEqual(burstMotes(SEED, 30));
    expect(few.slice(0, 10)).toEqual(first);
  });

  it('leaves the line inside its lane and is dark when the burst is over', () => {
    for (const mote of burstMotes(SEED, 200)) {
      expect(Math.abs(mote.from)).toBeLessThanOrEqual(0.5);
      expect(mote.life).toBeLessThanOrEqual(BURST_SECONDS);
      expect(mote.size).toBeGreaterThanOrEqual(0);
      expect(mote.size).toBeLessThanOrEqual(1);
    }
  });
});

describe('motePositionInto', () => {
  it('starts on the line', () => {
    const [mote] = burstMotes(SEED, 1);
    expect(at(mote!, 0).x).toBe(mote!.from);
    expect(at(mote!, 0).y).toBeCloseTo(0);
  });

  it('covers most of its way early, then hangs', () => {
    for (const mote of burstMotes(SEED, 50).filter(({ vy }) => vy < -4)) {
      const early = Math.abs(at(mote, 0.2).y);
      const late = Math.abs(at(mote, 0.6).y - at(mote, 0.4).y);
      expect(early).toBeGreaterThan(late * 2);
    }
  });
});

describe('moteLight', () => {
  it('is full at once and out at the end of its life', () => {
    const [mote] = burstMotes(SEED, 1);
    expect(moteLight(mote!, 0, 0)).toBe(1);
    expect(moteLight(mote!, 0.5, 0.3)).toBeLessThan(1);
    expect(moteLight(mote!, 1, 0.6)).toBe(0);
    expect(moteLight(mote!, -0.1, 0)).toBe(0);
  });
});

describe('moteShare', () => {
  it('gives a lone burst all it wants and a storm an even share of the budget', () => {
    expect(moteShare(130, 1, 900)).toBe(130);
    expect(moteShare(130, 30, 900)).toBe(30);
    expect(moteShare(130, 0, 900)).toBe(130);
    expect(moteShare(-4, 1, 900)).toBe(0);
  });
});

describe('moteColor', () => {
  it('holds hues and lifts to their range', () => {
    expect(moteColor(-1, 0.5)).toBe(moteColor(0, 0.5));
    expect(moteColor(2, 3)).toBe(moteColor(1, 1));
    expect(moteColor(0.2, 0.5)).not.toBe(moteColor(0.8, 0.5));
  });
});
