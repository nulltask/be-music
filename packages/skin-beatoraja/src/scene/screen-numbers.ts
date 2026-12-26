import { clamp } from '@be-music/shared-utils/core';
import type { PlayerTotals } from '@be-music/player-engine/records';
import type { PlayOptions } from '@be-music/player-scene-model';
import { BEATORAJA_NUM } from '../runtime-ids.ts';
import type { BeatorajaWallClock } from './inputs.ts';
import { beatorajaPlayerTotalsNumber } from './player-totals.ts';

/** The player's volumes, 0..1: the system (master) one, the key sounds' and the BGM's. */
export interface BeatorajaVolumes {
  readonly system: number;
  readonly key: number;
  readonly background: number;
}

/** What the numbers every screen shows read: the clock, the time running, the frame rate, the volumes and the totals. */
export interface BeatorajaScreenNumberInput {
  readonly wallClock?: BeatorajaWallClock;
  /** How long the player has been running, in ms (numbers 27-29). */
  readonly operatingMs?: number;
  /** The frame rate (number 20). */
  readonly fps?: number;
  /** The volumes (57-59), 0..1. */
  readonly volumes?: BeatorajaVolumes;
  /** The player's totals over every play (17-19, 30-37, 333). */
  readonly playerTotals?: PlayerTotals;
}

/**
 * The volume numbers (57 system, 58 key, 59 BGM) in whole percent, `(int)(volume * 100)` on beatoraja's floats;
 * `undefined` for another id or without volumes.
 */
export function beatorajaVolumeNumber(id: number, volumes: BeatorajaVolumes | undefined): number | undefined {
  if (volumes === undefined) return undefined;
  const volume =
    id === BEATORAJA_NUM.VOLUME_SYSTEM
      ? volumes.system
      : id === BEATORAJA_NUM.VOLUME_KEY
        ? volumes.key
        : id === BEATORAJA_NUM.VOLUME_BACKGROUND
          ? volumes.background
          : undefined;
  if (volume === undefined || !Number.isFinite(volume)) return undefined;
  return Math.trunc(Math.fround(Math.fround(clamp(volume, 0, 1)) * 100));
}

/**
 * The numbers no screen owns: the clock (21-26), the time running (27-29), the frame rate (20), the volumes (57-59) and
 * the player's totals ({@link beatorajaPlayerTotalsNumber}).
 * `undefined` for another id, or for one the input leaves out.
 */
export function beatorajaScreenNumber(id: number, input: BeatorajaScreenNumberInput): number | undefined {
  const { wallClock, operatingMs } = input;
  switch (id) {
    case BEATORAJA_NUM.TIME_YEAR:
      return wallClock?.year;
    case BEATORAJA_NUM.TIME_MONTH:
      return wallClock?.month;
    case BEATORAJA_NUM.TIME_DAY:
      return wallClock?.day;
    case BEATORAJA_NUM.TIME_HOUR:
      return wallClock?.hour;
    case BEATORAJA_NUM.TIME_MINUTE:
      return wallClock?.minute;
    case BEATORAJA_NUM.TIME_SECOND:
      return wallClock?.second;
    case BEATORAJA_NUM.OPERATING_TIME_HOUR:
      return operatingMs !== undefined ? Math.floor(operatingMs / 3_600_000) : undefined;
    case BEATORAJA_NUM.OPERATING_TIME_MINUTE:
      return operatingMs !== undefined ? Math.floor((operatingMs / 60_000) % 60) : undefined;
    case BEATORAJA_NUM.OPERATING_TIME_SECOND:
      return operatingMs !== undefined ? Math.floor((operatingMs / 1_000) % 60) : undefined;
    case BEATORAJA_NUM.CURRENT_FPS:
      return input.fps;
    default:
      return beatorajaVolumeNumber(id, input.volumes) ?? beatorajaPlayerTotalsNumber(id, input.playerTotals);
  }
}

/** The play options the play-config numbers read. */
export type BeatorajaPlayConfigOptions = Partial<Pick<PlayOptions, 'hiSpeed' | 'noteDurationMs' | 'judgeTimingMs'>>;

/**
 * The play-config numbers off the play screen, as the player set them: the hi-speed (310 its integer part, 311 two
 * decimals, 10 times 100), the note display time and its green number (312 / 313) and the judge timing (12).
 * `undefined` for another id.
 */
export function beatorajaPlayConfigNumber(id: number, options: BeatorajaPlayConfigOptions): number | undefined {
  const { hiSpeed, noteDurationMs, judgeTimingMs } = options;
  switch (id) {
    case BEATORAJA_NUM.HISPEED:
      return hiSpeed !== undefined ? Math.trunc(hiSpeed) : undefined;
    case BEATORAJA_NUM.HISPEED_AFTERDOT:
      return hiSpeed !== undefined ? hiSpeedHundredths(hiSpeed) % 100 : undefined;
    case BEATORAJA_NUM.HISPEED_LR2:
      return hiSpeed !== undefined ? hiSpeedHundredths(hiSpeed) : undefined;
    case BEATORAJA_NUM.DURATION:
      return noteDurationMs !== undefined ? Math.trunc(noteDurationMs) : undefined;
    case BEATORAJA_NUM.DURATION_GREEN:
      return noteDurationMs !== undefined ? Math.trunc((Math.trunc(noteDurationMs) * 3) / 5) : undefined;
    case BEATORAJA_NUM.JUDGETIMING:
      return judgeTimingMs !== undefined && Number.isFinite(judgeTimingMs) ? Math.trunc(judgeTimingMs) : undefined;
    default:
      return undefined;
  }
}

/**
 * `(int) (value * scale)` on beatoraja's `float`s (`IntegerPropertyFactory` 10 / 14 / 310 / 311 / 314), so a cover
 * moved up ten 0.01 steps (0.09999999999999999 as a double) reads 100 per mille, not 99, and a hi-speed of 1.05
 * (1.04999995 as a `float`) reads 104, not 105.
 */
export function castScaledFloat(value: number, scale: number): number {
  return Math.trunc(Math.fround(Math.fround(value) * scale));
}

/** The hi-speed in hundredths (numbers 10 and 311), cut as beatoraja's `float`: 2.3 is 230, not 229. */
export function hiSpeedHundredths(hiSpeed: number): number {
  return castScaledFloat(hiSpeed, 100);
}
