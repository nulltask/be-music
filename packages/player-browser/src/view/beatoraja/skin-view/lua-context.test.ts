import {
  BEATORAJA_LUA_TIMER_OFF_VALUE,
  evaluateBeatorajaLuaBoolean,
  evaluateBeatorajaLuaSkin,
  isBeatorajaLuaFunctionValue,
} from '@be-music/skin-beatoraja';
import { describe, expect, test } from 'vite-plus/test';
import type { BeatorajaRenderContext } from '../../../skin/beatoraja/render.ts';
import { BeatorajaSkinLuaContext } from './lua-context.ts';

function setup() {
  let index = 2;
  const context = new BeatorajaSkinLuaContext({
    skin: { type: 0, w: 1280, h: 720 },
    textures: {} as never,
    resolveRefValue: (id) => (id === 308 ? index : 0),
    resolveNumberValue: () => 99,
  });
  const frame: BeatorajaRenderContext = {
    activeOps: new Set(),
    nowMs: 1234.5,
    getTimerStart: (id) => (id === 41 ? 1000 : undefined),
  };
  const lua = context.buildLuaRuntimeContext(frame);
  return {
    context,
    frame,
    lua,
    setIndex: (value: number) => {
      index = value;
    },
  };
}

describe('skin Lua option indices and custom timers', () => {
  test('reads image indices, independently of number properties and without caching across frames', () => {
    const { lua, setIndex } = setup();
    expect(lua.eventIndex?.(308)).toBe(2);
    expect(lua.number?.(308)).toBe(99);
    setIndex(1);
    expect(lua.eventIndex?.(308)).toBe(1);
    expect(lua.eventIndex?.(999999)).toBe(0);
  });

  test('starts, changes and stops both boundary custom timers in microseconds', () => {
    const { lua } = setup();
    for (const id of [10000, 19999]) {
      expect(lua.timer?.(id)).toBe(BEATORAJA_LUA_TIMER_OFF_VALUE);
      expect(lua.setTimer?.(id, 1234567)).toBe(true);
      expect(lua.timer?.(id)).toBe(1234567);
      expect(lua.setTimer?.(id, 7654321)).toBe(true);
      expect(lua.timer?.(id)).toBe(7654321);
      expect(lua.setTimer?.(id, BEATORAJA_LUA_TIMER_OFF_VALUE)).toBe(true);
      expect(lua.timer?.(id)).toBe(BEATORAJA_LUA_TIMER_OFF_VALUE);
    }
    expect(lua.setTimer?.(10000, 0)).toBe(true);
    expect(lua.timer?.(10000)).toBe(0);
    expect(lua.setTimer?.(10000, 1234567.9)).toBe(true);
    expect(lua.timer?.(10000)).toBe(1234567);
    expect(lua.time?.()).toBe(1234500);
    expect(lua.timer?.(41)).toBe(1000000);
  });

  test('rejects protected IDs, invalid IDs and non-finite starts without changing system timers', () => {
    const { lua } = setup();
    for (const id of [-1, 0, 41, 9999, 20000, 10000.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(lua.setTimer?.(id, 1000)).toBe(false);
    }
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1e30, -1e30]) {
      expect(lua.setTimer?.(10000, value)).toBe(false);
    }
    expect(lua.timer?.(41)).toBe(1000000);
    expect(lua.timer?.(10000)).toBe(BEATORAJA_LUA_TIMER_OFF_VALUE);
  });

  test('retains custom animation state across frames but isolates skin instances', () => {
    const { context, frame, lua } = setup();
    expect(lua.setTimer?.(10000, 1234500)).toBe(true);
    const next = context.buildLuaRuntimeContext({ ...frame, nowMs: 2000 });
    expect(next).toBe(lua);
    expect(next.timer?.(10000)).toBe(1234500);
    expect(setup().lua.timer?.(10000)).toBe(BEATORAJA_LUA_TIMER_OFF_VALUE);
  });

  test('a real Lua closure sees a write immediately through timer and elapsed-time arithmetic', () => {
    const { lua } = setup();
    const parsed = evaluateBeatorajaLuaSkin({
      entry: new TextEncoder().encode(`local m = require('main_state'); return function()
        if m.event_index(308) ~= 2 then return false end
        m.set_timer(10000, m.time() - 500000)
        return m.timer(10000) == 734500 and m.time() - m.timer(10000) == 500000
      end`),
      modules: [],
      skinConfig: {},
    });
    if (!parsed.ok || !isBeatorajaLuaFunctionValue(parsed.value)) throw new Error('Expected Lua closure');
    expect(evaluateBeatorajaLuaBoolean(parsed.value, lua)).toBe(true);
  });
});

describe('what `main_state` reads of the screen', () => {
  const NUMBERS: Readonly<Record<number, number>> = {
    71: 80,
    110: 5,
    111: 4,
    112: 3,
    113: 2,
    114: 1,
    150: 150,
    420: 6,
  };
  const frame: BeatorajaRenderContext = { activeOps: new Set(), nowMs: 0, getTimerStart: () => undefined };
  const contextOf = (options: Partial<ConstructorParameters<typeof BeatorajaSkinLuaContext>[0]> = {}) => {
    const exec: [number, readonly number[]][] = [];
    const context = new BeatorajaSkinLuaContext(
      {
        skin: { type: 0, w: 1920, h: 1080 },
        textures: {} as never,
        resolveNumberValue: (id) => NUMBERS[id],
        ...options,
      },
      (id, args) => exec.push([id, args]),
    );
    return { context, lua: context.buildLuaRuntimeContext(frame), exec };
  };

  test('reads a hidden image index as `Integer.MIN_VALUE`, and runs custom events', () => {
    const { lua, exec } = contextOf({ resolveRefValue: () => -1 });
    expect(lua.eventIndex?.(370)).toBe(-2_147_483_648);
    // One of bmz-player's reads 0, as there.
    expect(lua.eventIndex?.(1987)).toBe(0);
    expect(lua.eventExec?.(1000, [2])).toBe(true);
    expect(exec).toEqual([[1000, [2]]]);
  });

  test("looks a float up among the floats, then a graph's and a slider's rates", () => {
    const { lua } = contextOf({
      resolveFloatValue: (id) => (id === 1 ? 0.1 : undefined),
      resolveGraphValue: (id) => (id <= 2 ? 0.2 : undefined),
      resolveSliderValue: () => 0.3,
    });
    expect([1, 2, 3].map((id) => lua.floatNumber?.(id))).toEqual([0.1, 0.2, 0.3]);
  });

  test('reads the judgment counts, the record, the volumes, START and SELECT and the window', () => {
    const { lua } = contextOf({
      resolveBestRecord: () => ({ clear: 6, missCount: 12, playCount: 3 }),
      resolveHeldButtons: () => ({ start: true, select: false }),
      resolveSliderValue: (id) => ({ 17: 1, 18: 0.5, 19: 0.25 })[id],
      screenSize: () => ({ width: 640, height: 360 }),
    });
    expect([0, 1, 2, 3, 4, 5, 6].map((judge) => lua.judge?.(judge))).toEqual([5, 4, 3, 2, 1, 6, undefined]);
    expect([lua.clearBest?.(), lua.minBPBest?.(), lua.maxComboBest?.(), lua.playCount?.()]).toEqual([
      6,
      12,
      undefined,
      3,
    ]);
    expect([lua.volumeSys?.(), lua.volumeKey?.(), lua.volumeBg?.()]).toEqual([1, 0.5, 0.25]);
    expect([lua.startPressed?.(), lua.selectPressed?.()]).toEqual([true, false]);
    expect(lua.screenSize?.()).toEqual({ width: 640, height: 360 });
    // Without a window, the skin's own canvas.
    expect(contextOf().lua.screenSize?.()).toEqual({ width: 1920, height: 1080 });
  });

  test("reads the frame's keyboard and pointer, and the inputs the play holds", () => {
    const { lua } = contextOf({ resolveInputHeld: (index) => index === 7 });
    expect([lua.inputPressed?.(7), lua.inputPressed?.(0)]).toEqual([true, false]);
    expect(lua.input?.()).toBeUndefined();
    const { context, frame } = setup();
    const input = { keys: new Set([19]) } as unknown as NonNullable<BeatorajaRenderContext['input']>;
    expect(context.buildLuaRuntimeContext({ ...frame, input }).input?.()).toBe(input);
  });
});

describe("the player's volumes", () => {
  test('are read as the slider rates 17 to 19 and set through the host', () => {
    const set: [number, number][] = [];
    const context = new BeatorajaSkinLuaContext({
      resolveSliderValue: (id) => ({ 17: 0.8, 18: 0.6, 19: 0.4 })[id],
      onSetRate: (id, value) => set.push([id, value]),
    });
    const lua = context.buildLuaRuntimeContext({ activeOps: new Set(), nowMs: 0, getTimerStart: () => undefined });
    expect([lua.volumeSys?.(), lua.volumeKey?.(), lua.volumeBg?.()]).toEqual([0.8, 0.6, 0.4]);
    expect(lua.setVolumeSys?.(0.5)).toBe(true);
    lua.setVolumeKey?.(0.25);
    lua.setVolumeBg?.(0);
    expect(set).toEqual([
      [17, 0.5],
      [18, 0.25],
      [19, 0],
    ]);
  });

  test('stay as they are where the host takes none', () => {
    const lua = setup().lua;
    expect(lua.setVolumeSys?.(0.5)).toBe(false);
  });
});

describe('what a skin function returns as a property', () => {
  test('reads as LuaJ converts it to the type of the property', () => {
    const { context, lua } = setup();
    const valueOf = (body: string) => {
      const result = evaluateBeatorajaLuaSkin({
        entry: new TextEncoder().encode(`return { fn = function() ${body} end }`),
        modules: [],
      });
      const fn = result.ok ? (result.value as { fn: unknown }).fn : undefined;
      if (!isBeatorajaLuaFunctionValue(fn)) throw new Error('expected a function');
      const values = [context.resolveIntegerProperty(fn, lua), context.resolveFloatProperty(fn, lua)];
      fn.dispose();
      return values;
    };
    expect(valueOf('return 12.7')).toEqual([12, 12.7]);
    expect(valueOf('return -12.7')).toEqual([-12, -12.7]);
    expect(valueOf('return "48"')).toEqual([48, 48]);
    expect(valueOf('return nil')).toEqual([0, 0]);
    expect(valueOf('error("x")')).toEqual([0, 0]);
    // A rate of nothing: a whole number of it is 0, and a rate hides.
    expect(valueOf('return 0 / 0')).toEqual([0, Number.NaN]);
    // `Integer.MIN_VALUE` hides a number.
    expect(valueOf('return -2147483648')).toEqual([undefined, -2147483648]);
  });
});
