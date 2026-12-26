// `package` and `require` as a beatoraja Lua skin sees them, over the skin's own files.
//
// LuaJ's package library stays closed: this is a plain table with the fields skins read, and a `require` that follows
// LuaJ's steps over it. Nothing outside the skin's bundle can be loaded.

import fengariWeb from 'fengari-web';
import type { lua_State, LuaCFunction } from 'fengari-web';
import { logLuaRequire } from './lua-diagnostics.ts';
import type { BeatorajaLuaModuleSource } from './lua.ts';

const { lauxlib, lua, to_luastring } = fengariWeb;
const {
  LUA_OK,
  LUA_REGISTRYINDEX,
  LUA_TFUNCTION,
  LUA_TNIL,
  LUA_TSTRING,
  LUA_TTABLE,
  lua_call,
  lua_createtable,
  lua_getfield,
  lua_getglobal,
  lua_pop,
  lua_pushboolean,
  lua_pushjsfunction,
  lua_pushnil,
  lua_pushstring,
  lua_pushvalue,
  lua_rawequal,
  lua_remove,
  lua_setfield,
  lua_setglobal,
  lua_toboolean,
  lua_tojsstring,
  lua_type,
} = lua;
const { luaL_error, luaL_loadbufferx } = lauxlib;

const REGISTRY_PACKAGE = '__be_music_beatoraja_package';
const REGISTRY_LOADED = '__be_music_beatoraja_package_loaded';
const REGISTRY_LOADING = '__be_music_beatoraja_package_loading';

/** The folder beatoraja keeps its skins in, below its working directory. */
const SKIN_FOLDER = 'skin/';

/** The globals `package.loaded` lists from the start, as LuaJ's libraries register themselves. */
const LIBRARY_GLOBALS = ['_G', 'string', 'table', 'math', 'bit32', 'coroutine', 'debug', 'os', 'io', 'luajava'];

export interface LuaPackageOptions {
  /** The folder of the skin's entry in the bundle, empty at its root. */
  baseDir: string;
  /** Sources found by name when no `package.path` template leads to a file. */
  modules: ReadonlyArray<BeatorajaLuaModuleSource>;
  /** Reads a file of the bundle by its path; see {@link readFromWorkingDirectory}. */
  read: (path: string) => Uint8Array | undefined;
  /** Pushes a module the host provides (`main_state` and its kind) and returns `true`, or pushes nothing. */
  pushBuiltin: (L: lua_State, name: string) => boolean;
}

/**
 * Reads a path as beatoraja's working directory has it. The bundle holds what lies in its `skin` folder, so
 * `skin/Theme/play.lua` there is `Theme/play.lua` here.
 */
export function readFromWorkingDirectory(
  read: (path: string) => Uint8Array | undefined,
  path: string,
): Uint8Array | undefined {
  return read(path) ?? (path.startsWith(SKIN_FOLDER) ? read(path.slice(SKIN_FOLDER.length)) : undefined);
}

/**
 * The `package.path` a skin starts with: LuaJ's default and the entry's folder (`SkinLuaAccessor.setDirectory`). The
 * folder is written from the working directory, as beatoraja before 0.9 wrote it, because skins cut their own folder's
 * name out of it.
 */
export function luaPackagePath(baseDir: string): string {
  const folder = baseDir === '' || baseDir.startsWith(SKIN_FOLDER) ? baseDir : `${SKIN_FOLDER}${baseDir}`;
  return `?.lua;${folder === '' ? 'skin' : folder}/?.lua`;
}

/** The files a path like `package.path` leads to for a module name, with the template each comes from. */
function* packageFiles(
  name: string,
  path: string,
  separator = '.',
  replacement = '/',
): Generator<{ template: string; file: string }> {
  const fileName = separator === '' ? name : name.replaceAll(separator, replacement);
  for (const template of path.split(';')) {
    // Only the first `?` stands for the name.
    if (template !== '') yield { template, file: template.replace('?', () => fileName) };
  }
}

type FindFile = (
  name: string,
  path: string,
  separator?: string,
  replacement?: string,
) => { file: string; source: Uint8Array } | undefined;

/** Installs the `package` table and `require`. Call it after the other libraries' globals are in place. */
export function setupLuaPackage(L: lua_State, options: LuaPackageOptions): void {
  const findFile: FindFile = (name, path, separator, replacement) => {
    for (const { template, file } of packageFiles(name, path, separator, replacement)) {
      // `?.lua` is a file of the working directory itself, which the bundle holds only from its `skin` folder down.
      if (template.startsWith('?') && !file.startsWith(SKIN_FOLDER)) continue;
      const source = readFromWorkingDirectory(options.read, file);
      if (source !== undefined) return { file, source };
    }
    return undefined;
  };

  lua_createtable(L, 0, 0);
  lua_setfield(L, LUA_REGISTRYINDEX, to_luastring(REGISTRY_LOADING));

  lua_createtable(L, 0, 7);
  pushStringField(L, 'path', luaPackagePath(options.baseDir));
  pushStringField(L, 'cpath', '');
  pushStringField(L, 'config', '/\n;\n?\n!\n-\n');
  lua_createtable(L, 0, 0);
  lua_setfield(L, -2, to_luastring('preload'));
  lua_pushjsfunction(L, (state) => {
    const name = stringArgument(state, 1) ?? '';
    const path = stringArgument(state, 2) ?? '';
    const separator = stringArgument(state, 3);
    const replacement = stringArgument(state, 4);
    const found = findFile(name, path, separator, replacement);
    if (found !== undefined) {
      lua_pushstring(state, to_luastring(found.file));
      return 1;
    }
    const tried = [...packageFiles(name, path, separator, replacement)].map(({ file }) => `\n\t${file}`);
    lua_pushnil(state);
    lua_pushstring(state, to_luastring(tried.join('')));
    return 2;
  });
  lua_setfield(L, -2, to_luastring('searchpath'));

  lua_createtable(L, 0, LIBRARY_GLOBALS.length + 4);
  for (const name of LIBRARY_GLOBALS) {
    lua_getglobal(L, to_luastring(name));
    lua_setfield(L, -2, to_luastring(name));
  }
  lua_pushvalue(L, -2);
  lua_setfield(L, -2, to_luastring('package'));
  lua_pushvalue(L, -1);
  lua_setfield(L, LUA_REGISTRYINDEX, to_luastring(REGISTRY_LOADED));
  lua_setfield(L, -2, to_luastring('loaded'));

  lua_pushvalue(L, -1);
  lua_setfield(L, LUA_REGISTRYINDEX, to_luastring(REGISTRY_PACKAGE));
  lua_setglobal(L, to_luastring('package'));

  const modules = new Map(options.modules.map((module) => [module.name, module.source]));
  lua_pushjsfunction(L, createRequire(options, findFile, modules));
  lua_setglobal(L, to_luastring('require'));
}

/** `require`, in LuaJ's order: `package.loaded`, the host's own modules, `package.preload`, then the files. */
function createRequire(
  options: LuaPackageOptions,
  findFile: FindFile,
  modules: ReadonlyMap<string, Uint8Array>,
): LuaCFunction {
  return (state) => {
    const name = stringArgument(state, 1);
    if (name === undefined) {
      luaL_error(state, to_luastring("bad argument #1 to 'require' (string expected)"));
      return 0;
    }
    const key = to_luastring(name);

    lua_getfield(state, LUA_REGISTRYINDEX, to_luastring(REGISTRY_LOADED));
    lua_getfield(state, -1, key);
    if (lua_toboolean(state, -1)) {
      lua_getfield(state, LUA_REGISTRYINDEX, to_luastring(REGISTRY_LOADING));
      const loading = lua_rawequal(state, -1, -2);
      lua_pop(state, 1);
      if (loading) {
        luaL_error(state, to_luastring(`loop or previous error loading module '${name}'`));
        return 0;
      }
      return 1;
    }
    lua_pop(state, 1);

    // beatoraja puts these in `package.loaded` before the skin runs; they are made on first use here.
    if (options.pushBuiltin(state, name)) {
      lua_pushvalue(state, -1);
      lua_setfield(state, -3, key);
      logLuaRequire(name, 'builtin');
      return 1;
    }

    // Leaves the loader and the file name it is called with on the stack.
    lua_getfield(state, LUA_REGISTRYINDEX, to_luastring(REGISTRY_PACKAGE));
    if (!pushPreloaded(state, key)) {
      lua_getfield(state, -1, to_luastring('path'));
      const path = stringArgument(state, -1) ?? '';
      lua_pop(state, 1);
      const found = findFile(name, path) ?? findModule(modules, name);
      if (found === undefined) {
        // LuaJ raises here, so pcall(require, optionalModule) can select the skin's fallback.
        logLuaRequire(name, 'missing');
        luaL_error(state, to_luastring(`module '${name}' not found`));
        return 0;
      }
      logLuaRequire(name, 'module');
      const chunkName = to_luastring(`@${found.file}`);
      if (luaL_loadbufferx(state, found.source, found.source.length, chunkName, to_luastring('t')) !== LUA_OK) {
        luaL_error(state, to_luastring(`failed to load '${name}': ${lua_tojsstring(state, -1)}`));
        return 0;
      }
      lua_pushstring(state, to_luastring(found.file));
    }
    lua_remove(state, -3); // the package table

    // Recursive requires and retries after an error in the module meet this marker.
    lua_getfield(state, LUA_REGISTRYINDEX, to_luastring(REGISTRY_LOADING));
    lua_setfield(state, -4, key);

    lua_pushstring(state, key);
    lua_pushvalue(state, -2);
    lua_remove(state, -3);
    lua_call(state, 2, 1);

    if (lua_type(state, -1) === LUA_TNIL) {
      // A module without a return value may have put itself in `package.loaded`; otherwise it exports true.
      lua_pop(state, 1);
      lua_getfield(state, -1, key);
      lua_getfield(state, LUA_REGISTRYINDEX, to_luastring(REGISTRY_LOADING));
      const unset = lua_rawequal(state, -1, -2);
      lua_pop(state, 1);
      if (!unset) return 1;
      lua_pop(state, 1);
      lua_pushboolean(state, true);
    }
    lua_pushvalue(state, -1);
    lua_setfield(state, -3, key);
    return 1;
  };
}

/** Pushes `package.preload[name]` and a nil file name, when there is one. The package table is on the top. */
function pushPreloaded(L: lua_State, key: Uint8Array): boolean {
  lua_getfield(L, -1, to_luastring('preload'));
  if (lua_type(L, -1) !== LUA_TTABLE) {
    lua_pop(L, 1);
    return false;
  }
  lua_getfield(L, -1, key);
  lua_remove(L, -2);
  if (lua_type(L, -1) !== LUA_TFUNCTION) {
    lua_pop(L, 1);
    return false;
  }
  lua_pushnil(L);
  return true;
}

function findModule(
  modules: ReadonlyMap<string, Uint8Array>,
  name: string,
): { file: string; source: Uint8Array } | undefined {
  // The collector keys modules by their lowercased path, so a skin written on Windows finds its files in any case.
  const key = name.replaceAll('.', '/').toLowerCase();
  const source = modules.get(key);
  return source === undefined ? undefined : { file: `${key}.lua`, source };
}

function stringArgument(L: lua_State, index: number): string | undefined {
  return lua_type(L, index) === LUA_TSTRING ? lua_tojsstring(L, index) : undefined;
}

function pushStringField(L: lua_State, key: string, value: string): void {
  lua_pushstring(L, to_luastring(value));
  lua_setfield(L, -2, to_luastring(key));
}
