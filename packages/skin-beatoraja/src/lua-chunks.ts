// The Lua files of a skin, compiled once. Every song runs a skin's Lua again for its decide and play screens, in a new
// state each time, and compiling its files took most of that and left megabytes of garbage for the start of the song.

import fengariWeb from 'fengari-web';
import type { lua_State } from 'fengari-web';

const { lauxlib, lua, to_luastring } = fengariWeb;
const { LUA_OK, lua_topointer } = lua;
const { luaL_loadbufferx } = lauxlib;

/** What Fengari compiles a function to. Running it changes `cache` alone, its last closure. */
interface LuaPrototype {
  /** The functions inside this one. */
  readonly p: readonly LuaPrototype[];
  readonly cache: unknown;
}

interface LuaClosure {
  p: LuaPrototype;
}

interface CompiledFile {
  /** The name it was compiled under: errors tell it. */
  readonly name: string;
  readonly prototype: LuaPrototype;
}

/**
 * How many bytes of source to keep compiled, which take some twenty times as many. The files of a large skin for all its
 * screens fit; those of a folder of skins, whose headers run one after another, do not stay.
 */
const KEPT_SOURCE_BYTES = 1_000_000;

/** The compiled files by their bytes, the one that ran last at the end. */
const compiledFiles = new Map<Uint8Array, CompiledFile>();
let keptSourceBytes = 0;

/**
 * Pushes the function of a Lua file as `luaL_loadbufferx` does in its text mode, and answers its status. The bytes of a
 * file that compiled must not change: they find the compiled file the next time.
 */
export function loadLuaFile(L: lua_State, source: Uint8Array, name: string): number {
  const compiled = compiledFiles.get(source);
  if (compiled?.name === name) {
    keepCompiled(source, compiled);
    // The function of an empty file has what that of any file has: the globals as its one upvalue.
    const status = loadText(L, EMPTY, name);
    if (status === LUA_OK) closureOnTop(L).p = copyPrototype(compiled.prototype);
    return status;
  }
  const status = loadText(L, source, name);
  if (status === LUA_OK) keepCompiled(source, { name, prototype: copyPrototype(closureOnTop(L).p) });
  return status;
}

/** Puts a compiled file at the end, and lets go of those that ran longest ago once there are too many. */
function keepCompiled(source: Uint8Array, compiled: CompiledFile): void {
  if (compiledFiles.delete(source)) keptSourceBytes -= source.length;
  compiledFiles.set(source, compiled);
  keptSourceBytes += source.length;
  for (const oldest of compiledFiles.keys()) {
    if (keptSourceBytes <= KEPT_SOURCE_BYTES) return;
    compiledFiles.delete(oldest);
    keptSourceBytes -= oldest.length;
  }
}

const EMPTY = new Uint8Array();
const TEXT_MODE = to_luastring('t');

function loadText(L: lua_State, source: Uint8Array, name: string): number {
  return luaL_loadbufferx(L, source, source.length, to_luastring(`@${name}`), TEXT_MODE);
}

function closureOnTop(L: lua_State): LuaClosure {
  return lua_topointer(L, -1) as unknown as LuaClosure;
}

/** A prototype with the same code, for another state: a closure kept in `cache` would hold on to all of its own. */
function copyPrototype(prototype: LuaPrototype): LuaPrototype {
  const copy = Object.assign(Object.create(Object.getPrototypeOf(prototype) as object) as object, prototype);
  return Object.assign(copy, { p: prototype.p.map(copyPrototype), cache: null });
}
