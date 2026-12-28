// Lua skin evaluator for beatoraja `.luaskin` themes.
//
// beatoraja Lua skins follow a 2-phase contract:
//   local t = require("xxxmain")
//   if skin_config then return t.main() else return t.header end
// The host runs the entry script TWICE — once with `skin_config = nil` to harvest the property/filepath schema, then
// again with `skin_config` populated by the user's choices. Both runs return a Lua table whose shape is identical to
// a `.json` skin's top-level object.
//
// beatoraja runs them on LuaJ, a Lua 5.2. We embed Fengari, a Lua 5.3 interpreter in pure JS, and give it LuaJ's numbers
// (`scripts/patch-fengari.ts`) and what else a skin can tell apart (`lua-base.ts`).
//
// Fengari comes in the browser-friendly `fengari-web` wrapper. `fengari-web`
// ships a prebundled UMD that strips Node-only references (`process`, `os.platform()`, etc.) so the evaluator runs
// hermetically in any browser without host-side polyfills. The same module also runs under Node for the Vitest
// suite — UMDs work in both environments.
//
// `fengari-web` only exposes `lua` / `lauxlib` / `lualib` (not the individual `luaopen_*` symbols), so the sandbox
// uses the "open everything, then strip dangerous globals" approach: `luaL_openlibs` enables the full standard
// library, then we nil-out `package` / `io` / `os` / `debug` from `_G` before the skin script runs. Stand-ins that reach
// only the skin's own files take the place of `package`, `io` and `os`, and of the functions that load code.

import { basename, normalizePath } from '@be-music/shared-utils/core';
import fengariWeb from 'fengari-web';
import type { lua_State, LuaCFunction } from 'fengari-web';
import { setupLuaBase } from './lua-base.ts';
import { logLuaDofile } from './lua-diagnostics.ts';
import {
  createLuaVirtualFiles,
  pushLuaFileFunctions,
  pushLuaVirtualFileOps,
  pushLuaVirtualIO,
  type LuaBundleFiles,
  type LuaVirtualFiles,
} from './lua-io.ts';
import { pushGdxClass, type BeatorajaLuaInput } from './lua-input.ts';
import { JAVA_FILE_CLASS, pushJavaFile } from './lua-java-file.ts';
import { LuaInstructionLimit } from './lua-limits.ts';
import { setupLuaLoad } from './lua-load.ts';
import { pushBeatorajaMainState } from './lua-main-state.ts';
import { readFromWorkingDirectory, setupLuaPackage } from './lua-package.ts';
import { finiteNumber, printedValue } from './elements/convert.ts';
import { EVENT_UTIL_LUA_SOURCE, NUMBER_FORMAT_LUA_SOURCE, TIMER_UTIL_LUA_SOURCE } from './lua-util-modules.ts';
import { pushJSValueAsLua } from './lua-values.ts';

const { lauxlib, lua, lualib, to_luastring } = fengariWeb;
const {
  LUA_OK,
  LUA_MULTRET,
  LUA_REGISTRYINDEX,
  LUA_TBOOLEAN,
  LUA_TFUNCTION,
  LUA_TNIL,
  LUA_TNUMBER,
  LUA_TSTRING,
  LUA_TTABLE,
  lua_call,
  lua_checkstack,
  lua_close,
  lua_createtable,
  lua_getfield,
  lua_getglobal,
  lua_gettop,
  lua_isinteger,
  lua_isnumber,
  lua_next,
  lua_pcall,
  lua_pop,
  lua_pushjsfunction,
  lua_pushnil,
  lua_pushnumber,
  lua_pushstring,
  lua_pushvalue,
  lua_rawgeti,
  lua_rawlen,
  lua_settop,
  lua_setfield,
  lua_setglobal,
  lua_setmetatable,
  lua_toboolean,
  lua_tojsstring,
  lua_tonumber,
  lua_topointer,
  lua_type,
} = lua;
const { luaL_checknumber, luaL_dostring, luaL_error, luaL_loadbufferx, luaL_newstate, luaL_ref, luaL_unref } = lauxlib;
const { luaL_openlibs } = lualib;

export { BEATORAJA_LUA_NUMBER_UNSET, BEATORAJA_LUA_TIMER_OFF_VALUE } from './lua-values.ts';
export type { BeatorajaLuaInput } from './lua-input.ts';

/**
 * How many instructions a skin may take to load, and one of its functions in a frame: some seconds and one second. The
 * largest skins seen load in a few hundred thousand.
 */
const INSTRUCTIONS: BeatorajaLuaInstructions = { load: 100_000_000, call: 10_000_000 };

export interface BeatorajaLuaInstructions {
  readonly load: number;
  readonly call: number;
}

export interface BeatorajaLuaOffsetValue {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  a: number;
}

export interface BeatorajaLuaRuntimeContext {
  /** Whether an op is lit. Lua's `option(-id)` is asked as `option(id)` and negated. */
  option?: (id: number) => boolean;
  /** `undefined` for a number without a value now, which a skin reads as beatoraja's `Integer.MIN_VALUE`. */
  number?: (id: number) => number | undefined;
  floatNumber?: (id: number) => number | undefined;
  text?: (id: number) => string | undefined;
  offset?: (id: number) => Readonly<Partial<BeatorajaLuaOffsetValue>> | undefined;
  timer?: (id: number) => number | undefined;
  time?: () => number | undefined;
  eventIndex?: (id: number) => number | undefined;
  setTimer?: (id: number, value: number) => boolean | undefined;
  eventExec?: (id: number, args: ReadonlyArray<number>) => boolean | undefined;
  rate?: () => number | undefined;
  exscore?: () => number | undefined;
  rateBest?: () => number | undefined;
  exscoreBest?: () => number | undefined;
  rateRival?: () => number | undefined;
  exscoreRival?: () => number | undefined;
  volumeSys?: () => number | undefined;
  setVolumeSys?: (value: number) => boolean | undefined;
  volumeKey?: () => number | undefined;
  setVolumeKey?: (value: number) => boolean | undefined;
  volumeBg?: () => number | undefined;
  setVolumeBg?: (value: number) => boolean | undefined;
  judge?: (judge: number) => number | undefined;
  gauge?: () => number | undefined;
  gaugeType?: () => number | undefined;
  /** The player's stored record of the chart, during play: the clear lamp's number, and `undefined` without one. */
  clearBest?: () => number | undefined;
  minBPBest?: () => number | undefined;
  maxComboBest?: () => number | undefined;
  playCount?: () => number | undefined;
  clearCount?: () => number | undefined;
  /** The keyboard and the pointer in this frame, for `key_pressed`, `mouse_x` and their kind. */
  input?: () => BeatorajaLuaInput | undefined;
  /** Whether the player's input `index` is held (`input_pressed`): the keys of the play mode in order. */
  inputPressed?: (index: number) => boolean;
  startPressed?: () => boolean;
  selectPressed?: () => boolean;
  /** The size `screen_width` / `screen_height` report. */
  screenSize?: () => { readonly width: number; readonly height: number };
  /**
   * Play a one-shot SFX at `path` at the given volume (0..1, default 1). Mirrors beatoraja's
   * {@code main_state.audio_play(path, volume)}. ModernChic uses this for menu-confirm clicks
   * and panel-toggle SE (`Root/customsound.lua` calls 80+ times across panels and song moves).
   * The path is the resolved absolute or skin-relative URL from the skin bundle. Hosts that
   * don't wire audio simply leave this undefined; the runtime falls through to a no-op so the
   * Lua call site doesn't raise `attempt to call a nil value`. Returns `true` when the play
   * was scheduled, `false` when the host couldn't resolve the path or the audio system was
   * unavailable.
   */
  audioPlay?: (path: string, volume: number) => boolean | undefined;
  /**
   * Same shape as {@link audioPlay}, but loops the clip until {@link audioStop} is called for
   * the same path. Used for ambient loops (e.g. a result-scene background hum). Few skins use
   * this in practice, but the API surface needs to exist so calls don't crash.
   */
  audioLoop?: (path: string, volume: number) => boolean | undefined;
  /**
   * Stop playback of `path` (matches both one-shot and looped instances scheduled previously
   * for that path). Returns `true` when at least one instance was stopped. Hosts that don't
   * track per-path handles can no-op and return `false`.
   */
  audioStop?: (path: string) => boolean | undefined;
}

export interface BeatorajaLuaFunctionValue {
  readonly kind: 'beatoraja-lua-function';
  evaluate(context?: BeatorajaLuaRuntimeContext, args?: ReadonlyArray<unknown>): LuaValue | undefined;
  dispose(): void;
}

/**
 * Plain-JS shape Lua tables get converted into. Lua doesn't distinguish list-from-record so we have to pick one
 * shape per table; the converter promotes `{ [1]=…, [2]=…, … }` into a JS array and everything else into an object.
 *
 * Keys are normalized to JS strings; numeric keys on records are stringified the same way `JSON.parse` does.
 */
export type LuaValue =
  | null
  | boolean
  | number
  | string
  | BeatorajaLuaFunctionValue
  | LuaValue[]
  | { [key: string]: LuaValue };

/**
 * `skin_config` table the host injects into the global environment between the two evaluation passes. Keys mirror
 * beatoraja's Java side (`SkinHeader.CustomOption`).
 */
export interface BeatorajaLuaSkinConfig {
  /**
   * Custom offset values. Two shapes accepted for backward compatibility:
   *
   * - **Number** — chart timing offset in ms (the historic `BeatorajaSkinConfig.offset`
   *   convention). Lua doesn't read this; the host applies it directly to the engine.
   * - **Record\<string, Partial\<OffsetValue\>\>** — per-name custom offset map keyed by
   *   `header.offset[].name`. Beatoraja's Lua bridge exposes this as a TABLE; theme code
   *   accesses `skin_config.offset[name].x` / `.y` / `.w` / `.h` / `.r` / `.a` (typically
   *   inside deferred property closures evaluated at draw time).
   *
   * When the number form is supplied, the Lua-side `skin_config.offset` falls through to a
   * empty table (with the auto-zero `__index` metatable still attached). When the record form
   * is supplied, its entries pre-populate the table. Either way, theme closures that reach
   * into `skin_config.offset[<unknown name>]` get a default zero record back via `__index`.
   */
  offset?: number | Readonly<Record<string, Partial<BeatorajaLuaOffsetValue>>>;
  /** Selected option per `property[].name` → option `op` integer. */
  option?: Readonly<Record<string, number>>;
  /** The player's value per `number[].name` (`skin_config.number`). */
  number?: Readonly<Record<string, number>>;
  /** Selected file or folder per `filepath[].name`, as a path; `skin_config.file_path` lists its name alone. */
  file?: Readonly<Record<string, string>>;
}

export interface BeatorajaLuaModuleSource {
  /**
   * Module name as it appears in `require("…")`. Beatoraja uses bare names like `"play24main"` and resolves them by
   * prefixing the entry script's directory; see {@link evaluateBeatorajaLuaSkin} for the lookup strategy.
   */
  name: string;
  /**
   * Lua source bytes. Stored as raw UTF-8 bytes so the evaluator can hand them straight to fengari without going
   * through `String` (Lua's source format is byte-oriented and we'd rather not lose `\r\n` quirks during conversion).
   */
  source: Uint8Array;
}

export interface EvaluateBeatorajaLuaSkinOptions {
  /** Entry script source (`*.luaskin`). */
  entry: Uint8Array;
  /** Display name used in Lua error messages — usually the entry file's basename. */
  entryName?: string;
  /** Modules reachable from `require()`. Includes the same-directory `.lua` files of the skin folder. */
  modules: ReadonlyArray<BeatorajaLuaModuleSource>;
  /**
   * Optional `skin_config` table for the second pass. Pass `undefined` to run the header-discovery pass — the entry
   * script will then return the `header` branch.
   */
  skinConfig?: BeatorajaLuaSkinConfig;
  /**
   * Resolver for `dofile(path)` and `skin_config:get_path(rel)`. Beatoraja themes (e.g. ModernChic) split
   * their layout into per-section `.lua` files that the entry script loads at runtime via
   * `dofile(skin_config.get_path("Play/lua/sp/info.lua"))`. We can't go through a real
   * filesystem in the browser; this callback bridges the gap by returning the bytes for any
   * path the skin requests. Returning `undefined` triggers a Lua error from `dofile`. Optional —
   * skins that only use `require()` (e.g. the bundled reference theme) work without it.
   */
  dofileResolver?: (path: string) => Uint8Array | undefined;
  /**
   * Turns a path with a `*` into the one it stands for, relative to the skin's folder like the path itself, for
   * `skin_config.get_path`.
   */
  resolveWildcard?: (path: string) => string | undefined;
  /** The default of one of the skin's `number[]`, for `skin_config.number[name]` when `skinConfig` has no value of it. */
  defaultNumber?: (name: string) => number | undefined;
  /** How many instructions the skin may take; see {@link INSTRUCTIONS} for the default. */
  instructions?: BeatorajaLuaInstructions;
  /** Goes over what the skin returned while its Lua state still takes the scripts in it. */
  readScripts?: (value: LuaValue, compile: BeatorajaLuaScriptCompiler) => LuaValue;
  /** Every path of the skin's bundle, for `main_state.file_list` and `file_exists`. */
  bundlePaths?: () => Iterable<string>;
  /**
   * What skins have written with `io`, `os` and `main_state.file_*`, by path. The skin reads and writes these, so a host
   * that hands the same map to the next evaluation keeps them, as beatoraja's disk does. Without one the skin starts with
   * none, and what it writes goes with its Lua state. A file's content holds a character per byte.
   */
  writtenFiles?: Map<string, string>;
  /**
   * Base directory for relative-path resolution inside the Lua sandbox. `skin_config:get_path(rel)`
   * concatenates `${skinBaseDir}/${rel}` so the returned string can later be passed straight back
   * to `dofile`. Defaults to an empty string (then `get_path` returns `rel` verbatim).
   */
  skinBaseDir?: string;
  /**
   * Optional runtime context for `main_state.option(opcode)` / `main_state.number(...)` etc.
   * called from the entry script's TOP-LEVEL or from `main()` during the second-pass eval.
   *
   * Beatoraja themes commonly compute values at skin-load time using these accessors — e.g.
   * ModernChic's decide skin pre-resolves a per-difficulty RGB triple via
   * `CUSTOM.NUM.diffRGB()` which calls `main_state.option(MAIN.OP.DIFFICULTY1..)` and returns
   * `nil` when none of the DIFFICULTY ops are active. Without a host-supplied context the
   * accessors return `false` / `0`, the Lua function falls through to `nil`, and the next
   * `RGB[1]` indexing crashes the entire `main()` evaluation. The skin then fails to load
   * silently (the player's show-X helper just falls through to the next scene).
   *
   * Hosts that know the chart's classification (difficulty, judge rank, BPM, etc.) should
   * pass a context whose `option` returns `true` for the matching `BEATORAJA_OP.DIFFICULTY_*`
   * / `LEVEL_*` / `JUDGE_*` codes. Other accessors can be left `undefined` — the stub falls
   * back to safe defaults (`0` for numbers, `''` for strings).
   *
   * Optional — themes that don't compute anything dynamic at load time (the reference theme,
   * GdbG_Skin's decide / select) work fine without it.
   */
  runtimeContext?: BeatorajaLuaRuntimeContext;
}

export interface BeatorajaLuaEvaluationError {
  /** Human-readable Lua error including `chunkname:line:` prefix. */
  message: string;
}

/**
 * How a script in the place of a property becomes a function: an `expression` gives a value, a `timer` is one that may
 * also give the function to ask each time, and a `statement` is run for what it does.
 */
export type BeatorajaLuaScriptKind = 'expression' | 'timer' | 'statement';

/** Makes a function of a script, or gives `undefined` for one that does not compile. */
export type BeatorajaLuaScriptCompiler = (
  kind: BeatorajaLuaScriptKind,
  source: string,
) => BeatorajaLuaFunctionValue | undefined;

export type BeatorajaLuaEvaluationResult =
  | { ok: true; value: LuaValue }
  | { ok: false; error: BeatorajaLuaEvaluationError };

const NO_ARGUMENTS: ReadonlyArray<unknown> = [];

class LuaRuntimeOwner {
  private refs = 0;
  private closed = false;
  context: BeatorajaLuaRuntimeContext | undefined;
  /** What the skin wrote, shared by `io`, `os` and `main_state.file_*`. */
  readonly files: LuaVirtualFiles;
  readonly bundle: LuaBundleFiles | undefined;
  readonly L: lua_State;
  private readonly limit: LuaInstructionLimit;
  private readonly instructions: BeatorajaLuaInstructions;

  /** Call it after the libraries are open. */
  constructor(
    L: lua_State,
    bundle: LuaBundleFiles | undefined,
    instructions: BeatorajaLuaInstructions,
    files: LuaVirtualFiles,
  ) {
    this.L = L;
    this.bundle = bundle;
    this.files = files;
    this.instructions = instructions;
    this.limit = new LuaInstructionLimit(L);
  }

  /** Calls what is on top of the stack to load the skin, and leaves one value or the error. */
  load(): number {
    return this.limit.run(this.instructions.load, () => lua_pcall(this.L, 0, 1, 0));
  }

  /** `SkinLuaAccessor.loadBooleanProperty(String)` and its kind. */
  readonly compile: BeatorajaLuaScriptCompiler = (kind, source) => {
    const { L } = this;
    const top = lua_gettop(L);
    const chunk = to_luastring(kind === 'statement' ? source : `return ${source}`);
    let status = luaL_loadbufferx(L, chunk, chunk.length, chunk, to_luastring('t'));
    if (status === LUA_OK && kind === 'timer') {
      lua_pushvalue(L, -1);
      status = this.limit.run(this.instructions.call, () => lua_pcall(L, 0, 1, 0));
      // What is no function is the timer's value: the script itself is asked each time.
      if (status === LUA_OK && lua_type(L, -1) !== LUA_TFUNCTION) lua_pop(L, 1);
    }
    const value = status === LUA_OK ? this.makeFunction(luaL_ref(L, LUA_REGISTRYINDEX)) : undefined;
    // eslint-disable-next-line no-console
    if (value === undefined) console.warn(`[beatoraja-lua] a script in the skin failed: ${lua_tojsstring(L, -1)}`);
    lua_settop(L, top);
    return value;
  };

  makeFunction(ref: number): BeatorajaLuaFunctionValue {
    this.refs += 1;
    let disposed = false;
    // A function that never ends would hold up every frame, so it is not called again.
    let isEndless = false;
    return {
      kind: 'beatoraja-lua-function',
      evaluate: (context, args) => {
        if (disposed || isEndless || this.closed) return undefined;
        const isOutermost = this.limit.start(this.instructions.call);
        try {
          return this.evaluateFunction(ref, context, args ?? NO_ARGUMENTS);
        } finally {
          if (isOutermost) this.limit.stop();
          isEndless = this.limit.exceeded;
        }
      },
      dispose: () => {
        if (disposed || this.closed) return;
        disposed = true;
        luaL_unref(this.L, LUA_REGISTRYINDEX, ref);
        this.refs -= 1;
        if (this.refs <= 0) this.close();
      },
    };
  }

  hasRetainedFunctions(): boolean {
    return this.refs > 0;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    lua_close(this.L);
  }

  private evaluateFunction(
    ref: number,
    context: BeatorajaLuaRuntimeContext | undefined,
    args: ReadonlyArray<unknown>,
  ): LuaValue | undefined {
    const top = lua_gettop(this.L);
    const previousContext = this.context;
    this.context = context;
    try {
      lua_rawgeti(this.L, LUA_REGISTRYINDEX, ref);
      for (let index = 0; index < args.length; index += 1) pushJSValueAsLua(this.L, args[index]);
      const status = lua_pcall(this.L, args.length, 1, 0);
      if (status !== LUA_OK) {
        lua_settop(this.L, top);
        return undefined;
      }
      const value = readLuaValueAt(this.L, -1, this);
      lua_settop(this.L, top);
      return value;
    } finally {
      this.context = previousContext;
      lua_settop(this.L, top);
    }
  }
}

export function isBeatorajaLuaFunctionValue(value: unknown): value is BeatorajaLuaFunctionValue {
  return (
    value !== null &&
    typeof value === 'object' &&
    (value as { kind?: unknown }).kind === 'beatoraja-lua-function' &&
    typeof (value as { evaluate?: unknown }).evaluate === 'function'
  );
}

export function evaluateBeatorajaLuaBoolean(
  value: BeatorajaLuaFunctionValue,
  context?: BeatorajaLuaRuntimeContext,
): boolean | undefined {
  const result = value.evaluate(context);
  return result === undefined ? undefined : result !== null && result !== false;
}

/**
 * The number a function returns. LuaJ converts one to the type beatoraja asks for (`toint`, `tofloat`, `tolong`), so a
 * number may come in quotes and any other value reads as 0. `undefined` is a function that failed.
 */
export function evaluateBeatorajaLuaNumber(
  value: BeatorajaLuaFunctionValue,
  context?: BeatorajaLuaRuntimeContext,
): number | undefined {
  const result = value.evaluate(context);
  if (result === undefined || typeof result === 'number') return result;
  return finiteNumber(result) ?? 0;
}

export function evaluateBeatorajaLuaString(
  value: BeatorajaLuaFunctionValue,
  context?: BeatorajaLuaRuntimeContext,
): string | undefined {
  const result = value.evaluate(context);
  return result === null ? 'nil' : printedValue(result);
}

/**
 * Evaluate a beatoraja `.luaskin` entry script and convert the returned Lua table into plain JS. Returns a Result
 * union rather than throwing so the caller can handle "skin had a syntax error" without try/catch ceremony — most
 * call sites want to surface the error to the user as a load failure.
 */
export function evaluateBeatorajaLuaSkin(options: EvaluateBeatorajaLuaSkinOptions): BeatorajaLuaEvaluationResult {
  const owner = openLuaRuntime(options);
  const { L } = owner;
  let retainedByReturnValue = false;
  try {
    const entryName = options.entryName ?? 'skin.luaskin';
    const loadStatus = luaL_loadbufferx(
      L,
      options.entry,
      options.entry.length,
      to_luastring(`@${entryName}`),
      to_luastring('t'),
    );
    if (loadStatus !== LUA_OK) {
      return errorResultFromTop(L);
    }

    const callStatus = owner.load();
    if (callStatus !== LUA_OK) {
      return errorResultFromTop(L);
    }

    const returned = popLuaValue(L, owner);
    const value = options.readScripts?.(returned, owner.compile) ?? returned;
    retainedByReturnValue = owner.hasRetainedFunctions();
    return { ok: true, value };
  } finally {
    if (!retainedByReturnValue) owner.close();
  }
}

/** What the scripts of a JSON skin see: the functions of the modules a Lua skin requires, as globals. */
const JSON_GLOBALS_LUA_SOURCE = `
for _, name in ipairs({ "main_state", "timer_util", "event_util" }) do
  for key, value in pairs(require(name)) do _G[key] = value end
end
`;

/**
 * Runs `read` with a compiler for the scripts of a JSON skin (`JSONSkinLoader`). The Lua state opens with the first
 * script and stays open as long as one of its functions is kept.
 */
export function readBeatorajaJSONSkinScripts<T>(
  options: Omit<EvaluateBeatorajaLuaSkinOptions, 'entry' | 'entryName' | 'readScripts'>,
  read: (compile: BeatorajaLuaScriptCompiler) => T,
): T {
  let owner: LuaRuntimeOwner | undefined;
  const open = (): LuaRuntimeOwner => {
    const opened = openLuaRuntime(options);
    luaL_dostring(opened.L, to_luastring(JSON_GLOBALS_LUA_SOURCE));
    return opened;
  };
  try {
    return read((kind, source) => {
      owner ??= open();
      return owner.compile(kind, source);
    });
  } finally {
    if (owner?.hasRetainedFunctions() === false) owner.close();
  }
}

/** A Lua state with the sandbox, the skin's options and the host's context in place, before any of the skin ran. */
function openLuaRuntime(options: Omit<EvaluateBeatorajaLuaSkinOptions, 'entry' | 'entryName'>): LuaRuntimeOwner {
  const L = luaL_newstate();
  const dofileResolver = options.dofileResolver;
  openSkinSandbox(L);
  const owner = new LuaRuntimeOwner(
    L,
    {
      root: options.skinBaseDir ?? '',
      paths: options.bundlePaths ?? (() => []),
      read: (path) => dofileResolver?.(path),
    },
    options.instructions ?? INSTRUCTIONS,
    options.writtenFiles ?? createLuaVirtualFiles(),
  );
  luaL_dostring(L, to_luastring(NUMBER_FORMAT_LUA_SOURCE));
  setupSkinConfig(L, options);
  setupDofile(L, dofileResolver);
  setupLuaLoad(L, (path) =>
    dofileResolver === undefined ? undefined : readFromWorkingDirectory(dofileResolver, normalizePath(path)),
  );
  setupCompatStubs(L, owner);
  setupLuaPackage(L, {
    baseDir: options.skinBaseDir ?? '',
    modules: options.modules,
    read: (path) => dofileResolver?.(path),
    pushBuiltin: (state, name) => pushBuiltinLuaModule(state, name, owner, options.skinConfig !== undefined),
  });

  // Wire the host's runtime context (if any) so `main_state.option(...)` / `.number(...)` /
  // etc. invoked at skin-load time see chart-aware values rather than the stub fallbacks.
  // Theme code like ModernChic decide's `CUSTOM.NUM.diffRGB()` reads difficulty ops at the
  // top level of `main()` to pre-compute per-difficulty colors — without a context the
  // accessor returns `false`, the function falls through to `nil`, and downstream indexing
  // (`RGB[1]`) crashes the entire eval.
  owner.context = options.runtimeContext;
  return owner;
}

function openSkinSandbox(L: lua_State): void {
  // `luaL_openlibs` opens every Lua standard library, including the dangerous ones (`io`, `os`, `package`,
  // `debug`). We immediately strip those globals — beatoraja's reference theme only needs `base` / `table` /
  // `string` / `math`, and removing the rest keeps the evaluator hermetic. (We can't selectively skip them at
  // open-time because `fengari-web` doesn't expose individual `luaopen_*` symbols.)
  luaL_openlibs(L);

  // Strip what reaches out of the sandbox; stand-ins take the place of most of it.
  for (const removed of [
    'package',
    'io',
    'os',
    'debug',
    // `lua-package.ts` puts its own `package` and `require` in place once the other globals stand.
    'require',
    'dofile',
    'loadfile',
    'load',
  ]) {
    lua_pushnil(L);
    lua_setglobal(L, to_luastring(removed));
  }
  setupLuaBase(L);
  // All beatoraja leaves of `debug` (`LegacySkinLuaApi`).
  lua_createtable(L, 0, 1);
  lua_getglobal(L, to_luastring('getmetatable'));
  lua_setfield(L, -2, to_luastring('getmetatable'));
  lua_setglobal(L, to_luastring('debug'));
}

/** Execute a bundled Lua file on every call, preserving all return values like LuaJ's BaseLib.dofile. */
function setupDofile(L: lua_State, resolver: ((path: string) => Uint8Array | undefined) | undefined): void {
  const dofileFn: LuaCFunction = (state) => {
    if (lua_type(state, 1) !== LUA_TSTRING) {
      luaL_error(state, to_luastring("bad argument #1 to 'dofile' (string expected)"));
      return 0;
    }
    const rawPath = lua_tojsstring(state, 1);
    const path = normalizePath(rawPath);
    const argumentCount = lua_gettop(state);

    if (resolver === undefined) {
      // eslint-disable-next-line no-console
      console.warn(`[beatoraja-lua] dofile(${JSON.stringify(path)}) FAILED: no resolver wired`);
      luaL_error(state, to_luastring(`cannot open '${path}': dofile is not wired (no resolver)`));
      return 0;
    }
    const bytes = readFromWorkingDirectory(resolver, path);
    if (bytes === undefined) {
      // eslint-disable-next-line no-console
      console.warn(`[beatoraja-lua] dofile(${JSON.stringify(path)}) FAILED: file not in skin bundle`);
      luaL_error(state, to_luastring(`cannot open '${path}': not found in skin bundle`));
      return 0;
    }
    const loadStatus = luaL_loadbufferx(state, bytes, bytes.length, to_luastring(`@${path}`), to_luastring('t'));
    if (loadStatus !== LUA_OK) {
      const msg = lua_tojsstring(state, -1);
      // eslint-disable-next-line no-console
      console.warn(`[beatoraja-lua] dofile(${JSON.stringify(path)}) FAILED to compile: ${msg}`);
      luaL_error(state, to_luastring(`failed to load '${path}': ${msg}`));
      return 0;
    }
    // pcall the actual chunk execution so a runtime error inside the loaded module surfaces with
    // its own filename in the diagnostic, not the calling site's. Themes wrap their dofile
    // invocations in their own pcall (the ModernChic pattern) — without our pcall here the
    // runtime error message would be the OUTER chunk's prefix, which makes triage harder.
    const callStatus = lua_pcall(state, 0, LUA_MULTRET, 0);
    if (callStatus !== LUA_OK) {
      const msg = lua_tojsstring(state, -1);
      // eslint-disable-next-line no-console
      console.warn(`[beatoraja-lua] dofile(${JSON.stringify(path)}) THREW at runtime: ${msg}`);
      luaL_error(state, to_luastring(`error executing '${path}': ${msg}`));
      return 0;
    }

    logLuaDofile(path, bytes.length);
    return lua_gettop(state) - argumentCount;
  };
  lua_pushjsfunction(L, dofileFn);
  lua_setglobal(L, to_luastring('dofile'));
}

/**
 * Restore stripped globals as sandboxed stand-ins so theme code that touches `io`, `os`, or
 * `luajava` (typically inside utility modules that use them for "rotation" features —
 * picking a random background image, persisting state across runs) loads without
 * crashing. Process operations are inert; the clock reads the runtime context. Files are
 * kept in memory for this runtime only (`lua-io.ts`): nothing reaches a real file system and
 * nothing is persisted.
 *
 * Without these, `customfunction.lua` modules in community skins crash at module-load
 * time because `local luajava = require("luajava")` followed by
 * `luajava.bindClass("java.io.File")` raises before any rendering helper has a chance to
 * pcall around it.
 */
function setupCompatStubs(L: lua_State, owner: LuaRuntimeOwner): void {
  // ── `os` ────────────────────────────────────────────────────────────────────────
  // The clock and the calendar, which themes use for log file naming and "today's banner"
  // effects. `os.execute` and `os.getenv` return nil: there is no process or environment to
  // reach.
  lua_createtable(L, 0, 4);
  const osTimeFn: LuaCFunction = (state) => {
    // LuaJ keeps the milliseconds of the time now.
    lua_pushnumber(state, (lua_type(state, 1) <= LUA_TNIL ? Date.now() : readLuaDate(state)) / 1000);
    return 1;
  };
  const osDateFn: LuaCFunction = (state) => {
    const fmt = lua_type(state, 1) === LUA_TSTRING ? lua_tojsstring(state, 1) : '%c';
    const t = lua_type(state, 2) === LUA_TNUMBER ? lua_tonumber(state, 2) * 1000 : Date.now();
    if (fmt === '*t' || fmt === '!*t') {
      const d = new Date(t);
      const useUTC = fmt.startsWith('!');
      lua_createtable(state, 0, 8);
      pushNumberField(state, 'year', useUTC ? d.getUTCFullYear() : d.getFullYear());
      pushNumberField(state, 'month', (useUTC ? d.getUTCMonth() : d.getMonth()) + 1);
      pushNumberField(state, 'day', useUTC ? d.getUTCDate() : d.getDate());
      pushNumberField(state, 'hour', useUTC ? d.getUTCHours() : d.getHours());
      pushNumberField(state, 'min', useUTC ? d.getUTCMinutes() : d.getMinutes());
      pushNumberField(state, 'sec', useUTC ? d.getUTCSeconds() : d.getSeconds());
      pushNumberField(state, 'wday', (useUTC ? d.getUTCDay() : d.getDay()) + 1);
      pushNumberField(state, 'yday', dayOfYear(d, useUTC));
      return 1;
    }
    lua_pushstring(state, to_luastring(formatLuaDate(fmt, new Date(t))));
    return 1;
  };
  const noOpReturnNil: LuaCFunction = () => 0;
  // Skin delays use seconds; the host supplies the current scene time in microseconds.
  pushClosureField(L, 'clock', (state) => {
    lua_pushnumber(state, (owner.context?.time?.() ?? 0) / 1_000_000);
    return 1;
  });
  pushClosureField(L, 'time', osTimeFn);
  pushClosureField(L, 'date', osDateFn);
  pushClosureField(L, 'difftime', (state) => {
    lua_pushnumber(state, luaL_checknumber(state, 1) - luaL_checknumber(state, 2));
    return 1;
  });
  pushClosureField(L, 'execute', noOpReturnNil);
  // `os.remove` / `os.rename` act on the same in-memory files as `io`.
  pushLuaVirtualFileOps(L, owner.files);
  pushClosureField(L, 'getenv', noOpReturnNil);
  lua_setglobal(L, to_luastring('os'));

  // ── `io` ────────────────────────────────────────────────────────────────────────
  // Writes live in memory (`lua-io.ts`) and read back from there; a path the skin has not written reads the theme's own
  // file, and one that is in neither fails as Lua specifies. Nothing is persisted.
  pushLuaVirtualIO(L, owner.files, (path) => {
    const { bundle } = owner;
    return bundle && readFromWorkingDirectory((file) => bundle.read(file), normalizePath(path));
  });
  lua_setglobal(L, to_luastring('io'));

  // ── `luajava` ───────────────────────────────────────────────────────────────────
  // No Java class is reachable. `java.io.File` is a view of the skin's own files (`lua-java-file.ts`) and libGDX's `Gdx`
  // and `Input` read the frame's input (`lua-input.ts`); any other class gives an empty table, whose missing methods
  // raise as an optional feature's `pcall` expects. It is a global and a module, as in beatoraja (`lua-package.ts` lists
  // it in `package.loaded`).
  pushLuajavaStub(L, owner);
  lua_setglobal(L, to_luastring('luajava'));
}

/** The local time in ms of the table `os.time` is given: noon without an `hour`, and `month = 14` runs into the next year. */
function readLuaDate(L: lua_State): number {
  if (lua_type(L, 1) !== LUA_TTABLE) luaL_error(L, to_luastring("bad argument #1 to 'time' (table expected)"));
  const field = (key: string, missing?: number): number => {
    const type = lua_getfield(L, 1, to_luastring(key));
    if (!lua_isnumber(L, -1) && (type !== LUA_TNIL || missing === undefined)) {
      luaL_error(L, to_luastring(`field '${key}' missing in date table`));
    }
    const value = type === LUA_TNIL ? missing! : Math.trunc(lua_tonumber(L, -1));
    lua_pop(L, 1);
    return value;
  };
  const date = new Date(0);
  date.setFullYear(field('year'), field('month') - 1, field('day'));
  return date.setHours(field('hour', 12), field('min', 0), field('sec', 0), 0);
}

/** The field a stand-in class keeps its name in. */
const JAVA_CLASS_NAME_FIELD = '__class';

function pushLuajavaStub(L: lua_State, owner: LuaRuntimeOwner): void {
  const stringAt = (state: lua_State, index: number): string =>
    lua_type(state, index) === LUA_TSTRING ? lua_tojsstring(state, index) : '';
  const pushInstance = (state: lua_State, className: string): number => {
    if (className === JAVA_FILE_CLASS) pushJavaFile(state, stringAt(state, 2), owner.files, owner.bundle);
    else lua_createtable(state, 0, 0);
    return 1;
  };
  lua_createtable(L, 0, 3);
  pushClosureField(L, 'bindClass', (state) => {
    const className = stringAt(state, 1);
    if (pushGdxClass(state, className, owner)) return 1;
    lua_createtable(state, 0, 1);
    lua_pushstring(state, to_luastring(className));
    lua_setfield(state, -2, to_luastring(JAVA_CLASS_NAME_FIELD));
    return 1;
  });
  pushClosureField(L, 'new', (state) => {
    if (lua_type(state, 1) !== LUA_TTABLE) return pushInstance(state, '');
    lua_getfield(state, 1, to_luastring(JAVA_CLASS_NAME_FIELD));
    const className = stringAt(state, -1);
    lua_pop(state, 1);
    return pushInstance(state, className);
  });
  pushClosureField(L, 'newInstance', (state) => pushInstance(state, stringAt(state, 1)));
}

function pushClosureField(L: lua_State, key: string, fn: LuaCFunction): void {
  lua_pushjsfunction(L, fn);
  lua_setfield(L, -2, to_luastring(key));
}

function pushNumberField(L: lua_State, key: string, value: number): void {
  lua_pushnumber(L, value);
  lua_setfield(L, -2, to_luastring(key));
}

/**
 * Format a `Date` against Lua's `os.date` format directives. Covers the directives
 * actually used by community skins (`%y`, `%Y`, `%m`, `%d`, `%H`, `%M`, `%S`, `%c`,
 * `%T`, `%R`); other directives pass through verbatim. Time zone follows JS local time
 * unless the format starts with `!` (UTC).
 */
function formatLuaDate(fmt: string, date: Date): string {
  const useUTC = fmt.startsWith('!');
  const f = useUTC ? fmt.slice(1) : fmt;
  const get = (utc: () => number, local: () => number): number => (useUTC ? utc() : local());
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
  const year = get(
    () => date.getUTCFullYear(),
    () => date.getFullYear(),
  );
  const month =
    get(
      () => date.getUTCMonth(),
      () => date.getMonth(),
    ) + 1;
  const day = get(
    () => date.getUTCDate(),
    () => date.getDate(),
  );
  const hour = get(
    () => date.getUTCHours(),
    () => date.getHours(),
  );
  const minute = get(
    () => date.getUTCMinutes(),
    () => date.getMinutes(),
  );
  const second = get(
    () => date.getUTCSeconds(),
    () => date.getSeconds(),
  );
  return f.replace(/%(.)/g, (_match, dir) => {
    switch (dir) {
      case 'Y':
        return String(year);
      case 'y':
        return pad(year % 100);
      case 'm':
        return pad(month);
      case 'd':
        return pad(day);
      case 'H':
        return pad(hour);
      case 'M':
        return pad(minute);
      case 'S':
        return pad(second);
      case 'T':
        return `${pad(hour)}:${pad(minute)}:${pad(second)}`;
      case 'R':
        return `${pad(hour)}:${pad(minute)}`;
      case 'c':
        return `${pad(year)}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
      case '%':
        return '%';
      default:
        return `%${dir}`;
    }
  });
}

function dayOfYear(d: Date, useUTC: boolean): number {
  const start = useUTC ? Date.UTC(d.getUTCFullYear(), 0, 1) : new Date(d.getFullYear(), 0, 1).getTime();
  const cur = useUTC ? d.getTime() : d.getTime() - d.getTimezoneOffset() * 60000;
  return Math.floor((cur - start) / 86400000) + 1;
}

/**
 * Push a beatoraja built-in Lua module onto the stack, returning `true` if `name` matches a known one.
 *
 * The Java reference player provides several modules that don't exist as `.lua` files inside themes:
 *
 * - `main_state` (`MainStateAccessor.java`) — runtime state accessors: `option`, `number`,
 *   `float_number`, `text`, `offset`, `timer`, `time`, `set_timer`, `event_exec`, `event_index`,
 *   `timer_off_value`, plus convenience wrappers (`rate`, `exscore`, `exscore_best`, `volume_sys`, …).
 * - `event_command` / `event_index` / `timer_id` — namespaces enumerating known event / timer codes.
 *
 * Without these, third-party themes that `require("main_state")` blow up at the first
 * `main_state.exscore()` call since our prior fallback returned an empty table. We synthesize a stub that
 * covers the API surface with sensible defaults (numbers → 0, strings → '', booleans → false) so the
 * skin's `main()` can complete and emit destinations even when no real engine state is wired. A future
 * patch will let the host inject real implementations for runtime data.
 */
function pushBuiltinLuaModule(L: lua_State, name: string, owner: LuaRuntimeOwner, exposeMainState: boolean): boolean {
  switch (name) {
    case 'main_state':
      pushBeatorajaMainState(L, owner, exposeMainState);
      if (exposeMainState) pushLuaFileFunctions(L, owner.files, owner.bundle);
      return true;
    case 'timer_util':
      runLuaSource(L, name, TIMER_UTIL_LUA_SOURCE);
      return true;
    case 'event_util':
      runLuaSource(L, name, EVENT_UTIL_LUA_SOURCE);
      return true;
    default:
      return false;
  }
}

/** Runs one of the modules written in Lua and leaves what it returns on the stack. */
function runLuaSource(L: lua_State, name: string, source: string): void {
  const bytes = to_luastring(source);
  if (luaL_loadbufferx(L, bytes, bytes.length, to_luastring(`@${name}`), to_luastring('t')) !== LUA_OK) {
    luaL_error(L, to_luastring(lua_tojsstring(L, -1)));
  }
  lua_call(L, 0, 1);
}

function setupSkinConfig(L: lua_State, options: Omit<EvaluateBeatorajaLuaSkinOptions, 'entry'>): void {
  const config = options.skinConfig;
  const skinBaseDir = options.skinBaseDir ?? '';
  if (config === undefined) {
    lua_pushnil(L);
    lua_setglobal(L, to_luastring('skin_config'));
    return;
  }

  // Build `skin_config` as a fresh Lua table directly (instead of going through
  // `pushJSValueAsLua`) so we can attach a metatable to `skin_config.offset`. Beatoraja's
  // Lua bridge exposes `skin_config.offset` as a NAME-KEYED TABLE — `skin_config.offset[name]`
  // returns an `{x, y, w, h, r, a}` record per declared custom offset. ModernChic and other
  // sophisticated skins access this in deferred property closures:
  //
  //     alpha = function() return skin_config.offset[name].a end
  //     height = function() return skin_config.offset[name].h end
  //
  // Earlier we exposed `skin_config.offset` as a NUMBER (the chart timing offset), which
  // crashed the entire load chain — `skin_config.offset[name]` on a number throws "attempt
  // to index a number value". The chart timing offset stays accessible to the host through
  // the JS-side `BeatorajaLuaSkinConfig.offset` field; nothing on the Lua side reads it.
  lua_createtable(L, 0, 4);

  // option / file tables — pre-populated with the user's confirmed picks.
  pushJSValueAsLua(L, config.option ?? {});
  lua_setfield(L, -2, to_luastring('option'));

  pushJSValueAsLua(L, config.file ?? {});
  lua_setfield(L, -2, to_luastring('file'));
  // beatoraja's own table of the picks: the file's (or folder's) name alone, which skins put after its folder.
  const fileNames = Object.entries(config.file ?? {}).map(([name, path]) => [name, basename(path)]);
  pushJSValueAsLua(L, Object.fromEntries(fileNames));
  lua_setfield(L, -2, to_luastring('file_path'));
  // The ops of the picked options as a list.
  pushJSValueAsLua(L, Object.values(config.option ?? {}));
  lua_setfield(L, -2, to_luastring('enabled_options'));
  pushNumberTable(L, config.number, options.defaultNumber);
  lua_setfield(L, -2, to_luastring('number'));

  // offset table with __index → default-zero record.
  // Pre-populate with anything the host already provided (e.g. from the user's slider
  // adjustments); auto-vivify defaults via __index for unknown keys so theme code that
  // reaches into a not-yet-adjusted offset always gets a sensible zero record back.
  pushOffsetTable(L, config.offset);
  lua_setfield(L, -2, to_luastring('offset'));

  // Attach `get_path(rel)` so `dofile(skin_config.get_path("Play/lua/sp/info.lua"))` works.
  // Beatoraja's actual `SkinConfig.get_path` returns the absolute filesystem path; we return
  // `${skinBaseDir}/${rel}` — a logical path string that `dofile` knows how to look up
  // against the bundle's file map. Some skins also use the colon-call form
  // (`skin_config:get_path(rel)`) which Lua passes the table as the first argument; the
  // closure ignores any `self` argument so both call styles work.
  const getPathFn: LuaCFunction = (state) => {
    const argTop = lua_gettop(state);
    let rel = '';
    for (let i = argTop; i >= 1; i -= 1) {
      if (lua_type(state, i) === LUA_TSTRING) {
        rel = lua_tojsstring(state, i);
        break;
      }
    }
    // A path with a `*` is the player's pick for it, as `source[]` paths are.
    if (rel.includes('*')) rel = options.resolveWildcard?.(rel) ?? rel;
    const joined = skinBaseDir.length > 0 && rel.length > 0 ? `${skinBaseDir}/${rel}` : rel;
    lua_pushstring(state, to_luastring(joined));
    return 1;
  };
  lua_pushjsfunction(L, getPathFn);
  lua_setfield(L, -2, to_luastring('get_path'));

  lua_setglobal(L, to_luastring('skin_config'));
}

/**
 * Push a Lua table that acts as the per-name custom-offset map. Pre-populated with whatever
 * the host supplied; missing keys auto-vivify via __index to a default zero record
 * (`{x=0, y=0, w=0, h=0, r=0, a=0}`). Theme closures like
 * `function() return skin_config.offset[name].a end` therefore always succeed even when no
 * explicit value was registered for that name.
 */
function pushOffsetTable(L: lua_State, populated: BeatorajaLuaSkinConfig['offset']): void {
  lua_createtable(L, 0, 0);
  // Only the record form contributes pre-populated entries. The number form (chart timing
  // offset) doesn't surface to Lua — see the field-level docstring. Any unknown name
  // auto-vivifies to a default zero record via the metatable below.
  if (populated && typeof populated === 'object' && !Array.isArray(populated)) {
    for (const [name, value] of Object.entries(
      populated as Readonly<Record<string, Partial<BeatorajaLuaOffsetValue>>>,
    )) {
      if (value === null || typeof value !== 'object') continue;
      pushJSValueAsLua(L, sanitizeOffsetValue(value));
      lua_setfield(L, -2, to_luastring(name));
    }
  }
  // Metatable: any unknown key returns a default zero record so theme code always sees
  // a `.a` / `.x` etc. accessor without raising. The default record is allocated fresh on
  // each access (Lua's __index isn't allowed to return a global cached table without
  // potential aliasing surprises if the theme mutates it; theme code is read-only against
  // these records but cheap-to-recreate is safer).
  lua_createtable(L, 0, 1);
  const indexFn: LuaCFunction = (state) => {
    pushJSValueAsLua(state, { x: 0, y: 0, w: 0, h: 0, r: 0, a: 0 });
    return 1;
  };
  lua_pushjsfunction(L, indexFn);
  lua_setfield(L, -2, to_luastring('__index'));
  lua_setmetatable(L, -2);
}

/** Pushes `skin_config.number`: the player's numbers by name, and the skin's default of one without a value. */
function pushNumberTable(
  L: lua_State,
  values: BeatorajaLuaSkinConfig['number'],
  defaultNumber: EvaluateBeatorajaLuaSkinOptions['defaultNumber'],
): void {
  pushJSValueAsLua(L, values ?? {});
  if (defaultNumber === undefined) return;
  lua_createtable(L, 0, 1);
  const indexFn: LuaCFunction = (state) => {
    pushJSValueAsLua(
      state,
      lua_type(state, 2) === LUA_TSTRING ? (defaultNumber(lua_tojsstring(state, 2)) ?? null) : null,
    );
    return 1;
  };
  lua_pushjsfunction(L, indexFn);
  lua_setfield(L, -2, to_luastring('__index'));
  lua_setmetatable(L, -2);
}

function sanitizeOffsetValue(value: Partial<BeatorajaLuaOffsetValue>): BeatorajaLuaOffsetValue {
  const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  return {
    x: num(value.x, 0),
    y: num(value.y, 0),
    w: num(value.w, 0),
    h: num(value.h, 0),
    r: num(value.r, 0),
    a: num(value.a, 0),
  };
}

function popLuaValue(L: lua_State, owner: LuaRuntimeOwner): LuaValue {
  if (lua_type(L, -1) === LUA_TNIL) {
    lua_pop(L, 1);
    return null;
  }
  const value = readLuaValueAt(L, -1, owner);
  lua_pop(L, 1);
  return value;
}

/** How deep a table may lie within others. A skin has some ten levels, and beatoraja reads no further than those. */
const MAX_TABLE_DEPTH = 64;

/** The tables a read has met, each read once: those it is in hold `null`, so that a table within itself ends. */
interface LuaTableRead {
  readonly tables: Map<object, LuaValue>;
  readonly depth: number;
}

function readLuaValueAt(L: lua_State, idx: number, owner: LuaRuntimeOwner, within?: LuaTableRead): LuaValue {
  const t = lua_type(L, idx);
  switch (t) {
    case LUA_TNIL:
      return null;
    case LUA_TBOOLEAN:
      return lua_toboolean(L, idx);
    case LUA_TNUMBER:
      // Both integer and float Lua numbers fit in JS Number for the magnitudes skin authors use.
      return lua_tonumber(L, idx);
    case LUA_TSTRING:
      return lua_tojsstring(L, idx);
    case LUA_TTABLE:
      return readLuaTableOnce(L, idx, owner, within);
    case LUA_TFUNCTION:
      lua_pushvalue(L, idx);
      return owner.makeFunction(luaL_ref(L, LUA_REGISTRYINDEX));
    default:
      return null;
  }
}

function readLuaTableOnce(L: lua_State, idx: number, owner: LuaRuntimeOwner, within?: LuaTableRead): LuaValue {
  const table = lua_topointer(L, idx)!;
  const known = within?.tables.get(table);
  if (known !== undefined) return known;
  const depth = (within?.depth ?? 0) + 1;
  // Each level keeps a key and a value on the stack, beside those the entries take.
  if (depth > MAX_TABLE_DEPTH || !lua_checkstack(L, 8)) return null;
  const tables = within?.tables ?? new Map<object, LuaValue>();
  tables.set(table, null);
  const value = readLuaTableAt(L, idx, owner, { tables, depth });
  tables.set(table, value);
  return value;
}

function readLuaTableAt(
  L: lua_State,
  idx: number,
  owner: LuaRuntimeOwner,
  read: LuaTableRead,
): LuaValue[] | { [key: string]: LuaValue } {
  // Decide array vs record. A table is an array iff every key is a positive integer and they form a contiguous
  // [1..N] sequence with N == #t.
  const arrayLen = lua_rawlen(L, idx);
  if (arrayLen > 0 && tableHasOnlyArrayKeys(L, idx, arrayLen)) {
    const arr: LuaValue[] = Array.from<LuaValue>({ length: arrayLen });
    for (let i = 1; i <= arrayLen; i += 1) {
      lua_rawgeti(L, idx, i);
      arr[i - 1] = readLuaValueAt(L, -1, owner, read);
      lua_pop(L, 1);
    }
    return arr;
  }

  const obj: { [key: string]: LuaValue } = {};
  let entries = 0;
  const absIdx = absoluteIndex(L, idx);
  lua_pushnil(L);
  while (lua_next(L, absIdx) !== 0) {
    entries += 1;
    const keyType = lua_type(L, -2);
    let key: string | undefined;
    if (keyType === LUA_TSTRING) {
      key = lua_tojsstring(L, -2);
    } else if (keyType === LUA_TNUMBER) {
      key = String(lua_tonumber(L, -2));
    }
    if (key !== undefined) {
      obj[key] = readLuaValueAt(L, -1, owner, read);
    }
    lua_pop(L, 1); // pop value, keep key for next iteration
  }
  // An empty Lua table (`{}`) is ambiguous — it could be an empty array or an empty record. The
  // reference theme overwhelmingly uses the array reading: `filepath = {}`, `property = {}`,
  // `image = {}` etc. all expect array semantics downstream (`for _, v in ipairs(...)`, JS-side
  // `Array.isArray()` / `for..of` iteration). Returning `{}` here forces every consumer to
  // double-check `Array.isArray(...)` before iterating, which we frequently miss — and the
  // gdbg_bms_package_2022 decide skin trips this exact bug (`filepath = {}` → JS `{}` → consumers
  // try to spread / iterate it → TypeError). Default empty tables to `[]` so the common case
  // works; record-typed tables always populate at least one entry, so this only changes the
  // ambiguous case.
  if (entries === 0) return [];
  return obj;
}

function tableHasOnlyArrayKeys(L: lua_State, idx: number, expectedLen: number): boolean {
  const absIdx = absoluteIndex(L, idx);
  let count = 0;
  lua_pushnil(L);
  while (lua_next(L, absIdx) !== 0) {
    count += 1;
    const keyType = lua_type(L, -2);
    if (keyType !== LUA_TNUMBER || !lua_isinteger(L, -2)) {
      lua_pop(L, 2);
      return false;
    }
    const key = lua_tonumber(L, -2);
    if (key < 1 || key > expectedLen || !Number.isInteger(key)) {
      lua_pop(L, 2);
      return false;
    }
    lua_pop(L, 1);
  }
  return count === expectedLen;
}

function absoluteIndex(L: lua_State, relIdx: number): number {
  if (relIdx > 0 || relIdx <= LUA_REGISTRYINDEX) return relIdx;
  return lua_gettop(L) + relIdx + 1;
}

function errorResultFromTop(L: lua_State): BeatorajaLuaEvaluationResult {
  const message = lua_tojsstring(L, -1);
  lua_pop(L, 1);
  return { ok: false, error: { message } };
}

export function describeBeatorajaLuaError(error: BeatorajaLuaEvaluationError): string {
  return error.message;
}
