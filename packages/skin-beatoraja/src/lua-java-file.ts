// `java.io.File` as a beatoraja Lua skin reaches it through `luajava`, over the skin's own files.
//
// Skins list a folder of their own to pick a random part from it (ModernChic) and make folders for their logs. The real
// file system stays closed: a `File` here knows the skin's files and what the skin wrote (`lua-io.ts`), nothing else.

import { normalizePath } from '@be-music/shared-utils/core';
import fengariWeb from 'fengari-web';
import type { lua_State, LuaCFunction } from 'fengari-web';
import { listDirectory, type LuaBundleFiles, type LuaVirtualFiles } from './lua-io.ts';

const { lua, to_luastring } = fengariWeb;
const {
  lua_createtable,
  lua_pushboolean,
  lua_pushjsfunction,
  lua_pushnil,
  lua_pushstring,
  lua_rawseti,
  lua_setfield,
  lua_setmetatable,
} = lua;

/** The class name `luajava.bindClass` and `luajava.newInstance` know this one by. */
export const JAVA_FILE_CLASS = 'java.io.File';

/** Pushes `new File(path)`. */
export function pushJavaFile(
  L: lua_State,
  path: string,
  files: LuaVirtualFiles,
  bundle: LuaBundleFiles | undefined,
): void {
  const self = normalizePath(path);
  const allPaths = (): string[] => [...files.keys(), ...(bundle?.paths() ?? [])];
  const isFile = (): boolean => files.has(self) || allPaths().some((file) => file.toLowerCase() === self.toLowerCase());
  const isDirectory = (): boolean => listDirectory(allPaths(), self).length > 0;
  const method = (name: string, run: LuaCFunction): void => {
    lua_pushjsfunction(L, run);
    lua_setfield(L, -2, to_luastring(name));
  };
  const text =
    (value: string): LuaCFunction =>
    (state) => {
      lua_pushstring(state, to_luastring(value));
      return 1;
    };
  const test =
    (condition: () => boolean): LuaCFunction =>
    (state) => {
      lua_pushboolean(state, condition() ? 1 : 0);
      return 1;
    };

  lua_createtable(L, 0, 10);
  method('getName', text(self.slice(self.lastIndexOf('/') + 1)));
  method('getPath', text(self));
  method(
    'exists',
    test(() => isFile() || isDirectory()),
  );
  method('isFile', test(isFile));
  method('isDirectory', test(isDirectory));
  // A folder needs no making here: writing a file in it is enough. `false` is Java's answer for one that is there.
  method(
    'mkdir',
    test(() => !isDirectory()),
  );
  method(
    'mkdirs',
    test(() => !isDirectory()),
  );
  method('listFiles', (state) => {
    const entries = listDirectory(allPaths(), self);
    if (entries.length === 0) {
      // `null` for a path that is no directory.
      lua_pushnil(state);
      return 1;
    }
    lua_createtable(state, entries.length, 0);
    for (const [index, entry] of entries.entries()) {
      pushJavaFile(state, entry, files, bundle);
      lua_rawseti(state, -2, index + 1);
    }
    return 1;
  });
  lua_createtable(L, 0, 1);
  method('__tostring', text(self));
  lua_setmetatable(L, -2);
}
