import { describe, expect, it } from 'vite-plus/test';
import { SPARK_SECONDS, burstSparks, sparkMotionInto, sparkShare, type Spark } from './sparks.ts';

const SEED = 0.37;
const at = (spark: Spark, seconds: number) => sparkMotionInto({ x: 0, y: 0, vx: 0, vy: 0 }, spark, seconds);

describe('burstSparks', () => {
  it('is the same burst for the same seed, and another for another', () => {
    expect(burstSparks(SEED, 20)).toEqual(burstSparks(SEED, 20));
    expect(burstSparks(SEED, 20)).not.toEqual(burstSparks(SEED + 1, 20));
  });

  it('grows a burst without changing the sparks it has', () => {
    const few = burstSparks(SEED, 8);
    const first = structuredClone(few);
    expect(burstSparks(SEED, 24, few)).toEqual(burstSparks(SEED, 24));
    expect(few.slice(0, 8)).toEqual(first);
  });

  it('throws every spark upward, to both sides, and lets none outlive the burst', () => {
    const sparks = burstSparks(SEED, 40);
    for (const { vy, life } of sparks) {
      expect(vy).toBeLessThan(0);
      expect(life).toBeLessThanOrEqual(SPARK_SECONDS);
    }
    const toTheRight = sparks.filter(({ vx }) => vx > 0).length;
    expect(toTheRight).toBeGreaterThan(15);
    expect(toTheRight).toBeLessThan(25);
  });
});

describe('sparkMotionInto', () => {
  it('leaves the line at its launch speed', () => {
    const [spark] = burstSparks(SEED, 1);
    const start = at(spark!, 0);
    expect(start.x).toBeCloseTo(0);
    expect(start.y).toBeCloseTo(0);
    expect(start.vx).toBeCloseTo(spark!.vx);
    expect(start.vy).toBeCloseTo(spark!.vy);
  });

  it('moves the way its velocity says', () => {
    for (const spark of burstSparks(SEED, 12)) {
      const step = 1e-4;
      const before = at(spark, 0.1);
      const after = at(spark, 0.1 + step);
      expect((after.x - before.x) / step).toBeCloseTo(before.vx, 1);
      expect((after.y - before.y) / step).toBeCloseTo(before.vy, 1);
    }
  });

  it('covers most of its way at once, then curves back down', () => {
    for (const spark of burstSparks(SEED, 30).filter(({ vy }) => vy < -15)) {
      expect(-at(spark, 0.1).y).toBeGreaterThan(-(at(spark, 0.3).y - at(spark, 0.1).y));
      expect(at(spark, SPARK_SECONDS).vy).toBeGreaterThan(0);
    }
  });
});

describe('sparkShare', () => {
  it('gives a lone burst all it wants and a storm an even share of the budget', () => {
    expect(sparkShare(130, 1, 900)).toBe(130);
    expect(sparkShare(130, 30, 900)).toBe(30);
    expect(sparkShare(130, 0, 900)).toBe(130);
    expect(sparkShare(-4, 1, 900)).toBe(0);
  });
});
