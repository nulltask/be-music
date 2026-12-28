// The parts of LuaJ's standard library that Lua 5.3 has otherwise or no longer has: the order `next` and `pairs` go
// through a table in, `table.sort`, the functions 5.3 took out of `math`, `bit32`, and what `collectgarbage` answers.
// LuaJ's numbers are in the VM itself (`scripts/patch-fengari.ts`).

import fengariWeb from 'fengari-web';
import type { LuaCFunction, lua_State } from 'fengari-web';
import { pushLuaNumber } from './lua-values.ts';

const { lauxlib, lua, to_luastring } = fengariWeb;
const {
  LUA_OPLT,
  LUA_TFUNCTION,
  LUA_TNIL,
  LUA_TNUMBER,
  LUA_TSTRING,
  LUA_TTABLE,
  lua_call,
  lua_compare,
  lua_createtable,
  lua_getglobal,
  lua_gettop,
  lua_insert,
  lua_isinteger,
  lua_next,
  lua_pop,
  lua_pushboolean,
  lua_pushinteger,
  lua_pushjsfunction,
  lua_pushnil,
  lua_pushvalue,
  lua_rawgeti,
  lua_rawlen,
  lua_rawseti,
  lua_setfield,
  lua_setglobal,
  lua_settop,
  lua_toboolean,
  lua_tointeger,
  lua_tojsstring,
  lua_topointer,
  lua_type,
} = lua;
const { luaL_checkinteger, luaL_checknumber, luaL_error, luaL_optinteger } = lauxlib;

/** Puts LuaJ's versions in place, over the libraries the state has opened. */
export function setupLuaBase(L: lua_State): void {
  lua_pushjsfunction(L, next);
  lua_setglobal(L, to_luastring('next'));
  lua_pushjsfunction(L, pairs);
  lua_setglobal(L, to_luastring('pairs'));

  lua_getglobal(L, to_luastring('math'));
  setFunctions(L, MATH_FUNCTIONS);
  lua_pop(L, 1);

  lua_getglobal(L, to_luastring('table'));
  setFunctions(L, { sort });
  lua_pop(L, 1);

  // 5.3 added this one.
  lua_getglobal(L, to_luastring('coroutine'));
  lua_pushnil(L);
  lua_setfield(L, -2, to_luastring('isyieldable'));
  lua_pop(L, 1);

  lua_pushjsfunction(L, collectGarbage);
  lua_setglobal(L, to_luastring('collectgarbage'));

  lua_createtable(L, 0, Object.keys(BIT32_FUNCTIONS).length);
  setFunctions(L, BIT32_FUNCTIONS);
  lua_setglobal(L, to_luastring('bit32'));
}

/** `collectgarbage`: the browser frees memory on its own and tells no size, so a count is 0. */
const collectGarbage: LuaCFunction = (L) => {
  const option = lua_type(L, 1) === LUA_TSTRING ? lua_tojsstring(L, 1) : 'collect';
  switch (option) {
    case 'collect':
      lua_pushinteger(L, 0);
      return 1;
    case 'count':
      lua_pushinteger(L, 0);
      lua_pushinteger(L, 0);
      return 2;
    case 'step':
      lua_pushboolean(L, true);
      return 1;
    default:
      return luaL_error(L, to_luastring(`bad argument #1 to 'collectgarbage' (invalid option '${option}')`));
  }
};

/** Sets each function as a field of the table on top of the stack. */
function setFunctions(L: lua_State, functions: Readonly<Record<string, LuaCFunction>>): void {
  for (const [name, fn] of Object.entries(functions)) {
    lua_pushjsfunction(L, fn);
    lua_setfield(L, -2, to_luastring(name));
  }
}

/**
 * `next`: the array of a table first, 1, 2, 3, …, then its other keys. fengari goes by the order the keys came in, and
 * a constructor fills its array from the end, so `pairs({ a, b, c })` ran c, b, a and a skin that adds its elements
 * that way was drawn upside down. The keys after the array come in the order they were added; LuaJ takes them by their
 * hash.
 */
const next: LuaCFunction = (L) => {
  checkTable(L, 'next');
  lua_settop(L, 2);
  if (lua_type(L, 2) === LUA_TNIL || isArrayIndex(L, 2)) {
    const starts = lua_type(L, 2) === LUA_TNIL;
    if (starts) arrayTraversals.delete(lua_topointer(L, 1)!);
    const index = starts ? 1 : lua_tointeger(L, 2) + 1;
    if (pushArrayEntry(L, index)) return 2;
    const later = nextIndexPastGap(L, index);
    if (later !== undefined) {
      pushArrayEntry(L, later);
      return 2;
    }
    lua_settop(L, 1);
    lua_pushnil(L);
  }
  while (lua_next(L, 1) !== 0) {
    if (!isArrayIndex(L, -2)) return 2;
    lua_pop(L, 1);
  }
  lua_pushnil(L);
  return 1;
};

const pairs: LuaCFunction = (L) => {
  checkTable(L, 'pairs');
  lua_pushjsfunction(L, next);
  lua_pushvalue(L, 1);
  lua_pushnil(L);
  return 3;
};

function checkTable(L: lua_State, name: string): void {
  if (lua_type(L, 1) !== LUA_TTABLE) luaL_error(L, to_luastring(`bad argument #1 to '${name}' (table expected)`));
}

function isArrayIndex(L: lua_State, at: number): boolean {
  return lua_type(L, at) === LUA_TNUMBER && lua_isinteger(L, at) && lua_tointeger(L, at) > 0;
}

/** Pushes an index of the table at 1 and its value, or nothing where it has none. */
function pushArrayEntry(L: lua_State, index: number): boolean {
  if (lua_rawgeti(L, 1, index) === LUA_TNIL) {
    lua_pop(L, 1);
    return false;
  }
  lua_pushinteger(L, index);
  lua_insert(L, -2);
  return true;
}

/** The indexes of a table with gaps, in order, and the place of the one its traversal is at. */
interface ArrayTraversal {
  readonly indexes: readonly number[];
  at: number;
}

/**
 * The traversals under way of tables with gaps, by the table: each gap would otherwise look through the whole table for
 * the index after it.
 */
const arrayTraversals = new WeakMap<object, ArrayTraversal>();

/** The first index of the table at 1 past a gap at `gap`, whose predecessor the traversal is at. */
function nextIndexPastGap(L: lua_State, gap: number): number | undefined {
  const table = lua_topointer(L, 1)!;
  let traversal = arrayTraversals.get(table);
  if (traversal !== undefined) skipTo(traversal, gap);
  // One that is not at the entry before the gap belongs to another loop over the table.
  if (traversal === undefined || traversal.indexes[traversal.at] !== gap - 1) {
    traversal = { indexes: arrayIndexes(L), at: -1 };
    skipTo(traversal, gap);
    arrayTraversals.set(table, traversal);
  }
  for (let at = traversal.at + 1; at < traversal.indexes.length; at += 1) {
    const index = traversal.indexes[at]!;
    // The loop may have cleared an entry it had not come to.
    if (lua_rawgeti(L, 1, index) !== LUA_TNIL) {
      lua_pop(L, 1);
      traversal.at = at;
      return index;
    }
    lua_pop(L, 1);
  }
  arrayTraversals.delete(table);
  return undefined;
}

/** Moves a traversal over the entries before `gap`, which the loop took without asking for them. */
function skipTo(traversal: ArrayTraversal, gap: number): void {
  while ((traversal.indexes[traversal.at + 1] ?? gap) < gap) traversal.at += 1;
}

/** Every index of the table at 1, in order. */
function arrayIndexes(L: lua_State): number[] {
  const indexes: number[] = [];
  lua_pushnil(L);
  while (lua_next(L, 1) !== 0) {
    if (isArrayIndex(L, -2)) indexes.push(lua_tointeger(L, -2));
    lua_pop(L, 1);
  }
  return indexes.sort((left, right) => left - right);
}

/**
 * `table.sort` by the heap sort of LuaJ (`LuaTable.heapSort`). The quicksort of 5.3 raises "invalid order function" for
 * a function that holds an entry before its equal (`a <= b`), and leaves entries that tie in another order.
 */
const sort: LuaCFunction = (L) => {
  checkTable(L, 'sort');
  const byFunction = lua_type(L, 2) === LUA_TFUNCTION;
  if (!byFunction && lua_type(L, 2) > LUA_TNIL) {
    return luaL_error(L, to_luastring("bad argument #2 to 'sort' (function expected)"));
  }
  lua_settop(L, 2);

  /** Whether the entry at `left` goes before the one at `right`. */
  const before = (left: number, right: number): boolean => {
    if (byFunction) lua_pushvalue(L, 2);
    const holds = lua_rawgeti(L, 1, left) !== LUA_TNIL && lua_rawgeti(L, 1, right) !== LUA_TNIL;
    let result = false;
    if (holds && byFunction) {
      lua_call(L, 2, 1);
      result = Boolean(lua_toboolean(L, -1));
    } else if (holds) {
      result = Boolean(lua_compare(L, -2, -1, LUA_OPLT));
    }
    lua_settop(L, 2);
    return result;
  };
  const swap = (left: number, right: number): void => {
    lua_rawgeti(L, 1, left);
    lua_rawgeti(L, 1, right);
    lua_rawseti(L, 1, left);
    lua_rawseti(L, 1, right);
  };
  /** Sinks the entry at `start` below the larger ones under it, in the heap that ends at `end`. */
  const siftDown = (start: number, end: number): void => {
    let root = start;
    while (root * 2 <= end) {
      let child = root * 2;
      if (child < end && before(child, child + 1)) child += 1;
      if (!before(root, child)) return;
      swap(root, child);
      root = child;
    }
  };

  const count = lua_rawlen(L, 1);
  for (let start = Math.floor(count / 2); start >= 1; start -= 1) siftDown(start, count);
  for (let end = count; end > 1; end -= 1) {
    swap(end, 1);
    siftDown(1, end - 1);
  }
  return 0;
};

const unary =
  (compute: (x: number) => number): LuaCFunction =>
  (L) => {
    pushLuaNumber(L, compute(luaL_checknumber(L, 1)));
    return 1;
  };

const binary =
  (compute: (x: number, y: number) => number): LuaCFunction =>
  (L) => {
    pushLuaNumber(L, compute(luaL_checknumber(L, 1), luaL_checknumber(L, 2)));
    return 1;
  };

/** What 5.3 took out of `math` (`MathLib` and `JseMathLib` of LuaJ). */
const MATH_FUNCTIONS: Readonly<Record<string, LuaCFunction>> = {
  atan2: binary(Math.atan2),
  cosh: unary(Math.cosh),
  pow: binary(Math.pow),
  sinh: unary(Math.sinh),
  tanh: unary(Math.tanh),
  ldexp: binary((x, exponent) => x * 2 ** exponent),
  frexp: (L) => {
    const x = luaL_checknumber(L, 1);
    let exponent = x === 0 ? 0 : Math.floor(Math.log2(Math.abs(x))) + 1;
    let mantissa = x / 2 ** exponent;
    if (Math.abs(mantissa) >= 1) {
      mantissa /= 2;
      exponent += 1;
    }
    pushLuaNumber(L, mantissa);
    pushLuaNumber(L, exponent);
    return 2;
  },
};

/** A 32-bit argument: a larger or a negative number wraps around. */
const bits = (L: lua_State, at: number): number => luaL_checkinteger(L, at) | 0;

function pushBits(L: lua_State, value: number): number {
  pushLuaNumber(L, value >>> 0);
  return 1;
}

function foldBits(L: lua_State, start: number, combine: (left: number, right: number) => number): number {
  let value = start;
  for (let at = 1; at <= lua_gettop(L); at += 1) value = combine(value, bits(L, at));
  return value;
}

/** Shifts to the left by `by` places, to the right by a negative number; nothing is left past 31. */
function shift(value: number, by: number): number {
  if (Math.abs(by) > 31) return 0;
  return by >= 0 ? value << by : value >>> -by;
}

function rotate(value: number, by: number): number {
  const places = by & 31;
  return places === 0 ? value : (value << places) | (value >>> (32 - places));
}

/** The mask of a field `width` bits wide that `extract` and `replace` take from argument `at` on, and its place. */
function checkField(L: lua_State, at: number): { readonly field: number; readonly mask: number } {
  const field = luaL_checkinteger(L, at);
  const width = luaL_optinteger(L, at + 1, 1);
  if (field < 0) luaL_error(L, to_luastring('field cannot be negative'));
  if (width <= 0) luaL_error(L, to_luastring('width must be positive'));
  if (field + width > 32) luaL_error(L, to_luastring('trying to access non-existent bits'));
  return { field, mask: -1 >>> (32 - width) };
}

const BIT32_FUNCTIONS: Readonly<Record<string, LuaCFunction>> = {
  band: (L) =>
    pushBits(
      L,
      foldBits(L, -1, (left, right) => left & right),
    ),
  bor: (L) =>
    pushBits(
      L,
      foldBits(L, 0, (left, right) => left | right),
    ),
  bxor: (L) =>
    pushBits(
      L,
      foldBits(L, 0, (left, right) => left ^ right),
    ),
  btest: (L) => {
    lua_pushboolean(L, foldBits(L, -1, (left, right) => left & right) !== 0);
    return 1;
  },
  bnot: (L) => pushBits(L, ~bits(L, 1)),
  lshift: (L) => pushBits(L, shift(bits(L, 1), luaL_checkinteger(L, 2))),
  rshift: (L) => pushBits(L, shift(bits(L, 1), -luaL_checkinteger(L, 2))),
  arshift: (L) => {
    const by = luaL_checkinteger(L, 2);
    return pushBits(L, by >= 0 ? bits(L, 1) >> Math.min(by, 31) : shift(bits(L, 1), -by));
  },
  lrotate: (L) => pushBits(L, rotate(bits(L, 1), luaL_checkinteger(L, 2))),
  rrotate: (L) => pushBits(L, rotate(bits(L, 1), -luaL_checkinteger(L, 2))),
  extract: (L) => {
    const { field, mask } = checkField(L, 2);
    return pushBits(L, (bits(L, 1) >>> field) & mask);
  },
  replace: (L) => {
    const { field, mask } = checkField(L, 3);
    return pushBits(L, (bits(L, 1) & ~(mask << field)) | ((bits(L, 2) & mask) << field));
  },
};
