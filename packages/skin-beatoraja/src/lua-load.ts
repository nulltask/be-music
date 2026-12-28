// `load` and `loadfile` as LuaJ's BaseLib has them (it has no `loadstring`), closed to what a skin must not reach: only
// Lua source is taken, never compiled code, and a chunk without an environment of its own gets the sandbox's globals.

import fengariWeb from 'fengari-web';
import type { lua_State, LuaCFunction } from 'fengari-web';
import { loadLuaFile } from './lua-chunks.ts';

const { lauxlib, lua, to_luastring } = fengariWeb;
const {
  LUA_OK,
  LUA_TFUNCTION,
  LUA_TNIL,
  LUA_TNUMBER,
  LUA_TSTRING,
  lua_call,
  lua_gettop,
  lua_insert,
  lua_pop,
  lua_pushjsfunction,
  lua_pushnil,
  lua_pushstring,
  lua_pushvalue,
  lua_setglobal,
  lua_setupvalue,
  lua_tojsstring,
  lua_tostring,
  lua_type,
  lua_typename,
} = lua;
const { luaL_error, luaL_loadbufferx } = lauxlib;

/** The argument both functions take a chunk's environment from is behind its mode. */
const LOAD_ENVIRONMENT = 4;
const LOADFILE_ENVIRONMENT = 3;

/** Sets the globals `load` and `loadfile`; `read` gives a file of the skin by its path. */
export function setupLuaLoad(L: lua_State, read: (path: string) => Uint8Array | undefined): void {
  lua_pushjsfunction(L, load);
  lua_setglobal(L, to_luastring('load'));

  lua_pushjsfunction(L, (state) => {
    const type = lua_type(state, 1);
    // Without a name LuaJ reads its standard input, which a skin does not have: an empty chunk.
    if (lua_gettop(state) === 0 || type === LUA_TNIL) {
      return pushChunk(state, loadText(state, new Uint8Array(), to_luastring('=stdin')), LOADFILE_ENVIRONMENT);
    }
    if (type !== LUA_TSTRING) return raiseArgument(state, 'loadfile', 'string');
    const path = lua_tojsstring(state, 1);
    const source = read(path);
    if (source === undefined) return pushFailure(state, `cannot open ${path}: No such file or directory`);
    return pushChunk(state, loadLuaFile(state, source, path), LOADFILE_ENVIRONMENT);
  });
  lua_setglobal(L, to_luastring('loadfile'));
}

const load: LuaCFunction = (state) => {
  const type = lua_type(state, 1);
  const isSource = type === LUA_TSTRING || type === LUA_TNUMBER;
  if (!isSource && type !== LUA_TFUNCTION) return raiseArgument(state, 'load', 'string or function');
  const source = isSource ? lua_tostring(state, 1).slice() : readPieces(state);
  const named = lua_type(state, 2) === LUA_TSTRING;
  const name = named ? lua_tostring(state, 2).slice() : isSource ? source : to_luastring('=(load)');
  return pushChunk(state, loadText(state, source, name), LOAD_ENVIRONMENT);
};

/** Calls the function at 1 until it returns nil or an empty string, and joins what it returned. */
function readPieces(L: lua_State): Uint8Array {
  const pieces: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    lua_pushvalue(L, 1);
    lua_call(L, 0, 1);
    const type = lua_type(L, -1);
    if (type !== LUA_TNIL && type !== LUA_TSTRING) {
      luaL_error(L, to_luastring('reader function must return a string'));
    }
    const piece = type === LUA_TNIL ? undefined : lua_tostring(L, -1).slice();
    lua_pop(L, 1);
    if (piece === undefined || piece.length === 0) break;
    pieces.push(piece);
    length += piece.length;
  }
  const source = new Uint8Array(length);
  let at = 0;
  for (const piece of pieces) {
    source.set(piece, at);
    at += piece.length;
  }
  return source;
}

/** Compiles a text. 't' refuses compiled code whatever mode the skin asks for. */
function loadText(L: lua_State, source: Uint8Array, name: Uint8Array): number {
  return luaL_loadbufferx(L, source, source.length, name, to_luastring('t'));
}

/** Returns the function a load left, with the argument at `environment` as its globals if there is one, or the error. */
function pushChunk(L: lua_State, status: number, environment: number): number {
  // The load pushed one value over the arguments.
  const argumentCount = lua_gettop(L) - 1;
  if (status !== LUA_OK) {
    lua_pushnil(L);
    lua_insert(L, -2);
    return 2;
  }
  if (argumentCount >= environment) {
    lua_pushvalue(L, environment);
    // `_ENV` is the only upvalue of a chunk.
    lua_setupvalue(L, -2, 1);
  }
  return 1;
}

function pushFailure(L: lua_State, message: string): number {
  lua_pushnil(L);
  lua_pushstring(L, to_luastring(message));
  return 2;
}

function raiseArgument(L: lua_State, name: string, expected: string): number {
  const got = lua_gettop(L) === 0 ? 'no value' : fengariWeb.to_jsstring(lua_typename(L, lua_type(L, 1)));
  return luaL_error(L, to_luastring(`bad argument #1 to '${name}' (${expected} expected, got ${got})`));
}
