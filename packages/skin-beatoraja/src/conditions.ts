// The conditional parts of a JSON skin, taken or dropped by the player's options as the skin is loaded.
//
// `JsonSkinSerializer` reads them wherever a skin has objects:
//
//   - in an array, `{ "if": …, "value": {…}, "values": […] }` stands for its value, its values or both, or for nothing
//     when the condition fails;
//   - in the place of one object, an array of `{ "if": …, "value": {…} }` stands for the value of the first of them
//     whose condition holds.
//
// The conditions name options (`property[].item[].op`) only: `901` is one picked, `-901` one not picked, `[901, 911]`
// both and `[[901, 902], 911]` one of the first two and the last.

import { isBeatorajaLuaFunctionValue } from './lua.ts';

type Fields = Readonly<Record<string, unknown>>;

/** The fields of a skin that hold one object, which an array of branches can stand in for. */
const OBJECT_FIELDS: ReadonlySet<string> = new Set(['note', 'gauge', 'songlist', 'bga', 'practice', 'skinpreview']);

/** Stands for a conditional object none of whose branches holds. */
const NO_BRANCH = Symbol('no branch');

/**
 * `skin` with every conditional part resolved for the options picked (`BeatorajaSkinConfig.option`, by name to op).
 * What holds no condition is shared with `skin`, so a skin without any comes back as it is.
 */
export function resolveBeatorajaSkinConditions<T extends object>(
  skin: T,
  option: Readonly<Record<string, number>> | undefined,
): T {
  const picked = new Set(Object.values(option ?? {}));
  return resolveObject(skin as Fields, picked) as T;
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !isBeatorajaLuaFunctionValue(value);
}

function resolveValue(value: unknown, picked: ReadonlySet<number>): unknown {
  if (Array.isArray(value)) return resolveArray(value, picked);
  return isFields(value) ? resolveObject(value, picked) : value;
}

function resolveObject(fields: Fields, picked: ReadonlySet<number>): Fields {
  let resolved: Record<string, unknown> | undefined;
  // `for…in` over a skin's plain objects reads a field without looking its name up again.
  for (const name in fields) {
    const value = fields[name];
    // Nearly every field of a skin is a number or a text, which holds no condition.
    if (typeof value !== 'object' || value === null) continue;
    const next =
      OBJECT_FIELDS.has(name) && isBranches(value) ? resolveBranches(value, picked) : resolveValue(value, picked);
    if (next === value) continue;
    resolved ??= { ...fields };
    if (next === NO_BRANCH) delete resolved[name];
    else resolved[name] = next;
  }
  return resolved ?? fields;
}

function resolveArray(items: readonly unknown[], picked: ReadonlySet<number>): readonly unknown[] {
  // Made at the first item that changes: nearly every list of a skin comes back as it is.
  let resolved: unknown[] | undefined;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (typeof item !== 'object' || item === null) {
      resolved?.push(item);
    } else if (isFields(item) && 'if' in item && ('value' in item || 'values' in item)) {
      resolved ??= items.slice(0, index);
      if (!holds(item.if, picked)) continue;
      if ('value' in item) push(resolved, resolveItem(item.value, picked));
      if (Array.isArray(item.values)) for (const part of resolveArray(item.values, picked)) resolved.push(part);
      else if (isFields(item.values)) push(resolved, resolveItem(item.values, picked));
    } else {
      const next = resolveItem(item, picked);
      if (resolved === undefined && next !== item) resolved = items.slice(0, index);
      if (resolved !== undefined) push(resolved, next);
    }
  }
  return resolved ?? items;
}

function push(items: unknown[], item: unknown): void {
  if (item !== NO_BRANCH) items.push(item);
}

/** An item of an array: a conditional object when it is an array of branches. */
function resolveItem(item: unknown, picked: ReadonlySet<number>): unknown {
  return isBranches(item) ? resolveBranches(item, picked) : resolveValue(item, picked);
}

/** Whether `value`, found in the place of one object, is the branches of a conditional one (an `else` has no `if`). */
function isBranches(value: unknown): value is readonly Fields[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) => isFields(item) && 'value' in item);
}

function resolveBranches(branches: readonly Fields[], picked: ReadonlySet<number>): unknown {
  const branch = branches.find((candidate) => holds(candidate.if, picked));
  return branch === undefined ? NO_BRANCH : resolveItem(branch.value, picked);
}

/** Whether a condition holds (`JsonSkinSerializer.testOption`); without one it does. */
function holds(condition: unknown, picked: ReadonlySet<number>): boolean {
  const isPicked = (op: unknown): boolean => typeof op === 'number' && (op >= 0 ? picked.has(op) : !picked.has(-op));
  if (condition === undefined || condition === null) return true;
  if (!Array.isArray(condition)) return isPicked(condition);
  return condition.every((part) => (Array.isArray(part) ? part.some(isPicked) : isPicked(part)));
}
