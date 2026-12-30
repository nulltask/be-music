// How values cross from JavaScript onto the Lua stack.

import fengariWeb from 'fengari-web';
import type { lua_State } from 'fengari-web';

const { lua, to_luastring } = fengariWeb;
const {
  lua_createtable,
  lua_pushboolean,
  lua_pushinteger,
  lua_pushnil,
  lua_pushnumber,
  lua_pushstring,
  lua_rawseti,
  lua_setfield,
} = lua;

/** What `main_state.timer` returns for a timer that is off: Java's `Long.MIN_VALUE`. */
export const BEATORAJA_LUA_TIMER_OFF_VALUE = -9223372036854775808;

/** What `main_state.number` returns for a number without a value: Java's `Integer.MIN_VALUE`. Skins test for it. */
export const BEATORAJA_LUA_NUMBER_UNSET = -2147483648;

/**
 * Pushes a number as LuaJ represents it: a whole number prints without a fraction, so `"★" .. main_state.number(96)`
 * reads "★12", not "★12.0". Fengari's integers are 32 bits wide, so a larger one stays a float.
 */
export function pushLuaNumber(L: lua_State, value: number): void {
  if (Number.isInteger(value) && Math.abs(value) <= 2_147_483_648 && value !== 2_147_483_648) lua_pushinteger(L, value);
  else lua_pushnumber(L, value);
}

/** Pushes a plain JavaScript value: `null` as nil, an array as a sequence, an object as a table. */
export function pushJSValueAsLua(L: lua_State, value: unknown): void {
  switch (typeof value) {
    case 'boolean':
      lua_pushboolean(L, value ? 1 : 0);
      return;
    case 'number':
      pushLuaNumber(L, value);
      return;
    case 'string':
      lua_pushstring(L, to_luastring(value));
      return;
    case 'object':
      break;
    case 'undefined':
    case 'function':
    case 'symbol':
    case 'bigint':
      lua_pushnil(L);
      return;
  }
  if (value === null) {
    lua_pushnil(L);
    return;
  }
  if (Array.isArray(value)) {
    lua_createtable(L, value.length, 0);
    for (let i = 0; i < value.length; i += 1) {
      pushJSValueAsLua(L, value[i]);
      lua_rawseti(L, -2, i + 1);
    }
    return;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  lua_createtable(L, 0, entries.length);
  for (const [key, v] of entries) {
    pushJSValueAsLua(L, v);
    lua_setfield(L, -2, to_luastring(key));
  }
}
