// The keyboard and the pointer as a beatoraja Lua skin reads them: `main_state.key_pressed` and its kind
// (`MainStatePropertyLuaApiExporter`), and libGDX's `Gdx` and `Input` that older skins bind through `luajava`
// (`LegacySkinLuaApi`). The host passes plain values; nothing here listens to anything.

import fengariWeb from 'fengari-web';
import type { lua_State, LuaCFunction } from 'fengari-web';
import { gdxKeyField, gdxKeyOfName } from './gdx-keys.ts';
import type { BeatorajaLuaRuntimeContext } from './lua.ts';
import { pushLuaNumber } from './lua-values.ts';

const { lua, to_luastring } = fengariWeb;
const {
  LUA_TNUMBER,
  LUA_TSTRING,
  lua_createtable,
  lua_gettop,
  lua_pushboolean,
  lua_pushinteger,
  lua_pushjsfunction,
  lua_pushnil,
  lua_setfield,
  lua_setmetatable,
  lua_tojsstring,
  lua_tonumber,
  lua_type,
} = lua;

/** The keyboard and the pointer in one frame. Keys are libGDX's codes ({@link gdxKeyOfCode}), buttons its 0 to 4. */
export interface BeatorajaLuaInput {
  readonly keys: ReadonlySet<number>;
  /** The keys that went down since the last frame. */
  readonly pressedKeys: ReadonlySet<number>;
  /** Left, right, middle, back and forward. */
  readonly buttons: ReadonlySet<number>;
  /** The buttons that went down since the last frame. */
  readonly pressedButtons: ReadonlySet<number>;
  /** The pointer on the skin's canvas, from its bottom left corner. */
  readonly mouseX: number;
  readonly mouseY: number;
  /** The pointer on the screen in pixels, from the top left corner, and how far it went since the last frame. */
  readonly screenX: number;
  readonly screenY: number;
  readonly deltaX: number;
  readonly deltaY: number;
}

type Runtime = { readonly context: BeatorajaLuaRuntimeContext | undefined };

const LAST_KEY = 255;
const LAST_BUTTON = 4;
/** `Input.Keys.ANY_KEY`. */
const ANY_KEY = -1;

/** Defines the input functions of `main_state` on the table on top of the stack. */
export function defineLuaInput(L: lua_State, runtime: Runtime): void {
  const input = (): BeatorajaLuaInput | undefined => runtime.context?.input?.();
  const defineBoolean = (name: string, read: (state: lua_State) => boolean | undefined): void =>
    define(L, name, (state) => pushBoolean(state, read(state)));

  defineBoolean('key_pressed', (state) => input()?.keys.has(keyArgument(state)));
  defineBoolean('key_just_pressed', (state) => input()?.pressedKeys.has(keyArgument(state)));
  defineBoolean('mouse_pressed', (state) => input()?.buttons.has(indexArgument(state, LAST_BUTTON)));
  defineBoolean('mouse_just_pressed', (state) => input()?.pressedButtons.has(indexArgument(state, LAST_BUTTON)));
  defineBoolean('input_pressed', (state) => {
    const index = indexArgument(state, LAST_KEY);
    return index !== NO_INDEX && runtime.context?.inputPressed?.(index);
  });
  define(L, 'mouse_x', (state) => pushNumber(state, input()?.mouseX));
  define(L, 'mouse_y', (state) => pushNumber(state, input()?.mouseY));
}

/** Pushes what `luajava.bindClass` returns for a class of libGDX, or returns `false` for one no skin may use. */
export function pushGdxClass(L: lua_State, className: string, runtime: Runtime): boolean {
  switch (className) {
    case 'com.badlogic.gdx.Gdx':
      pushGdx(L, runtime);
      return true;
    case 'com.badlogic.gdx.Input':
      pushInputClass(L);
      return true;
    case 'com.badlogic.gdx.controllers.Controllers':
      // A skin gets no controller: the list is empty.
      lua_createtable(L, 0, 1);
      define(L, 'getControllers', (state) => {
        lua_createtable(state, 0, 2);
        lua_pushinteger(state, 0);
        lua_setfield(state, -2, to_luastring('size'));
        define(state, 'first', (at) => {
          lua_pushnil(at);
          return 1;
        });
        return 1;
      });
      return true;
    default:
      return false;
  }
}

function pushGdx(L: lua_State, runtime: Runtime): void {
  const input = (): BeatorajaLuaInput | undefined => runtime.context?.input?.();
  const size = (): { readonly width: number; readonly height: number } | undefined => runtime.context?.screenSize?.();
  // The methods come with the table before them (`input:isKeyPressed(19)`) or without it, so the last argument counts.
  const last = (state: lua_State): number => {
    const value = lua_tonumber(state, lua_gettop(state));
    return typeof value === 'number' ? Math.trunc(value) : Number.NaN;
  };
  lua_createtable(L, 0, 2);
  lua_createtable(L, 0, 2);
  define(L, 'getWidth', (state) => pushNumber(state, size()?.width));
  define(L, 'getHeight', (state) => pushNumber(state, size()?.height));
  lua_setfield(L, -2, to_luastring('graphics'));
  lua_createtable(L, 0, 7);
  define(L, 'isKeyPressed', (state) => {
    const key = last(state);
    const keys = input()?.keys;
    return pushBoolean(state, key === ANY_KEY ? (keys?.size ?? 0) > 0 : keys?.has(key));
  });
  define(L, 'isKeyJustPressed', (state) => pushBoolean(state, input()?.pressedKeys.has(last(state))));
  define(L, 'isButtonPressed', (state) => pushBoolean(state, input()?.buttons.has(last(state))));
  define(L, 'getX', (state) => pushNumber(state, input()?.screenX));
  define(L, 'getY', (state) => pushNumber(state, input()?.screenY));
  define(L, 'getDeltaX', (state) => pushNumber(state, input()?.deltaX));
  define(L, 'getDeltaY', (state) => pushNumber(state, input()?.deltaY));
  lua_setfield(L, -2, to_luastring('input'));
}

function pushInputClass(L: lua_State): void {
  lua_createtable(L, 0, 2);
  lua_createtable(L, 0, 0);
  lua_createtable(L, 0, 1);
  define(L, '__index', (state) => {
    const code = lua_type(state, 2) === LUA_TSTRING ? gdxKeyField(lua_tojsstring(state, 2)) : undefined;
    if (code === undefined) lua_pushnil(state);
    else lua_pushinteger(state, code);
    return 1;
  });
  lua_setmetatable(L, -2);
  lua_setfield(L, -2, to_luastring('Keys'));
  lua_createtable(L, 0, LAST_BUTTON + 1);
  for (const [index, name] of ['LEFT', 'RIGHT', 'MIDDLE', 'BACK', 'FORWARD'].entries()) {
    lua_pushinteger(L, index);
    lua_setfield(L, -2, to_luastring(name));
  }
  lua_setfield(L, -2, to_luastring('Buttons'));
}

/** What {@link indexArgument} gives for an argument that is no index; no set has it. */
const NO_INDEX = -2;

/** The first argument as a whole number from 0 to `last`. */
function indexArgument(state: lua_State, last: number): number {
  const type = lua_type(state, 1);
  if (type !== LUA_TNUMBER && type !== LUA_TSTRING) return NO_INDEX;
  // LuaJ takes a numeric string for a number.
  const value = type === LUA_TNUMBER ? lua_tonumber(state, 1) : numericText(lua_tojsstring(state, 1));
  return Number.isInteger(value) && value >= 0 && value <= last ? value : NO_INDEX;
}

/** The first argument as a key: its code, or its name. */
function keyArgument(state: lua_State): number {
  if (lua_type(state, 1) === LUA_TSTRING) {
    const name = lua_tojsstring(state, 1);
    if (Number.isNaN(numericText(name))) return gdxKeyOfName(name) ?? NO_INDEX;
  }
  return indexArgument(state, LAST_KEY);
}

function numericText(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

function define(L: lua_State, name: string, fn: LuaCFunction): void {
  lua_pushjsfunction(L, fn);
  lua_setfield(L, -2, to_luastring(name));
}

function pushBoolean(state: lua_State, value: boolean | undefined): number {
  lua_pushboolean(state, value === true ? 1 : 0);
  return 1;
}

function pushNumber(state: lua_State, value: number | undefined): number {
  pushLuaNumber(state, value !== undefined && Number.isFinite(value) ? value : 0);
  return 1;
}
