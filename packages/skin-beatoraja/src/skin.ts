// Top-level loader for beatoraja skins.
//
// Whether the skin entry is a `.json` (static) or a `.luaskin` (script), the loader produces the same
// {@link BeatorajaSkinHeader} for the selector UI and {@link BeatorajaSkin} after the user has confirmed their
// custom-option / custom-file picks.

import { dirname, normalizePath } from '@be-music/shared-utils/core';
import { resolveBeatorajaSkinConditions } from './conditions.ts';
import { asLoadedBytes, findCaseInsensitivePath, type BeatorajaSkinFileEntry } from './file-lookup.ts';
import { resolveBeatorajaSkinIncludes } from './includes.ts';
import { copyJSON, headerFromBeatorajaSkinJSON, parseBeatorajaIncludedJSON, parseBeatorajaSkinJSON } from './json.ts';
import {
  evaluateBeatorajaLuaSkin,
  readBeatorajaJSONSkinScripts,
  type BeatorajaLuaModuleSource,
  type BeatorajaLuaRuntimeContext,
  type BeatorajaLuaScriptCompiler,
  type EvaluateBeatorajaLuaSkinOptions,
  type LuaValue,
} from './lua.ts';
import { readBeatorajaLuaLists } from './lua-lists.ts';
import { compileBeatorajaSkinScripts } from './lua-scripts.ts';
import { resolveBeatorajaWildcardPath, resolveSourcePath } from './resolver.ts';
import {
  clampBeatorajaSkinCustomNumber,
  normalizeBeatorajaSkinCustomNumbers,
  normalizeBeatorajaSkinCustomOffsets,
} from './types.ts';
import type { BeatorajaSkin, BeatorajaSkinConfig, BeatorajaSkinFilepath, BeatorajaSkinHeader } from './types.ts';

export type BeatorajaSkinFormat = 'json' | 'lua';

export function detectBeatorajaSkinFormat(entryPath: string): BeatorajaSkinFormat | undefined {
  const lower = entryPath.toLowerCase();
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.luaskin')) return 'lua';
  return undefined;
}

export interface LoadBeatorajaSkinOptions {
  /**
   * Path to the entry skin file (relative to the dropped theme root). Used to resolve `path` fields and to discover
   * sibling `.lua` modules for `require()`.
   */
  entryPath: string;
  /** All theme files the host has provided. May contain deferred byte handles for large assets. */
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>;
  /**
   * User's custom-option / custom-file picks. Pass `undefined` for the header-discovery pass so the Lua script
   * returns just the schema. Ignored for JSON skins (which are static).
   */
  skinConfig?: BeatorajaSkinConfig;
  /**
   * Optional runtime context for `main_state` accessors invoked at skin-load time. See
   * {@link EvaluateBeatorajaLuaSkinOptions.runtimeContext} for the full rationale — short
   * version: ModernChic-style themes call `main_state.option(MAIN.OP.DIFFICULTY1..)` from
   * inside `main()` to pre-compute per-difficulty RGB triples; without a context the accessor
   * returns `false` and the Lua eval crashes when the resulting `nil` is indexed. Hosts that
   * know the chart's classification (difficulty / judge rank / etc.) should pass a context
   * whose `option` reflects the chart's ops.
   */
  runtimeContext?: BeatorajaLuaRuntimeContext;
  /**
   * What the theme's skins have written, kept by the host from one load to the next; see
   * {@link EvaluateBeatorajaLuaSkinOptions.writtenFiles}.
   */
  writtenFiles?: Map<string, string>;
}

export type LoadBeatorajaSkinResult =
  | {
      ok: true;
      /** Always populated. Header fields are also present on `skin` when {@link skin} is set. */
      header: BeatorajaSkinHeader;
      /**
       * Full skin definition. Populated when {@link LoadBeatorajaSkinOptions.skinConfig} was supplied OR when the
       * entry is a JSON skin (which has no header-only mode). `undefined` when the caller asked for header-only.
       */
      skin?: BeatorajaSkin;
      format: BeatorajaSkinFormat;
      /**
       * A JSON skin loaded without options needs them: it includes a file the player picks (`filepath[]`), of which
       * `skin` holds the first match, or it has Lua scripts, which stand in `skin` as written. Load it again with them.
       */
      needsOptions?: true;
    }
  | {
      ok: false;
      error: { message: string };
    };

/**
 * Read the entry file and return either the full skin tree or just the header schema, depending on
 * {@link LoadBeatorajaSkinOptions.skinConfig}. The Lua path runs `evaluateBeatorajaLuaSkin` with `skin_config = nil`
 * for header discovery and a populated config for the second phase. JSON skins always return the full skin, its
 * conditional parts resolved for the options of the config ({@link resolveBeatorajaSkinConditions}) and its scripts made
 * functions ({@link compileBeatorajaSkinScripts}) or, without one, as written.
 */
export function loadBeatorajaSkin(options: LoadBeatorajaSkinOptions): LoadBeatorajaSkinResult {
  const format = detectBeatorajaSkinFormat(options.entryPath);
  if (format === undefined) {
    return { ok: false, error: { message: `unsupported skin entry: ${options.entryPath}` } };
  }
  const entryKey = findCaseInsensitivePath(options.files, normalizePath(options.entryPath));
  if (entryKey === undefined) {
    return { ok: false, error: { message: `entry file not found: ${options.entryPath}` } };
  }
  const entryBytes = asLoadedBytes(options.files.get(entryKey));
  if (entryBytes === undefined) {
    return { ok: false, error: { message: `entry file is deferred / unreadable: ${options.entryPath}` } };
  }

  if (format === 'json') {
    try {
      const { skinConfig } = options;
      const parsed = parseBeatorajaSkinJSON(entryBytes);
      const plain = includeFiles(parsed, entryKey, options.files);
      // Callers can mutate the skin and its header independently.
      const header = copyJSON(headerFromBeatorajaSkinJSON(plain.skin));
      if (skinConfig === undefined) {
        const { skin, hasScripts } = readPropertyNames(plain.skin);
        return { ok: true, header, skin, format, ...(plain.usesPicks || hasScripts ? { needsOptions: true } : {}) };
      }
      const picked = plain.usesPicks
        ? includeFiles(parsed, entryKey, options.files, skinConfig.file, header.filepath).skin
        : plain.skin;
      const skin = resolveBeatorajaSkinConditions(picked, skinConfig.option);
      return {
        ok: true,
        header,
        skin: readBeatorajaJSONSkinScripts(
          luaEnvironment(options, entryKey, () => header),
          (compile) => compileBeatorajaSkinScripts(skin, 'json', compile),
        ),
        format,
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return { ok: false, error: { message: `failed to parse JSON skin '${options.entryPath}': ${message}` } };
    }
  }

  // The skin's own `filepath[]`, for the paths `get_path` is asked for while the skin runs, and its `number[]`, for a
  // number the options have no value of. Only a skin that asks for one of them needs the header pass that yields it.
  let schema: ScriptSchema | undefined;
  const headerSchema = (): ScriptSchema => {
    if (schema === undefined) {
      const headerPass = loadBeatorajaSkin({ entryPath: options.entryPath, files: options.files });
      schema = headerPass.ok ? headerPass.header : {};
    }
    return schema;
  };
  const evalResult = evaluateBeatorajaLuaSkin({
    ...luaEnvironment(options, entryKey, headerSchema),
    entry: entryBytes,
    entryName: entryKey,
    readScripts: options.skinConfig === undefined ? readBeatorajaLuaLists : compileLuaScripts,
  });
  if (!evalResult.ok) {
    return { ok: false, error: { message: evalResult.error.message } };
  }
  const value = evalResult.value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: { message: `Lua skin '${options.entryPath}' returned a non-object value` } };
  }
  const skin = value as BeatorajaSkin;
  const header = headerFromSkin(skin);
  return {
    ok: true,
    header,
    skin: options.skinConfig === undefined ? undefined : skin,
    format,
  };
}

/**
 * The header of a Lua skin: what it returns when it runs without options. Throws for one that gives none. `modules` are
 * those of its directory ({@link collectBeatorajaLuaModules}).
 */
export function readBeatorajaLuaSkinHeader(
  entry: Uint8Array,
  options: Pick<LoadBeatorajaSkinOptions, 'entryPath' | 'files'>,
  modules: readonly BeatorajaLuaModuleSource[],
): BeatorajaSkinHeader {
  const result = evaluateBeatorajaLuaSkin({
    // The skin has no schema yet: this is the run that yields it.
    ...luaEnvironment(options, options.entryPath, () => ({}), modules),
    entry,
    entryName: options.entryPath,
    readScripts: readBeatorajaLuaLists,
  });
  if (!result.ok) throw new Error(result.error.message);
  if (result.value === null || typeof result.value !== 'object' || Array.isArray(result.value)) {
    throw new Error('Lua skin returned a non-object header');
  }
  return extractBeatorajaSkinHeader(result.value as Readonly<Record<string, unknown>>);
}

type ScriptSchema = Pick<BeatorajaSkinHeader, 'filepath' | 'number'>;

/** What the Lua of a skin finds around it: its own files, its options and the state of the game. */
function luaEnvironment(
  options: LoadBeatorajaSkinOptions,
  entryKey: string,
  schema: () => ScriptSchema,
  modules?: readonly BeatorajaLuaModuleSource[],
): Omit<EvaluateBeatorajaLuaSkinOptions, 'entry'> {
  const { files, skinConfig, runtimeContext, writtenFiles } = options;
  const baseDir = dirname(normalizePath(entryKey));
  return {
    modules: modules ?? collectBeatorajaLuaModules(files, baseDir),
    // Lua's `skin_config.offset` is the player's record by name. The chart's timing `offset` is the host's alone.
    skinConfig:
      skinConfig === undefined
        ? undefined
        : { ...skinConfig, offset: skinConfig.customOffset, number: skinConfig.customNumber },
    skinBaseDir: baseDir,
    runtimeContext,
    ...(writtenFiles !== undefined ? { writtenFiles } : {}),
    resolveWildcard: (path) =>
      resolveBeatorajaWildcardPath(files, entryKey, path, skinConfig?.file, schema().filepath ?? []),
    defaultNumber: (name) => {
      const number = schema().number?.find((candidate) => candidate.name === name);
      return number === undefined ? undefined : clampBeatorajaSkinCustomNumber(number, undefined);
    },
    // `dofile(skin_config.get_path("Play/lua/sp/info.lua"))` (the ModernChic pattern) asks for a path the skin built
    // with `get_path`: `${baseDir}/${rel}`.
    dofileResolver: (path) => {
      const key = findCaseInsensitivePath(files, normalizePath(path));
      return key === undefined ? undefined : asLoadedBytes(files.get(key));
    },
    bundlePaths: () => files.keys(),
  };
}

function compileLuaScripts(value: LuaValue, compile: BeatorajaLuaScriptCompiler): LuaValue {
  if (value === null || typeof value !== 'object') return value;
  return compileBeatorajaSkinScripts(readBeatorajaLuaLists(value), 'lua', compile);
}

/** A JSON skin with the ids of the names in it, or as it is when some of them are scripts. */
function readPropertyNames(skin: BeatorajaSkin): { readonly skin: BeatorajaSkin; readonly hasScripts: boolean } {
  let hasScripts = false;
  const named = compileBeatorajaSkinScripts(skin, 'json', () => {
    hasScripts = true;
    return undefined;
  });
  return { skin: hasScripts ? skin : named, hasScripts };
}

/**
 * A JSON skin with the files it includes. `usesPicks` tells that a path has a `*`, whose file is the player's pick for
 * it as in `source[]`.
 */
function includeFiles(
  skin: BeatorajaSkin,
  entryKey: string,
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  picks?: BeatorajaSkinConfig['file'],
  filepathSchema?: ReadonlyArray<BeatorajaSkinFilepath>,
): { readonly skin: BeatorajaSkin; readonly usesPicks: boolean } {
  let usesPicks = false;
  const included = resolveBeatorajaSkinIncludes(skin, entryKey, (path, from) => {
    usesPicks ||= path.includes('*');
    const key = resolveSourcePath(files, from, path, picks, filepathSchema);
    const bytes = key === undefined ? undefined : asLoadedBytes(files.get(key));
    return key === undefined || bytes === undefined
      ? undefined
      : { path: key, value: parseBeatorajaIncludedJSON(bytes) };
  });
  return { skin: included, usesPicks };
}

/**
 * Pull every `.lua` file reachable from `baseDir` (recursively, plus one directory up to support themes that
 * keep shared modules at the theme root) into the Lua module table.
 *
 * Module names mirror beatoraja's resolution: the relative path under `baseDir`, with `/` separators
 * preserved and the `.lua` suffix stripped. So `theme/blanket/result/util.lua` reachable from
 * `theme/blanket/result.luaskin` becomes module `"result/util"` (`require("result/util")` matches). Flat
 * `theme/blanket/prop.lua` becomes `"prop"`. A parent-directory `theme/play_parts.lua` becomes
 * `"../play_parts"` (rare; same-directory module wins on collision).
 *
 * Beatoraja's actual `require` accepts both `/` and `.` as separators. The collector only emits the `/`
 * form; the `setupCustomRequire` runtime then normalizes incoming names so a `require("result.util")`
 * still matches the `"result/util"` key.
 */
export function collectBeatorajaLuaModules(
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  baseDir: string,
): BeatorajaLuaModuleSource[] {
  const baseDirNorm = normalizeDir(baseDir);
  const parentDirNorm = normalizeDir(dirname(baseDir));
  // An entry at the bundle root has no directory of its own: every file sits below it.
  const insidePrefix = baseDirNorm === '' ? '' : `${baseDirNorm}/`;
  const seen = new Map<string, BeatorajaLuaModuleSource>();
  for (const [path, entry] of files) {
    const lower = path.toLowerCase();
    if (!lower.endsWith('.lua')) continue;
    const lastSlash = lower.lastIndexOf('/');
    const fileDir = lastSlash >= 0 ? lower.slice(0, lastSlash) : '';
    const isInside = fileDir === baseDirNorm || fileDir.startsWith(insidePrefix);
    let moduleKey: string | undefined;
    if (isInside) {
      // Inside (or a sub-directory of) the entry directory — strip the prefix to form the module key.
      // Use the lowercase form so the key is case-insensitive against `require()` lookups (the
      // resolver also lowercases incoming names).
      const relative = fileDir === baseDirNorm ? '' : fileDir.slice(insidePrefix.length);
      const fileName = lastSlash >= 0 ? lower.slice(lastSlash + 1) : lower;
      const stem = fileName.slice(0, -'.lua'.length);
      moduleKey = relative === '' ? stem : `${relative}/${stem}`;
    } else if (fileDir === parentDirNorm) {
      // Parent-directory shared module — beatoraja themes occasionally keep helpers (e.g. `play_parts.lua`)
      // one level above the entry. Resolved as the bare stem; same-directory entries take precedence on
      // collision because `require("play_parts")` should prefer the closer file.
      const fileName = lastSlash >= 0 ? lower.slice(lastSlash + 1) : lower;
      moduleKey = fileName.slice(0, -'.lua'.length);
    } else {
      continue;
    }
    if (seen.has(moduleKey) && !isInside) {
      // Same-key collision: a module already inside `baseDir` wins over the parent-directory fallback.
      continue;
    }
    const bytes = asLoadedBytes(entry);
    if (bytes === undefined) continue;
    seen.set(moduleKey, { name: moduleKey, source: bytes });
  }
  return Array.from(seen.values());
}

/** Normalize a directory path for case-insensitive comparison: lowercased, no trailing slash. */
function normalizeDir(dir: string): string {
  const lower = dir.toLowerCase();
  return lower.endsWith('/') ? lower.slice(0, -1) : lower;
}

/**
 * Extract a `BeatorajaSkinHeader` from a record-shaped object — the only header fields are the well-known
 * top-level keys. Used both by the JSON loader and the Lua header pass; they hand in the same shape so the
 * picker logic can be shared. A file without a `type` is of no screen, and the canvas is 1280x720 unless the skin says
 * otherwise (`JsonSkin.Skin`).
 */
export function extractBeatorajaSkinHeader(obj: Readonly<Record<string, unknown>>): BeatorajaSkinHeader {
  const type = typeof obj.type === 'number' ? obj.type : -1;
  return {
    type,
    name: typeof obj.name === 'string' ? obj.name : undefined,
    author: typeof obj.author === 'string' ? obj.author : undefined,
    w: typeof obj.w === 'number' ? obj.w : 1280,
    h: typeof obj.h === 'number' ? obj.h : 720,
    playstart: typeof obj.playstart === 'number' ? obj.playstart : undefined,
    loadstart: typeof obj.loadstart === 'number' ? obj.loadstart : undefined,
    loadend: typeof obj.loadend === 'number' ? obj.loadend : undefined,
    scene: typeof obj.scene === 'number' ? obj.scene : undefined,
    input: typeof obj.input === 'number' ? obj.input : undefined,
    close: typeof obj.close === 'number' ? obj.close : undefined,
    fadeout: typeof obj.fadeout === 'number' ? obj.fadeout : undefined,
    finishmargin: typeof obj.finishmargin === 'number' ? obj.finishmargin : undefined,
    property: Array.isArray(obj.property) ? (obj.property as BeatorajaSkinHeader['property']) : undefined,
    filepath: Array.isArray(obj.filepath) ? (obj.filepath as BeatorajaSkinHeader['filepath']) : undefined,
    offset: normalizeBeatorajaSkinCustomOffsets(obj.offset, type),
    number: normalizeBeatorajaSkinCustomNumbers(obj.number),
    category: Array.isArray(obj.category) ? (obj.category as BeatorajaSkinHeader['category']) : undefined,
  };
}

function headerFromSkin(skin: BeatorajaSkin): BeatorajaSkinHeader {
  return extractBeatorajaSkinHeader(skin as unknown as Readonly<Record<string, unknown>>);
}
