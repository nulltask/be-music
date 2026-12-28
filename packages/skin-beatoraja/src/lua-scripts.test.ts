import { describe, expect, it } from 'vite-plus/test';
import { compileBeatorajaSkinScripts, type BeatorajaSkinScriptFormat } from './lua-scripts.ts';
import { isBeatorajaLuaFunctionValue, type BeatorajaLuaRuntimeContext } from './lua.ts';
import { loadBeatorajaSkin } from './skin.ts';
import type { BeatorajaSkin } from './types.ts';

/** Compiles with a stand-in that names the kind and the source of each script; `bad` does not compile. */
function compile(skin: object, format: BeatorajaSkinScriptFormat = 'json'): unknown {
  return compileBeatorajaSkinScripts(skin, format, (kind, source) =>
    source === 'bad' ? undefined : (`${kind}:${source}` as never),
  );
}

describe('compileBeatorajaSkinScripts', () => {
  it('reads the name of a property before a script', () => {
    expect(
      compile({
        value: [
          { id: 'a', value: 'score' },
          { id: 'b', value: 'number(71) * 2' },
        ],
        slider: [{ id: 'c', value: 'mastervolume', event: 'set_volume_sys(0.5)' }],
        text: [
          { id: 'd', value: 'title' },
          { id: 'e', value: '"a" .. "b"' },
        ],
      }),
    ).toEqual({
      value: [
        { id: 'a', value: 71 },
        { id: 'b', value: 'expression:number(71) * 2' },
      ],
      slider: [{ id: 'c', value: 17, event: 'statement:set_volume_sys(0.5)' }],
      text: [
        { id: 'd', value: 10 },
        { id: 'e', value: 'expression:"a" .. "b"' },
      ],
    });
  });

  it('reads the conditions of a destination', () => {
    expect(
      compile({
        destination: [
          { id: 'a', timer: 'timer(41)', draw: 'number(100) > 5', op: [901, 'option(1)', 'bad'] },
          { id: 'b', op: [901] },
        ],
      }),
    ).toEqual({
      destination: [
        { id: 'a', timer: 'timer:timer(41)', draw: 'expression:number(100) > 5', op: [901, 'expression:option(1)'] },
        { id: 'b', op: [901] },
      ],
    });
  });

  it('negates the name of an op behind a !', () => {
    const [plain, negated, twice] = ['autoplay_on', '!autoplay_on', '!!autoplay_on'].map(
      (draw) => (compile({ destination: [{ draw }] }) as { destination: [{ draw: number }] }).destination[0].draw,
    );
    expect(plain).toBe(33);
    expect(negated).toBe(-33);
    expect(twice).toBe(33);
    expect(compile({ destination: [{ draw: '!nothing' }] })).toEqual({
      destination: [{ draw: 'expression:!nothing' }],
    });
  });

  it('leaves out a property whose script does not compile', () => {
    expect(compile({ destination: [{ id: 'a', draw: 'bad' }] })).toEqual({ destination: [{ id: 'a' }] });
  });

  it('knows the names of events and an id in quotes in a Lua skin only', () => {
    const skin = { image: [{ act: 'bga', timer: '41' }], text: [{ event: '30' }], value: [{ value: '71' }] };
    expect(compile(skin, 'lua')).toEqual({
      image: [{ act: 72, timer: 41 }],
      text: [{ event: 'statement:30' }],
      value: [{ value: 71 }],
    });
    expect(compile(skin, 'json')).toEqual({
      image: [{ act: 'statement:bga', timer: 'timer:41' }],
      text: [{ event: 'statement:30' }],
      value: [{ value: 'expression:71' }],
    });
  });

  it('goes into the destinations of the note, the judge and the song list', () => {
    const at = { id: 'x', draw: 's' };
    const read = { id: 'x', draw: 'expression:s' };
    expect(
      compile({
        note: { id: 'n', group: [at], time: [at] },
        judge: [{ images: [at], numbers: [at] }],
        songlist: { center: 3, liston: [at], graph: at },
      }),
    ).toEqual({
      note: { id: 'n', group: [read], time: [read] },
      judge: [{ images: [read], numbers: [read] }],
      songlist: { center: 3, liston: [read], graph: read },
    });
  });

  it('goes into the parts of a condition', () => {
    const at = { id: 'x', draw: 's' };
    const read = { id: 'x', draw: 'expression:s' };
    expect(
      compile({
        destination: [{ if: 901, value: at, values: [at] }],
        songlist: [{ if: 901, value: { liston: [at] } }, { value: { liston: [at] } }],
      }),
    ).toEqual({
      destination: [{ if: 901, value: read, values: [read] }],
      songlist: [{ if: 901, value: { liston: [read] } }, { value: { liston: [read] } }],
    });
  });

  it('gives a skin without any back as it is, and leaves other texts alone', () => {
    const skin = { name: 'score', source: [{ id: 'score', path: 'score' }], destination: [{ id: 'score', op: [1] }] };
    expect(compile(skin)).toBe(skin);
  });
});

describe('the scripts of a skin', () => {
  const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
  const load = (path: string, source: string, runtimeContext?: BeatorajaLuaRuntimeContext): BeatorajaSkin => {
    const result = loadBeatorajaSkin({
      entryPath: path,
      files: new Map([[path, bytes(source)]]),
      skinConfig: { option: { Side: 901 }, customNumber: { Speed: 3 } },
      runtimeContext,
    });
    if (!result.ok || result.skin === undefined) throw new Error(result.ok ? 'no skin' : result.error.message);
    return result.skin;
  };
  const evaluate = (value: unknown, context?: BeatorajaLuaRuntimeContext, args?: readonly unknown[]): unknown => {
    if (!isBeatorajaLuaFunctionValue(value)) throw new Error(`no function: ${String(value)}`);
    return value.evaluate(context, args);
  };

  it('runs in a JSON skin with the functions of main_state as globals', () => {
    const skin = load(
      'Theme/play.json',
      `{ "type": 0, "property": [{ "name": "Side", "item": [{ "name": "1P", "op": 901 }] }],
        "value": [{ "id": "v", "value": "number(71) + skin_config.option.Side" }],
        "destination": [{ "id": "v", "draw": "option(1)", "timer": "timer_observe_boolean(function() return option(2) end)" }],
        "customEvents": [{ "id": 1000, "action": "set_timer(10001, 5)" }] }`,
    );
    const { value, destination, customEvents } = skin as unknown as Readonly<
      Record<string, ReadonlyArray<Record<string, unknown>>>
    >;
    expect(evaluate(value![0]!.value, { number: () => 9 })).toBe(910);
    expect(evaluate(destination![0]!.draw, { option: (id) => id === 1 })).toBe(true);
    const timer = destination![0]!.timer;
    expect(evaluate(timer, { option: () => true, time: () => 70 })).toBe(70);
    // The observer keeps its start: it is one function, not one made each frame.
    expect(evaluate(timer, { option: () => true, time: () => 90 })).toBe(70);
    const set: unknown[] = [];
    evaluate(customEvents![0]!.action, { setTimer: (...args) => set.push(args) > 0 });
    expect(set).toEqual([[10001, 5]]);
  });

  it('asks for the options of a JSON skin with scripts only', () => {
    const plain = (source: string): unknown => {
      const result = loadBeatorajaSkin({ entryPath: 'a.json', files: new Map([['a.json', bytes(source)]]) });
      return result.ok ? [result.needsOptions, result.skin?.value] : result.error;
    };
    expect(plain('{ "type": 0, "value": [{ "id": "v", "value": "score" }] }')).toEqual([
      undefined,
      [{ id: 'v', value: 71 }],
    ]);
    expect(plain('{ "type": 0, "value": [{ "id": "v", "value": "number(71)" }] }')).toEqual([
      true,
      [{ id: 'v', value: 'number(71)' }],
    ]);
  });

  it("runs in a Lua skin's own state", () => {
    const skin = load(
      'Theme/play.luaskin',
      `main_state = require("main_state")
      function double(id) return main_state.number(id) * 2 end
      return { type = 0, value = {
        { id = "a", value = "double(71)" }, { id = "b", value = "score" }, { id = "c", value = "return" },
      } }`,
    );
    const values = skin.value as unknown as ReadonlyArray<Record<string, unknown>>;
    expect(evaluate(values[0]!.value, { number: () => 21 })).toBe(42);
    expect(values[1]).toEqual({ id: 'b', value: 71 });
    expect(values[2]).toEqual({ id: 'c' });
  });

  it("reads bmz-player's conditions in a Lua skin, which has no global `number`", () => {
    const skin = load(
      'Theme/play.luaskin',
      `return { type = 0, destination = {
        { id = "a", draw = "number(19062) >= 0 && number(19061) < 0" }, { id = "b", op = { 19064, "option(1) && option(-2)" } },
      } }`,
    );
    const destinations = skin.destination as unknown as ReadonlyArray<Record<string, unknown>>;
    const bpm = (from: number, to: number) => ({ number: (id: number) => (id === 19062 ? from : to) });
    expect(evaluate(destinations[0]!.draw, bpm(120, -60))).toBe(true);
    expect(evaluate(destinations[0]!.draw, bpm(120, 180))).toBe(false);
    const op = destinations[1]!.op as readonly unknown[];
    expect(op[0]).toBe(19064);
    expect(evaluate(op[1], { option: (id) => id === 1 })).toBe(true);
  });

  it('reach nothing outside of the sandbox and end', () => {
    const skin = load(
      'Theme/play.json',
      `{ "type": 0, "value": [
        { "id": "a", "value": "os.getenv(\\"HOME\\") == nil and io.open(\\"/etc/passwd\\") == nil and js == nil and 1 or 0" }
      ] }`,
    );
    expect(evaluate((skin.value as unknown as ReadonlyArray<Record<string, unknown>>)[0]!.value)).toBe(1);
  });
});
