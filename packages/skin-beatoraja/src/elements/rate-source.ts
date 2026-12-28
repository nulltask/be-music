// The fields a `graph[]` and a `slider[]` entry share: the animated source image and the number a rate is made of.

import { isBeatorajaLuaFunctionValue, type BeatorajaLuaFunctionValue } from '../lua.ts';
import { boolField, numberField, positiveIntField, timerIdField } from './fields.ts';

/** The cells of a source rect and the clock that steps them, as on an `image[]` entry. */
export interface BeatorajaSourceAnimation {
  /** Columns and rows of the source rect. */
  divx: number;
  divy: number;
  /** The timer the cells run on: 0 for the scene's clock. The first cell stays while it is off. */
  timer: number;
  /** A `timer` given as a Lua function. */
  timerFunction?: BeatorajaLuaFunctionValue;
  /** How long one round through the cells takes, in ms; 0 keeps the first cell. */
  cycle: number;
}

/** The bounds an `isRefNum` entry rates its number between. */
export interface BeatorajaRateBounds {
  readonly min: number;
  readonly max: number;
}

export function sourceAnimationFields(f: Readonly<Record<string, unknown>>): BeatorajaSourceAnimation {
  return {
    divx: positiveIntField(f, 'divx', 1),
    divy: positiveIntField(f, 'divy', 1),
    timer: timerIdField(f.timer),
    ...(isBeatorajaLuaFunctionValue(f.timer) ? { timerFunction: f.timer } : {}),
    cycle: numberField(f, 'cycle', 0),
  };
}

/** The bounds of an entry whose `type` is a number's id (`isRefNum`); `undefined` for one whose `type` is a rate's. */
export function rateBoundsField(f: Readonly<Record<string, unknown>>): BeatorajaRateBounds | undefined {
  if (!boolField(f, 'isRefNum', false)) return undefined;
  return { min: Math.trunc(numberField(f, 'min', 0)), max: Math.trunc(numberField(f, 'max', 0)) };
}

/**
 * Where a number lies between two bounds, 0 to 1 (`SkinObject.RateProperty`); with `min` above `max` the rate grows as
 * the number falls. `undefined` is a number with no value, which beatoraja holds below every bound.
 */
export function beatorajaNumberRate(value: number | undefined, { min, max }: BeatorajaRateBounds): number {
  const number = value ?? -Infinity;
  if (min < max) {
    if (number > max) return 1;
    return number < min ? 0 : (number - min) / (max - min);
  }
  if (number < max) return 1;
  // Equal bounds leave 0 / 0, which draws nothing.
  return number >= min ? 0 : (number - min) / (max - min);
}
