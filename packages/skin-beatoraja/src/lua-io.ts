// The `io` library and the file half of `os` that a beatoraja Lua skin sees.
//
// beatoraja gives a skin real files: `io.open` reads and writes through `RandomAccessFile`, and opening a missing file
// for reading fails (`SkinLuaAccessor`). Be-Music runs skins in a browser sandbox with no file system, so it cannot
// keep what a skin writes. It must not pretend to either: a handle that accepts every write and reads back nothing
// sends a skin down its success path while its state disappears (#1196).
//
// This module gives the sandbox a file store that lives in memory for one Lua runtime, which is one evaluation of
// one skin scene:
//
// - A file exists once the skin has written it, and reads back what was written. Until then the theme's own file of that
//   path answers: what was written comes first and the real file second, as in beatoraja's skin preview
//   (`SkinLuaAccessor.openPreviewFile`).
// - Opening a file that is in neither for reading fails as Lua specifies: `nil`, a message and an error number, so a
//   skin's own existence check (`io.open(path, "r") == nil`) and its `pcall` paths see the truth.
// - Nothing outlives the runtime. No read reaches a file outside the theme, and no write ever leaves memory.
//
// Community skins write to files without checking `io.open`'s result (ModernChic's result screen appends its play
// history that way), so failing every write would raise Lua errors in skins that work in beatoraja. Keeping writes for
// the runtime's lifetime keeps those skins running, and what they read back is what they wrote.

import { normalizePath } from '@be-music/shared-utils/core';
import fengariWeb from 'fengari-web';
import type { lua_State, LuaCFunction } from 'fengari-web';

const { lauxlib, lua, to_luastring } = fengariWeb;
const {
  LUA_TNUMBER,
  LUA_TSTRING,
  lua_createtable,
  lua_gettop,
  lua_pushboolean,
  lua_pushinteger,
  lua_pushjsfunction,
  lua_pushnil,
  lua_pushnumber,
  lua_pushstring,
  lua_pushvalue,
  lua_rawseti,
  lua_setfield,
  lua_tojsstring,
  lua_tonumber,
  lua_tostring,
  lua_type,
} = lua;
const { luaL_error } = lauxlib;

/** `ENOENT`, the error number Lua reports with a missing file. */
const LUA_ERRNO_NO_ENTRY = 2;
/** `EBADF`, the error number Lua reports for a handle used against its mode. */
const LUA_ERRNO_BAD_FILE = 9;

/**
 * The files the skins of a theme have written, by the path they used. Contents are bytes, one character of 0 to 255
 * each ({@link bytesToContent}); nothing is persisted. A store outlives a Lua runtime when the host hands it to the next
 * one, as the files on beatoraja's disk do.
 */
export type LuaVirtualFiles = Map<string, string>;

/**
 * Bytes as the store keeps them, one character each. A Lua string is bytes, and one cut by `string.sub` can end inside a
 * letter: as text its last bytes would be lost, and a skin that compares what it reads with what it wrote would find
 * another string.
 */
function bytesToContent(bytes: Uint8Array): string {
  let content = '';
  for (const byte of bytes) content += String.fromCharCode(byte);
  return content;
}

/** The bytes of a store's content ({@link bytesToContent}). */
function contentToBytes(content: string): Uint8Array {
  return Uint8Array.from(content, (character) => character.charCodeAt(0));
}

/** An empty store. */
export function createLuaVirtualFiles(): LuaVirtualFiles {
  return new Map();
}

/** How `io.open`'s mode string opens a file, or `undefined` for a mode Lua rejects. */
export interface LuaFileMode {
  readable: boolean;
  writable: boolean;
  /** Every write goes to the end (`a`). */
  append: boolean;
  /** The file is emptied on open (`w`). */
  truncate: boolean;
  /** The file must already exist (`r`). */
  mustExist: boolean;
}

/** Parses an `io.open` mode (`r`, `w`, `a`, each optionally with `+` and `b`), as Lua's `l_checkmode` accepts them. */
export function parseLuaFileMode(mode: string): LuaFileMode | undefined {
  const match = /^([rwa])(\+?)b?$/.exec(mode);
  if (match === null) return undefined;
  const [, kind, plus] = match;
  const update = plus === '+';
  return {
    readable: kind === 'r' || update,
    writable: kind !== 'r' || update,
    append: kind === 'a',
    truncate: kind === 'w',
    mustExist: kind === 'r',
  };
}

/**
 * One `read` format's result from `text`, a file's content with a character per byte, at `position`: the value
 * (`undefined` at end of file) and the next position.
 */
export function readLuaFileFormat(
  text: string,
  position: number,
  format: string | number,
): { value: string | number | undefined; position: number } {
  if (typeof format === 'number') {
    const count = Math.max(0, Math.trunc(format));
    // A count, even 0, reads nil at end of file.
    if (position >= text.length) return { value: undefined, position };
    return { value: text.slice(position, position + count), position: Math.min(text.length, position + count) };
  }
  const name = format.startsWith('*') ? format.slice(1) : format;
  switch (name.charAt(0)) {
    case 'a':
      // The whole rest of the file; an empty string, never nil, at end of file.
      return { value: text.slice(position), position: text.length };
    case 'n': {
      const match = /^\s*[-+]?(?:0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)/.exec(
        text.slice(position),
      );
      if (match === null) return { value: undefined, position };
      return { value: Number(match[0]), position: position + match[0].length };
    }
    case 'L':
    case 'l': {
      if (position >= text.length) return { value: undefined, position };
      const end = text.indexOf('\n', position);
      const stop = end < 0 ? text.length : end + 1;
      if (name.charAt(0) === 'L') return { value: text.slice(position, stop), position: stop };
      // LuaJ leaves every carriage return out of a line read without its end (`IoLib.freaduntil`).
      return { value: text.slice(position, end < 0 ? stop : end).replaceAll('\r', ''), position: stop };
    }
    default:
      return { value: undefined, position };
  }
}

function pushFailure(L: lua_State, message: string, errno: number): number {
  lua_pushnil(L);
  lua_pushstring(L, to_luastring(message));
  lua_pushinteger(L, errno);
  return 3;
}

function pushField(L: lua_State, key: string, fn: LuaCFunction): void {
  lua_pushjsfunction(L, fn);
  lua_setfield(L, -2, to_luastring(key));
}

function pushReadValue(L: lua_State, value: string | number | undefined): void {
  if (value === undefined) lua_pushnil(L);
  else if (typeof value === 'number') lua_pushnumber(L, value);
  else lua_pushstring(L, contentToBytes(value));
}

/** The argument at `index` as a `read` format: a count, a format name, or `l` when it is neither. */
function readFormatAt(L: lua_State, index: number): string | number {
  if (lua_type(L, index) === LUA_TNUMBER) return lua_tonumber(L, index);
  return lua_type(L, index) === LUA_TSTRING ? lua_tojsstring(L, index) : 'l';
}

/**
 * Pushes an open handle on `path`: a table of methods over the store, called as `f:read()`, `f:write()`, ... `original`
 * is the theme's own file, read while the skin has written none of that path.
 */
function pushFileHandle(L: lua_State, files: LuaVirtualFiles, path: string, mode: LuaFileMode, original = ''): void {
  const text = (): string => files.get(path) ?? original;
  let position = mode.append ? text().length : 0;
  let closed = false;
  const closedFailure = (state: lua_State): number =>
    pushFailure(state, 'attempt to use a closed file', LUA_ERRNO_BAD_FILE);

  lua_createtable(L, 0, 7);
  pushField(L, 'read', (state) => {
    if (closed) return closedFailure(state);
    if (!mode.readable) return pushFailure(state, `${path}: file is not open for reading`, LUA_ERRNO_BAD_FILE);
    const count = Math.max(1, lua_gettop(state) - 1);
    for (let index = 0; index < count; index += 1) {
      const result = readLuaFileFormat(
        text(),
        position,
        lua_gettop(state) >= index + 2 ? readFormatAt(state, index + 2) : 'l',
      );
      position = result.position;
      pushReadValue(state, result.value);
      // Lua stops at the first format that fails, returning nil for it.
      if (result.value === undefined) return index + 1;
    }
    return count;
  });
  pushField(L, 'lines', (state) => {
    const format = lua_gettop(state) >= 2 ? readFormatAt(state, 2) : 'l';
    lua_pushjsfunction(state, (inner) => {
      if (closed || !mode.readable) {
        lua_pushnil(inner);
        return 1;
      }
      const result = readLuaFileFormat(text(), position, format);
      position = result.position;
      pushReadValue(inner, result.value);
      return 1;
    });
    return 1;
  });
  pushField(L, 'write', (state) => {
    if (closed) return closedFailure(state);
    if (!mode.writable) return pushFailure(state, `${path}: file is not open for writing`, LUA_ERRNO_BAD_FILE);
    let written = '';
    for (let index = 2; index <= lua_gettop(state); index += 1) {
      const type = lua_type(state, index);
      if (type !== LUA_TSTRING && type !== LUA_TNUMBER)
        return luaL_error(state, to_luastring(`bad argument #${index - 1} to 'write' (string expected)`));
      written += bytesToContent(lua_tostring(state, index));
    }
    const current = text();
    const at = mode.append ? current.length : Math.min(position, current.length);
    files.set(path, current.slice(0, at) + written + current.slice(at + written.length));
    position = at + written.length;
    // The handle itself, so `f:write(a):write(b)` chains.
    lua_pushvalue(state, 1);
    return 1;
  });
  pushField(L, 'seek', (state) => {
    if (closed) return closedFailure(state);
    const whence = lua_type(state, 2) === LUA_TSTRING ? lua_tojsstring(state, 2) : 'cur';
    const offset = lua_type(state, 3) === LUA_TNUMBER ? Math.trunc(lua_tonumber(state, 3)) : 0;
    const base = whence === 'set' ? 0 : whence === 'end' ? text().length : position;
    if (base + offset < 0) return pushFailure(state, 'Invalid argument', 22);
    position = base + offset;
    lua_pushinteger(state, position);
    return 1;
  });
  const succeed: LuaCFunction = (state) => {
    if (closed) return closedFailure(state);
    lua_pushboolean(state, 1);
    return 1;
  };
  pushField(L, 'flush', succeed);
  pushField(L, 'setvbuf', succeed);
  pushField(L, 'close', (state) => {
    if (closed) return closedFailure(state);
    closed = true;
    lua_pushboolean(state, 1);
    return 1;
  });
}

function pathAt(L: lua_State, index: number): string | undefined {
  return lua_type(L, index) === LUA_TSTRING ? lua_tojsstring(L, index) : undefined;
}

/**
 * Pushes the `io` table over `files`: `open`, `lines`, `type`, and the standard streams as empty ones. `read` gives the
 * theme's own file of a path the skin has not written, or `undefined`.
 */
export function pushLuaVirtualIO(
  L: lua_State,
  files: LuaVirtualFiles,
  read: (path: string) => Uint8Array | undefined = () => undefined,
): void {
  const contentOf = (path: string): string | undefined => {
    const written = files.get(path);
    if (written !== undefined) return written;
    const bytes = read(path);
    return bytes === undefined ? undefined : bytesToContent(bytes);
  };
  lua_createtable(L, 0, 6);
  pushField(L, 'open', (state) => {
    const path = pathAt(state, 1);
    if (path === undefined) return luaL_error(state, to_luastring("bad argument #1 to 'open' (string expected)"));
    const modeText = lua_type(state, 2) === LUA_TSTRING ? lua_tojsstring(state, 2) : 'r';
    const mode = parseLuaFileMode(modeText);
    if (mode === undefined) return luaL_error(state, to_luastring("bad argument #2 to 'open' (invalid mode)"));
    const content = mode.truncate ? '' : contentOf(path);
    if (content === undefined && mode.mustExist)
      return pushFailure(state, `${path}: No such file or directory`, LUA_ERRNO_NO_ENTRY);
    // Only a handle that may write makes the file one of the skin's.
    if (mode.writable) files.set(path, content ?? '');
    pushFileHandle(state, files, path, mode, content);
    return 1;
  });
  pushField(L, 'lines', (state) => {
    const path = pathAt(state, 1);
    // Without a name it reads the standard input, which is empty here.
    if (path === undefined) {
      lua_pushjsfunction(state, (inner) => {
        lua_pushnil(inner);
        return 1;
      });
      return 1;
    }
    // Lua raises an error here instead of returning one.
    const original = contentOf(path);
    if (original === undefined) return luaL_error(state, to_luastring(`${path}: No such file or directory`));
    let position = 0;
    lua_pushjsfunction(state, (inner) => {
      const result = readLuaFileFormat(files.get(path) ?? original, position, 'l');
      position = result.position;
      pushReadValue(inner, result.value);
      return 1;
    });
    return 1;
  });
  // The standard streams: nothing to read, and a write goes nowhere. They are not files a skin can keep state in.
  const nothing: LuaCFunction = () => 0;
  pushField(L, 'read', nothing);
  pushField(L, 'write', nothing);
  pushField(L, 'close', nothing);
}

/** Adds `remove` and `rename` over `files` to the `os` table on top of the stack. */
export function pushLuaVirtualFileOps(L: lua_State, files: LuaVirtualFiles): void {
  pushField(L, 'remove', (state) => {
    const path = pathAt(state, 1);
    if (path === undefined || !files.delete(path))
      return pushFailure(state, `${path ?? ''}: No such file or directory`, LUA_ERRNO_NO_ENTRY);
    lua_pushboolean(state, 1);
    return 1;
  });
  pushField(L, 'rename', (state) => {
    const from = pathAt(state, 1);
    const to = pathAt(state, 2);
    const content = from === undefined ? undefined : files.get(from);
    if (from === undefined || to === undefined || content === undefined)
      return pushFailure(state, `${from ?? ''}: No such file or directory`, LUA_ERRNO_NO_ENTRY);
    files.delete(from);
    files.set(to, content);
    lua_pushboolean(state, 1);
    return 1;
  });
}

/** The skin's own files, read only: what `main_state.file_*` may look at besides what the skin wrote. */
export interface LuaBundleFiles {
  /** The directory a relative path starts from, without a trailing slash; empty for the bundle root. */
  readonly root: string;
  /** Every file's path. */
  paths(): Iterable<string>;
  /** A file's bytes, or `undefined` for a missing file or one that is not loaded. */
  read(path: string): Uint8Array | undefined;
}

/** `Files.readAllLines`: a final line break ends the last line instead of starting another. */
export function splitFileLines(text: string): string[] {
  const lines = text.split(/\r\n|\n|\r/u);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** The entries of `directory` among `paths`, files and directories, as beatoraja's directory listing gives them. */
export function listDirectory(paths: Iterable<string>, directory: string): string[] {
  const prefix = directory === '' ? '' : `${directory}/`;
  const entries = new Set<string>();
  for (const path of paths) {
    if (!path.toLowerCase().startsWith(prefix.toLowerCase())) continue;
    const rest = path.slice(prefix.length);
    const slash = rest.indexOf('/');
    entries.add(prefix + (slash === -1 ? rest : rest.slice(0, slash)));
  }
  return [...entries];
}

/**
 * Adds beatoraja's `main_state.file_*` functions (`SkinFileLuaApiExporter`) to the table on top of the stack. They read
 * the skin's files and `files`, the in-memory store; every write goes to the store and never leaves it.
 */
export function pushLuaFileFunctions(L: lua_State, files: LuaVirtualFiles, bundle: LuaBundleFiles | undefined): void {
  const resolve = (path: string): string => {
    const normalized = normalizePath(path);
    const root = bundle?.root ?? '';
    return root === '' || normalized === root || normalized.startsWith(`${root}/`)
      ? normalized
      : `${root}/${normalized}`;
  };
  const readContent = (path: string): string | undefined => {
    const written = files.get(path);
    if (written !== undefined) return written;
    const bytes = bundle?.read(path);
    // The skin's own files are text, read without a byte order mark.
    return bytes === undefined ? undefined : bytesToContent(to_luastring(new TextDecoder().decode(bytes)));
  };
  const allPaths = (): string[] => [...files.keys(), ...(bundle?.paths() ?? [])];
  const pathField = (key: string, run: (state: lua_State, path: string) => number): void =>
    pushField(L, key, (state) => run(state, resolve(pathAt(state, 1) ?? '')));
  const boolean = (state: lua_State, value: boolean): number => {
    lua_pushboolean(state, value ? 1 : 0);
    return 1;
  };
  const contentAt = (state: lua_State, index: number): string => {
    const type = lua_type(state, index);
    return type === LUA_TSTRING || type === LUA_TNUMBER ? bytesToContent(lua_tostring(state, index)) : 'nil';
  };

  pathField('file_exists', (state, path) => {
    const lower = path.toLowerCase();
    return boolean(
      state,
      allPaths().some((entry) => entry.toLowerCase() === lower || entry.toLowerCase().startsWith(`${lower}/`)),
    );
  });
  pathField('file_mkdir', (state) => boolean(state, true));
  // Only what the skin wrote can be deleted.
  pathField('file_delete', (state, path) => boolean(state, files.delete(path)));
  pathField('file_clear', (state, path) => {
    files.set(path, '');
    return boolean(state, true);
  });
  pathField('file_write', (state, path) => {
    files.set(path, contentAt(state, 2));
    return boolean(state, true);
  });
  pathField('file_append', (state, path) => {
    files.set(path, (readContent(path) ?? '') + contentAt(state, 2));
    return boolean(state, true);
  });
  pathField('file_read_lines', (state, path) => {
    const lines = splitFileLines(readContent(path) ?? '');
    lua_createtable(state, lines.length, 0);
    for (const [index, line] of lines.entries()) {
      lua_pushstring(state, contentToBytes(line));
      lua_rawseti(state, -2, index + 1);
    }
    return 1;
  });
  pathField('file_count_lines', (state, path) => {
    lua_pushinteger(state, splitFileLines(readContent(path) ?? '').length);
    return 1;
  });
  pathField('file_list', (state, path) => {
    let found = listDirectory(allPaths(), path);
    const pattern = pathAt(state, 2) ?? '';
    if (pattern !== '') {
      // beatoraja hands the pattern to a regular expression with Lua's `%` escapes turned into `\\`.
      try {
        const expression = new RegExp(pattern.replace(/%(.)/gu, '\\$1'), 'u');
        found = found.flatMap((entry) => expression.exec(entry)?.[0] ?? []);
      } catch {
        found = [];
      }
    }
    lua_pushstring(state, to_luastring(found.map((entry) => `${entry}\n`).join('')));
    lua_pushinteger(state, found.length);
    return 2;
  });
}
