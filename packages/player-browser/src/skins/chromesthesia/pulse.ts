import { bandLevel, type AudioDrive } from '@be-music/player-skin-sdk';

/** How many kicks are followed at once: enough for the last one's wave to run its course under the next ones. */
export const KICK_COUNT = 4;
/** The kick drum's bands of the 16. */
const KICK_BANDS = 3;
/** How long (s) the ear takes to get used to a new low end. */
const ADAPT_SECONDS = 1.2;
/** Shortest time (s) between two kicks. */
const COOLDOWN_SECONDS = 0.13;
/** How far the low end must leap within a frame to count as a kick. */
const LEAP = 0.06;
/** A kick older than this has died out. */
const FORGET_SECONDS = 30;

/** The recent kicks of the music, for a body that contracts on each one and passes the wave down its length. */
export interface KickTrain {
  /** Seconds since each of the last kicks, newest first. */
  ages: number[];
  /** How hard each one hit, 0..1. */
  powers: number[];
  mean: number;
  low: number;
}

export function createKickTrain(): KickTrain {
  return {
    ages: Array.from({ length: KICK_COUNT }, () => FORGET_SECONDS),
    powers: Array.from({ length: KICK_COUNT }, () => 0),
    mean: 0,
    low: 0,
  };
}

/**
 * Moves `train` on by `dt` seconds of `drive`, in place, and returns the power of a kick that landed in it (0 when none
 * did). Only the attack counts: the low end leaping up, or an onset while it stands above what the ear is used to.
 */
export function stepKickTrain(train: KickTrain, drive: Pick<AudioDrive, 'bands' | 'onset'>, dt: number): number {
  const step = Math.max(0, dt);
  for (let index = 0; index < KICK_COUNT; index += 1) {
    train.ages[index] = Math.min(FORGET_SECONDS, train.ages[index]! + step);
  }
  let low = 0;
  for (let band = 0; band < KICK_BANDS; band += 1) low += bandLevel(drive.bands, band, 16) / KICK_BANDS;
  const rise = low - train.low;
  const above = low - train.mean;
  train.low = low;
  train.mean += above * (1 - Math.exp(-step / ADAPT_SECONDS));
  if (train.ages[0]! < COOLDOWN_SECONDS || !(rise > LEAP || (drive.onset > 0.6 && above > 0.05))) return 0;
  const power = Math.min(1, 0.45 + Math.max(rise, above) * 1.8);
  addKick(train, power);
  return power;
}

/** Puts a kick of `power` at the head of `train`: a hit the player makes, or a beat with no sound to go by. */
export function addKick(train: KickTrain, power: number): void {
  train.ages.unshift(0);
  train.ages.length = KICK_COUNT;
  train.powers.unshift(Math.max(0, Math.min(1, power)));
  train.powers.length = KICK_COUNT;
}
