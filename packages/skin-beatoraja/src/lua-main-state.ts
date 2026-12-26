// The `main_state` table a beatoraja Lua skin sees (`MainStatePropertyLuaApiExporter.java` and the audio, file, HTTP
// and runtime exporters beside it), over the host's `BeatorajaLuaRuntimeContext`.
//
// Every function beatoraja 0.9 defines exists here, so a skin that calls one never fails on a nil value. Those that
// would leave the sandbox do nothing: there is no network, no browser navigation, and no host file. The ones that
// describe an audio effect Be-Music does not have answer as beatoraja does when its audio driver lacks it.

import fengariWeb from 'fengari-web';
import type { lua_State, LuaCFunction } from 'fengari-web';
import type { BeatorajaLuaOffsetValue, BeatorajaLuaRuntimeContext } from './lua.ts';
import {
  BEATORAJA_LUA_NUMBER_UNSET,
  BEATORAJA_LUA_TIMER_OFF_VALUE,
  pushJSValueAsLua,
  pushLuaNumber,
} from './lua-values.ts';
import { MAIN_STATE_LUA_SOURCE } from './lua-util-modules.ts';
import { beatorajaPropertyId, isBeatorajaNumberId } from './property-names.ts';

const { lauxlib, lua, to_luastring } = fengariWeb;
const {
  LUA_OK,
  LUA_TNUMBER,
  LUA_TSTRING,
  lua_call,
  lua_createtable,
  lua_gettop,
  lua_pushboolean,
  lua_pushjsfunction,
  lua_pushnil,
  lua_pushnumber,
  lua_pushstring,
  lua_pushvalue,
  lua_setfield,
  lua_tojsstring,
  lua_tonumber,
  lua_type,
} = lua;
const { luaL_loadbufferx } = lauxlib;

const ZERO_OFFSET: Readonly<BeatorajaLuaOffsetValue> = Object.freeze({ x: 0, y: 0, w: 0, h: 0, r: 0, a: 0 });

/** MASTER equalizer bands (LR2's EQ#0 to EQ#6). */
const EQUALIZER_BANDS = 7;
/** Audio effect slots (LR2's FX#0 to FX#2). */
const EFFECT_SLOTS = 3;

type Context = BeatorajaLuaRuntimeContext;

/** Pushes `main_state`. `runtime.context` is read on each call, so one table serves every frame. */
export function pushBeatorajaMainState(
  L: lua_State,
  runtime: { readonly context: Context | undefined },
  exposed: boolean,
): void {
  // The header pass has no state to read; a skin checks for that by the functions being absent.
  if (!exposed) {
    lua_createtable(L, 0, 0);
    return;
  }
  lua_createtable(L, 0, 128);
  const context = (): Context => runtime.context ?? {};

  const define = (key: string, fn: LuaCFunction): void => {
    lua_pushjsfunction(L, fn);
    lua_setfield(L, -2, to_luastring(key));
  };
  const defineNumber = (key: string, read: (state: lua_State) => number | undefined): void =>
    define(key, (state) => {
      pushLuaNumber(state, finiteOrZero(read(state)));
      return 1;
    });
  /** A number that is nil while it has no value. */
  const defineOptional = (key: string, read: (state: lua_State) => number | undefined): void =>
    define(key, (state) => {
      const value = read(state);
      if (value === undefined) lua_pushnil(state);
      else pushLuaNumber(state, finiteOrZero(value));
      return 1;
    });
  const defineBoolean = (key: string, read: (state: lua_State) => boolean | undefined): void =>
    define(key, (state) => {
      lua_pushboolean(state, read(state) === true ? 1 : 0);
      return 1;
    });
  /** A command: true unless the host refused it. */
  const defineCommand = (key: string, run: (state: lua_State) => boolean | undefined): void =>
    defineBoolean(key, (state) => run(state) !== false);

  // Properties, by id or by name.
  defineBoolean('option', (state) => readOption(context(), propertyArgument(state)));
  defineNumber('number', (state) => readNumber(context(), numberId(propertyArgument(state), 'number')));
  defineNumber('float_number', (state) => {
    const id = numberId(propertyArgument(state), 'float');
    return id === undefined ? 0 : context().floatNumber?.(id);
  });
  define('text', (state) => {
    const id = numberId(propertyArgument(state), 'text');
    lua_pushstring(state, to_luastring((id === undefined ? undefined : context().text?.(id)) ?? ''));
    return 1;
  });
  defineNumber('event_index', (state) => context().eventIndex?.(integerArgument(state, 1)));
  define('offset', (state) => {
    const offset = context().offset?.(integerArgument(state, 1));
    const value: Record<string, number> = {};
    for (const key of ['x', 'y', 'w', 'h', 'r', 'a'] as const)
      value[key] = finiteOrZero(offset?.[key] ?? ZERO_OFFSET[key]);
    pushJSValueAsLua(state, value);
    return 1;
  });

  // Timers. Microseconds outgrow Fengari's integers, so these stay floats.
  const defineMicros = (key: string, read: (state: lua_State) => number | undefined, fallback: number): void =>
    define(key, (state) => {
      lua_pushnumber(state, read(state) ?? fallback);
      return 1;
    });
  defineMicros('timer', (state) => context().timer?.(integerArgument(state, 1)), BEATORAJA_LUA_TIMER_OFF_VALUE);
  defineMicros('time', () => context().time?.(), 0);
  lua_pushnumber(L, BEATORAJA_LUA_TIMER_OFF_VALUE);
  lua_setfield(L, -2, to_luastring('timer_off_value'));
  defineCommand('set_timer', (state) => context().setTimer?.(integerArgument(state, 1), lua_tonumber(state, 2)));
  defineCommand('event_exec', (state) => {
    const args: number[] = [];
    for (let i = 2; i <= lua_gettop(state); i += 1) args.push(integerArgument(state, i));
    return context().eventExec?.(integerArgument(state, 1), args);
  });

  // The score.
  defineNumber('rate', () => context().rate?.());
  defineNumber('exscore', () => context().exscore?.());
  defineNumber('rate_best', () => context().rateBest?.());
  defineNumber('exscore_best', () => context().exscoreBest?.());
  defineOptional('rate_rival', () => context().rateRival?.());
  defineOptional('exscore_rival', () => context().exscoreRival?.());
  defineOptional('clear_best', () => context().clearBest?.());
  defineOptional('minbp_best', () => context().minBPBest?.());
  defineOptional('maxcombo_best', () => context().maxComboBest?.());
  defineOptional('playcount', () => context().playCount?.());
  defineOptional('clearcount', () => context().clearCount?.());
  defineNumber('judge', (state) => context().judge?.(integerArgument(state, 1)));
  defineNumber('gauge', () => context().gauge?.());
  defineNumber('gauge_type', () => context().gaugeType?.());

  // Volumes.
  defineNumber('volume_sys', () => context().volumeSys?.());
  defineNumber('volume_key', () => context().volumeKey?.());
  defineNumber('volume_bg', () => context().volumeBg?.());
  defineCommand('set_volume_sys', (state) => context().setVolumeSys?.(lua_tonumber(state, 1)));
  defineCommand('set_volume_key', (state) => context().setVolumeKey?.(lua_tonumber(state, 1)));
  defineCommand('set_volume_bg', (state) => context().setVolumeBg?.(lua_tonumber(state, 1)));

  // Input. Be-Music hands a skin the START and SELECT buttons; the keyboard and the pointer read as untouched.
  defineBoolean('start_pressed', () => context().startPressed?.());
  defineBoolean('select_pressed', () => context().selectPressed?.());
  for (const key of ['key_pressed', 'key_just_pressed', 'input_pressed', 'mouse_pressed', 'mouse_just_pressed']) {
    defineBoolean(key, () => false);
  }
  defineNumber('mouse_x', () => 0);
  defineNumber('mouse_y', () => 0);
  defineNumber('screen_width', () => context().screenSize?.().width);
  defineNumber('screen_height', () => context().screenSize?.().height);

  // Audio. An empty path never reaches the host.
  const definePlay = (key: string, play: (path: string, volume: number) => boolean | undefined): void =>
    defineBoolean(key, (state) => {
      const path = stringArgument(state, 1);
      return path === ''
        ? false
        : play(path, lua_type(state, 2) === LUA_TNUMBER ? finiteOr(lua_tonumber(state, 2), 1) : 1);
    });
  definePlay('audio_play', (path, volume) => context().audioPlay?.(path, volume));
  definePlay('audio_loop', (path, volume) => context().audioLoop?.(path, volume));
  definePlay('audio_stop', (path) => context().audioStop?.(path));
  // beatoraja preloads by playing at no volume, and frees the sound on dispose. The host loads and frees on its own.
  definePlay('audio_preload', () => true);
  definePlay('audio_dispose', (path) => context().audioStop?.(path));

  // The MASTER equalizer and the audio effects: not supported, off, and flat.
  for (const key of ['equalizer_supported', 'equalizer_enabled', 'effect_supported', 'effect_enabled']) {
    defineBoolean(key, () => false);
  }
  defineNumber('equalizer_bands', () => EQUALIZER_BANDS);
  defineNumber('equalizer_gain', () => 0);
  defineOptional('equalizer_frequency', () => undefined);
  defineNumber('effect_slots', () => EFFECT_SLOTS);
  const effectValue = (state: lua_State): number | undefined => {
    const slot = integerArgument(state, 1);
    return slot >= 0 && slot < EFFECT_SLOTS ? 0 : undefined;
  };
  for (const key of ['effect_type', 'effect_target', 'effect_param']) defineOptional(key, effectValue);
  for (const key of [
    'set_equalizer_enabled',
    'set_equalizer_gain',
    'reset_equalizer',
    'set_effect_enabled',
    'set_effect_type',
    'set_effect_target',
    'set_effect_param',
  ]) {
    defineBoolean(key, () => false);
  }

  // The network and the browser: refused, the way beatoraja refuses them with HTTP turned off.
  defineBoolean('open_url', () => false);
  defineBoolean('http_cancel', () => false);
  for (const key of ['http_get', 'http_get_lines', 'http_get_async']) {
    define(key, (state) => {
      lua_pushnil(state);
      lua_pushstring(state, to_luastring('HTTP disabled'));
      return 2;
    });
  }
  define('http_poll', (state) => {
    pushJSValueAsLua(state, { status: 'failed', status_code: 0, error: 'HTTP disabled', lines: [] });
    return 1;
  });

  // The functions made of the ones above, with `main_state` itself as their argument.
  const source = to_luastring(MAIN_STATE_LUA_SOURCE);
  if (luaL_loadbufferx(L, source, source.length, to_luastring('@main_state'), to_luastring('t')) !== LUA_OK) {
    throw new Error(lua_tojsstring(L, -1));
  }
  lua_pushvalue(L, -2);
  lua_call(L, 1, 0);
}

/** The first argument as a property reference: an id, a name, or neither. */
function propertyArgument(state: lua_State): number | string | undefined {
  switch (lua_type(state, 1)) {
    case LUA_TNUMBER:
      return Math.trunc(finiteOrZero(lua_tonumber(state, 1)));
    case LUA_TSTRING: {
      // LuaJ takes a numeric string for a number.
      const text = lua_tojsstring(state, 1);
      const value = text.trim() === '' ? Number.NaN : Number(text);
      return Number.isFinite(value) ? Math.trunc(value) : text;
    }
    default:
      return undefined;
  }
}

function numberId(property: number | string | undefined, kind: 'number' | 'float' | 'text'): number | undefined {
  return typeof property === 'string' ? beatorajaPropertyId(kind, property) : property;
}

/** `BooleanPropertyFactory.getBooleanProperty`: a negative id, or a name behind `!`, is the op's negation. */
function readOption(context: Context, property: number | string | undefined): boolean {
  if (context.option === undefined || property === undefined) return false;
  if (typeof property === 'number') {
    return property < 0 ? !context.option(-property) : context.option(property);
  }
  if (property.startsWith('!')) {
    const id = beatorajaPropertyId('option', property.slice(1));
    return id !== undefined && !context.option(id);
  }
  const id = beatorajaPropertyId('option', property);
  return id !== undefined && context.option(id);
}

/** A number without a value now is `Integer.MIN_VALUE`, which skins test for; an id beatoraja lacks is 0. */
function readNumber(context: Context, id: number | undefined): number {
  if (id === undefined || context.number === undefined) return 0;
  return context.number(id) ?? (isBeatorajaNumberId(id) ? BEATORAJA_LUA_NUMBER_UNSET : 0);
}

function integerArgument(state: lua_State, index: number): number {
  return Math.trunc(finiteOrZero(lua_tonumber(state, index)));
}

function stringArgument(state: lua_State, index: number): string {
  return lua_type(state, index) === LUA_TSTRING ? lua_tojsstring(state, index) : '';
}

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

function finiteOrZero(value: number | undefined): number {
  return finiteOr(value, 0);
}
