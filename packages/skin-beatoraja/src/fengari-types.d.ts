// Minimal Fengari type surface. Fengari ships no declaration files, so we hand-roll only the bindings the Lua
// evaluator (`lua.ts`) actually touches. Each typed field corresponds 1:1 to a runtime field.

declare module 'fengari' {
  // `lua_State` is opaque from our perspective — we only ever pass it back to fengari APIs.
  // Using a distinct branded type keeps it out of accidental shape-compatible spots.
  export interface lua_State {
    readonly __luaStateBrand: unique symbol;
  }

  export type LuaCFunction = (L: lua_State) => number;
  export type LuaHook = (L: lua_State, activation: unknown) => void;

  export const lua: {
    LUA_OK: number;
    LUA_ERRRUN: number;
    LUA_ERRSYNTAX: number;
    LUA_ERRMEM: number;
    LUA_TNIL: number;
    LUA_TBOOLEAN: number;
    LUA_TNUMBER: number;
    LUA_TSTRING: number;
    LUA_TTABLE: number;
    LUA_TFUNCTION: number;
    LUA_TUSERDATA: number;
    LUA_TTHREAD: number;
    LUA_REGISTRYINDEX: number;
    LUA_MULTRET: number;
    LUA_MASKCOUNT: number;
    LUA_OPLT: number;

    lua_call: (L: lua_State, nargs: number, nresults: number) => void;
    lua_pcall: (L: lua_State, nargs: number, nresults: number, errfunc: number) => number;
    lua_createtable: (L: lua_State, narr: number, nrec: number) => void;
    lua_newtable: (L: lua_State) => void;
    lua_pushvalue: (L: lua_State, idx: number) => void;
    lua_pushnil: (L: lua_State) => void;
    lua_pushboolean: (L: lua_State, b: boolean | number) => void;
    lua_pushnumber: (L: lua_State, n: number) => void;
    lua_pushinteger: (L: lua_State, n: number) => void;
    lua_pushstring: (L: lua_State, s: Uint8Array | string | null) => void;
    lua_pushjsfunction: (L: lua_State, fn: LuaCFunction) => void;
    lua_pushcfunction: (L: lua_State, fn: LuaCFunction) => void;
    lua_setfield: (L: lua_State, idx: number, k: Uint8Array | string) => void;
    lua_getfield: (L: lua_State, idx: number, k: Uint8Array | string) => number;
    lua_setglobal: (L: lua_State, name: Uint8Array | string) => void;
    lua_getglobal: (L: lua_State, name: Uint8Array | string) => number;
    lua_settop: (L: lua_State, idx: number) => void;
    /** Makes room for `n` more values on the stack, or answers `false` where it cannot. */
    lua_checkstack: (L: lua_State, n: number) => boolean | number;
    lua_gettop: (L: lua_State) => number;
    lua_pop: (L: lua_State, n: number) => void;
    lua_remove: (L: lua_State, idx: number) => void;
    lua_insert: (L: lua_State, idx: number) => void;
    lua_replace: (L: lua_State, idx: number) => void;
    lua_copy: (L: lua_State, fromidx: number, toidx: number) => void;
    lua_type: (L: lua_State, idx: number) => number;
    lua_typename: (L: lua_State, t: number) => Uint8Array;
    lua_isnil: (L: lua_State, idx: number) => boolean;
    lua_isinteger: (L: lua_State, idx: number) => boolean;
    lua_isnumber: (L: lua_State, idx: number) => boolean;
    lua_tointeger: (L: lua_State, idx: number) => number;
    lua_tonumber: (L: lua_State, idx: number) => number;
    lua_tostring: (L: lua_State, idx: number) => Uint8Array;
    lua_tojsstring: (L: lua_State, idx: number) => string;
    /** The value itself of a table, a function or a userdata: the same object for the same value. */
    lua_topointer: (L: lua_State, idx: number) => object | null;
    lua_tocfunction: (L: lua_State, idx: number) => LuaCFunction | null;
    lua_toboolean: (L: lua_State, idx: number) => boolean;
    lua_next: (L: lua_State, idx: number) => number;
    lua_rawlen: (L: lua_State, idx: number) => number;
    lua_rawget: (L: lua_State, idx: number) => number;
    lua_compare: (L: lua_State, idx1: number, idx2: number, op: number) => boolean | number;
    lua_rawequal: (L: lua_State, idx1: number, idx2: number) => boolean;
    lua_rawgeti: (L: lua_State, idx: number, n: number) => number;
    lua_rawseti: (L: lua_State, idx: number, n: number) => void;
    lua_settable: (L: lua_State, idx: number) => void;
    lua_concat: (L: lua_State, n: number) => void;
    lua_setmetatable: (L: lua_State, idx: number) => number;
    lua_getmetatable: (L: lua_State, idx: number) => number;
    lua_setupvalue: (L: lua_State, funcindex: number, n: number) => Uint8Array | null;
    lua_sethook: (L: lua_State, hook: LuaHook | null, mask: number, count: number) => void;
    lua_gethookcount: (L: lua_State) => number;
    lua_close: (L: lua_State) => void;
  };

  export const lauxlib: {
    luaL_newstate: () => lua_State;
    luaL_loadbuffer: (L: lua_State, buff: Uint8Array, sz: number, name: Uint8Array | string) => number;
    luaL_loadbufferx: (
      L: lua_State,
      buff: Uint8Array,
      sz: number,
      name: Uint8Array | string,
      mode: Uint8Array | string | null,
    ) => number;
    luaL_loadstring: (L: lua_State, s: Uint8Array | string) => number;
    luaL_requiref: (L: lua_State, modname: Uint8Array | string, openf: LuaCFunction, glb: number) => void;
    luaL_error: (L: lua_State, fmt: Uint8Array | string, ...args: unknown[]) => number;
    luaL_checklstring: (L: lua_State, narg: number) => Uint8Array;
    luaL_checkstring: (L: lua_State, narg: number) => Uint8Array;
    luaL_checknumber: (L: lua_State, narg: number) => number;
    luaL_checkinteger: (L: lua_State, narg: number) => number;
    luaL_checkany: (L: lua_State, narg: number) => void;
    luaL_ref: (L: lua_State, t: number) => number;
    luaL_unref: (L: lua_State, t: number, ref: number) => void;
    luaL_optstring: (L: lua_State, narg: number, def: Uint8Array | string) => Uint8Array;
    luaL_optnumber: (L: lua_State, narg: number, def: number) => number;
    luaL_optinteger: (L: lua_State, narg: number, def: number) => number;
    luaL_dostring: (L: lua_State, s: Uint8Array | string) => number;
  };

  export const lualib: {
    luaL_openlibs: (L: lua_State) => void;
  };

  export function to_luastring(s: string): Uint8Array;
  export function to_jsstring(s: Uint8Array | string): string;
  export function luastring_of(...bytes: number[]): Uint8Array;
}

// `fengari-web` re-exports the same `lua` / `lauxlib` / `lualib` / `to_luastring` shapes as `fengari` itself, so we
// declare it as the same module surface. Unlike `fengari`, `fengari-web` ships a webpack UMD bundle whose
// `module.exports` is built at runtime (an IIFE return value) rather than plain `exports.x = ...` assignments, so
// Node's static cjs-module-lexer can't discover named exports on it — the package must be imported as a single
// default value and destructured, hence the shape below is a default export instead of `fengari`'s named ones.
declare module 'fengari-web' {
  import type { lua, lauxlib, lualib, lua_State, LuaCFunction, to_luastring, to_jsstring, luastring_of } from 'fengari';

  export type { lua_State, LuaCFunction };

  const fengariWeb: {
    lua: typeof lua;
    lauxlib: typeof lauxlib;
    lualib: typeof lualib;
    to_luastring: typeof to_luastring;
    to_jsstring: typeof to_jsstring;
    luastring_of: typeof luastring_of;
  };
  export default fengariWeb;
}
