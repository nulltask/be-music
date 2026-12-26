import { hash01 } from '@be-music/player-skin-sdk';

/**
 * The spray a hit throws up: needles of light that leave the line at full speed in a fan, are braked hard, and curve
 * back like water off a rock. Each one's path is a formula of its age, so a frame can be drawn from the hit's seed and
 * age alone.
 */
export interface Spark {
  /** Launch velocity in lane widths per second: sideways, and up (negative). */
  vx: number;
  vy: number;
  /** How hard it is braked, per second. */
  drag: number;
  /** Seconds until it is gone. */
  life: number;
  /** 0..1: how thick it is, few of them much. */
  size: number;
  /** How far its hue strays from the burst's, -1..1. */
  tint: number;
}

/** Seconds a spark lives at most. */
export const SPARK_SECONDS = 0.46;
/** The pull back down, lane widths per second squared. */
const GRAVITY = 20;
/** How far to either side of straight up the fan opens, radians. */
const FAN = 1.36;
/** Successive multiples of the golden ratio fill the fan evenly, however few sparks a burst has. */
const GOLDEN = 0.6180339887498949;

/** The sparks of the burst with `seed`: the first ones of a longer list, so a burst can thin out or fill up. */
export function burstSparks(seed: number, count: number, sparks: Spark[] = []): Spark[] {
  const turn = hash01(seed * 17.9);
  for (let index = sparks.length; index < count; index += 1) {
    const roll = (salt: number): number => hash01(seed * 41.3 + index * 5.17 + salt * 83.1);
    const angle = (((turn + index * GOLDEN) % 1) * 2 - 1) * FAN;
    const slant = Math.abs(angle) / FAN;
    const speed = (20 + 34 * roll(1) ** 1.6) * (1 - 0.35 * slant);
    sparks.push({
      vx: Math.sin(angle) * speed,
      vy: -Math.cos(angle) * speed,
      drag: 8 + 2.6 * roll(2),
      life: SPARK_SECONDS * (0.55 + 0.45 * roll(3)),
      size: roll(4) ** 2,
      tint: roll(5) * 2 - 1,
    });
  }
  return sparks;
}

/** A spark's place, in lane widths from where the hit landed, and its velocity in lane widths per second. */
export interface SparkMotion {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** How `spark` moves `seconds` after the hit, into `out`. */
export function sparkMotionInto(out: SparkMotion, { vx, vy, drag }: Spark, seconds: number): SparkMotion {
  const kept = Math.exp(-drag * seconds);
  const travelled = (1 - kept) / drag;
  // Braked and pulled at once, it settles to falling at this speed.
  const fall = GRAVITY / drag;
  out.vx = vx * kept;
  out.vy = fall + (vy - fall) * kept;
  out.x = vx * travelled;
  out.y = fall * seconds + (vy - fall) * travelled;
  return out;
}

/**
 * How many sparks each of `live` bursts gets when a lone one would throw `wanted`: all of them until together they
 * would pass `budget`, then an even share, so a storm of hits costs no more than a chord.
 */
export function sparkShare(wanted: number, live: number, budget: number): number {
  return Math.max(0, Math.min(Math.round(wanted), Math.floor(budget / Math.max(1, live))));
}
