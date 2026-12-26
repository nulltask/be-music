import fengariWeb from 'fengari-web';
import { describe, expect, it } from 'vite-plus/test';
import { LuaInstructionLimit } from './lua-limits.ts';
import { evaluateBeatorajaLuaSkin, isBeatorajaLuaFunctionValue } from './lua.ts';

const { lauxlib, lua, lualib, to_luastring } = fengariWeb;

/** Runs a script with a small share of instructions: `undefined` when it ended, the error otherwise. */
function runLimited(source: string, instructions = 50_000): { error: string | undefined; exceeded: boolean } {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const limit = new LuaInstructionLimit(L);
  const error = limit.run(instructions, () =>
    lauxlib.luaL_dostring(L, to_luastring(source)) ? lua.lua_tojsstring(L, -1) : undefined,
  );
  return { error, exceeded: limit.exceeded };
}

describe('LuaInstructionLimit', () => {
  it('leaves a script alone that ends in time', () => {
    expect(runLimited('for i = 1, 1000 do end')).toEqual({ error: undefined, exceeded: false });
  });

  it.each([
    ['a loop', 'while true do end'],
    ['a loop behind a pcall', 'while true do pcall(function() while true do end end) end'],
    ['a loop in a coroutine', 'coroutine.wrap(function() while true do end end)()'],
    [
      'a coroutine whose error is dropped',
      'while true do coroutine.resume(coroutine.create(function() while true do end end)) end',
    ],
    ['coroutines without end', 'while true do coroutine.wrap(function() end)() end'],
    [
      'a coroutine in a coroutine',
      `coroutine.wrap(function()
        while true do pcall(coroutine.wrap(function() while true do end end)) end
      end)()`,
    ],
    ['a loop after a caught error in a coroutine', 'coroutine.wrap(function() pcall(error) while true do end end)()'],
    ['a loop after xpcall', 'coroutine.wrap(function() xpcall(error, print) while true do end end)()'],
    ['a loaded chunk', 'load("while true do end")()'],
    ['a chunk loaded without end', 'load(function() return " " end)'],
    ['a loaded chunk in a coroutine', 'coroutine.wrap(load("while true do end"))()'],
  ])('stops %s', (_, source) => {
    const { error, exceeded } = runLimited(source);
    expect(error).toContain('the script runs too long');
    expect(exceeded).toBe(true);
  });

  it('counts anew for each run, for a coroutine kept over them too', () => {
    const L = lauxlib.luaL_newstate();
    lualib.luaL_openlibs(L);
    const limit = new LuaInstructionLimit(L);
    const run = (source: string): boolean =>
      limit.run(20_000, () => lauxlib.luaL_dostring(L, to_luastring(source)) !== lua.LUA_OK);
    expect(run('co = coroutine.wrap(function() while true do for i = 1, 1000 do end coroutine.yield() end end)')).toBe(
      false,
    );
    for (let time = 0; time < 40; time += 1) expect(run('co()')).toBe(false);
    expect(run('while true do end')).toBe(true);
    expect(run('co()')).toBe(false);
  });
});

describe('a skin without an end', () => {
  const evaluate = (source: string): ReturnType<typeof evaluateBeatorajaLuaSkin> =>
    evaluateBeatorajaLuaSkin({
      entry: new TextEncoder().encode(source),
      modules: [],
      instructions: { load: 50_000, call: 20_000 },
    });

  it('fails to load', () => {
    const result = evaluate('while true do end');
    expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('runs too long') } });
  });

  it('has its endless function called once, and its others go on', () => {
    const result = evaluate(`calls = 0
      return {
        endless = function() calls = calls + 1 while true do end end,
        calls = function() return calls end,
      }`);
    if (!result.ok) throw new Error(result.error.message);
    const { endless, calls } = result.value as Readonly<Record<string, unknown>>;
    if (!isBeatorajaLuaFunctionValue(endless) || !isBeatorajaLuaFunctionValue(calls)) throw new Error('no functions');
    expect(endless.evaluate()).toBeUndefined();
    expect(endless.evaluate()).toBeUndefined();
    expect(calls.evaluate()).toBe(1);
  });
});
