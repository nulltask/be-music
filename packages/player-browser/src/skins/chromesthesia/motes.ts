import { hash01 } from '@be-music/player-skin-sdk';
import { spectrumHex } from './color.ts';

/**
 * The dust a hit throws up. It leaves fast, stops almost at once, and then it hangs there, drifting and swaying as if on
 * a slow current, until its light goes out. Each mote's path is a formula of its age, so a frame can be drawn from the
 * hit's seed and age alone, whatever frames came before it.
 */
export interface Mote {
  /** Where along the lane it leaves the line, -1..1. */
  from: number;
  /** Launch speed in lane widths per second: sideways, and up (negative). */
  vx: number;
  vy: number;
  /** How hard it is slowed, per second. */
  drag: number;
  /** Speed it settles to, lane widths per second; negative rises. */
  drift: number;
  /** Sway once it hangs: how wide (lane widths), how fast (radians per second), and where in the swing it starts. */
  sway: number;
  tempo: number;
  phase: number;
  /** 0..1, few of them large. */
  size: number;
  /** Seconds until it is dark. */
  life: number;
  /** How far its hue strays from the burst's, -1..1. */
  tint: number;
}

/** Seconds a mote lives at most; a hit effect is over by then. */
export const BURST_SECONDS = 0.9;

/** The motes of the burst with `seed`: the first ones of a longer list, so a burst can thin out or fill up. */
export function burstMotes(seed: number, count: number, motes: Mote[] = []): Mote[] {
  for (let index = motes.length; index < count; index += 1) {
    const roll = (salt: number): number => hash01(seed * 53.17 + index * 7.31 + salt * 101.9);
    // A crown: most leave steeply, a few low along the line. Fast ones are rare.
    const angle = (roll(1) + roll(2) - 1) * 1.15;
    const speed = 3 + 15 * roll(3) ** 2.2;
    const size = roll(4) ** 3.2;
    motes.push({
      from: (roll(5) * 2 - 1) * 0.42,
      vx: Math.sin(angle) * speed * 0.62,
      vy: -Math.cos(angle) * speed,
      drag: 7.5 - 2.5 * size + 2 * roll(6),
      drift: -(0.12 + 0.5 * roll(7)),
      sway: 0.08 + 0.1 * roll(8),
      tempo: 3.4 + 1.6 * roll(9),
      // Neighbours swing nearly together, so the dust moves as one body.
      phase: angle * 1.8 + roll(10) * 0.9,
      size,
      life: BURST_SECONDS * (0.42 + 0.58 * roll(11) ** 0.7),
      tint: roll(12) * 2 - 1,
    });
  }
  return motes;
}

/** Where `mote` is `seconds` after the hit, in lane widths from the middle of the lane on the line, into `out`. */
export function motePositionInto(out: { x: number; y: number }, mote: Mote, seconds: number): { x: number; y: number } {
  const { drag } = mote;
  const slowed = 1 - Math.exp(-drag * seconds);
  const travelled = slowed / drag;
  out.x = mote.from + mote.vx * travelled + mote.sway * Math.sin(mote.phase + mote.tempo * seconds) * slowed;
  // It gives up its launch speed and takes on its drift at the same rate.
  out.y = mote.vy * travelled + mote.drift * (seconds - travelled);
  return out;
}

/** How bright a mote is at `age` (0..1 of its life): full at once, a long fade, and a glimmer while it hangs. */
export function moteLight(mote: Mote, age: number, seconds: number): number {
  if (age >= 1 || age < 0) return 0;
  const glimmer = 1 - 0.35 * age * (0.5 + 0.5 * Math.sin(mote.phase * 3 + seconds * (14 + mote.tempo)));
  return (1 - age) ** 1.25 * glimmer;
}

/**
 * How many motes each of `live` bursts gets when a lone one would throw `wanted`: all of them until together they
 * would pass `budget`, then an even share, so a storm of hits costs no more than a chord.
 */
export function moteShare(wanted: number, live: number, budget: number): number {
  return Math.max(0, Math.min(Math.round(wanted), Math.floor(budget / Math.max(1, live))));
}

const LIFTS = 8;
const COLORS: (number | undefined)[] = [];

/** {@link spectrumHex} in {@link LIFTS} steps of lift, remembered: thousands of motes ask every frame. */
export function moteColor(hue: number, lift: number): number {
  const at = Math.round(Math.max(0, Math.min(1, hue)) * 64);
  const step = Math.round(Math.max(0, Math.min(1, lift)) * LIFTS);
  return (COLORS[at * (LIFTS + 1) + step] ??= spectrumHex(at / 64, step / LIFTS));
}
