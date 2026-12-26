import { finiteNumber } from './convert.ts';
import { isBeatorajaLuaFunctionValue, type BeatorajaLuaFunctionValue } from '../lua.ts';
import type { BeatorajaSkinSourceId } from '../types.ts';

export { numberArrayField, numberField } from './convert.ts';

export type BeatorajaNumericPropertyRef = number | BeatorajaLuaFunctionValue;

export function sourceIdField(
  record: Readonly<Record<string, unknown>>,
  key: string,
  fallback: BeatorajaSkinSourceId,
): BeatorajaSkinSourceId {
  return sourceIdValueField(record[key], fallback);
}

export function sourceIdValueField(value: unknown, fallback: BeatorajaSkinSourceId): BeatorajaSkinSourceId {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.length > 0) return value;
  return fallback;
}

export function boolField(record: Readonly<Record<string, unknown>>, key: string, fallback: boolean): boolean {
  const v = record[key];
  if (typeof v === 'boolean') return v;
  // Lua serializes booleans into JS booleans, but JSON skin authors sometimes write `1` / `0`
  // for boolean fields. Honor both shapes — `1` truthy, `0` falsy, anything else falls back.
  if (typeof v === 'number') return v !== 0;
  return fallback;
}

export function positiveIntField(record: Readonly<Record<string, unknown>>, key: string, fallback: number): number {
  const v = finiteNumber(record[key]);
  if (v === undefined) return fallback;
  const truncated = Math.trunc(v);
  return truncated >= 1 ? truncated : fallback;
}

export function integerPropertyField(value: unknown): BeatorajaNumericPropertyRef | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (isBeatorajaLuaFunctionValue(value)) return value;
  return undefined;
}

export function floatPropertyField(value: unknown): BeatorajaNumericPropertyRef | undefined {
  return integerPropertyField(value);
}
