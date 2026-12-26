import { describe, expect, it } from 'vite-plus/test';
import { evaluateBeatorajaLuaSkin, isBeatorajaLuaFunctionValue } from './lua.ts';

const FILES: Readonly<Record<string, string>> = {
  'Theme/part.lua': 'return x, ...',
  'Theme/broken.lua': 'return return',
};

function run(body: string): unknown {
  const result = evaluateBeatorajaLuaSkin({
    entry: new TextEncoder().encode(body),
    modules: [],
    skinConfig: {},
    skinBaseDir: 'Theme',
    dofileResolver: (path) => (Object.hasOwn(FILES, path) ? new TextEncoder().encode(FILES[path]) : undefined),
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('load', () => {
  it('compiles a string and the pieces a function gives', () => {
    expect(run('return { load("return 1 + ...")(2) }')).toEqual([3]);
    expect(
      run(`local pieces, at = { "return ", "4", "2" }, 0
        return { load(function() at = at + 1 return pieces[at] end)() }`),
    ).toEqual([42]);
  });

  it('answers nil and the message for a chunk that does not compile', () => {
    expect(run('local f, message = load("x =", "=part") return { tostring(f), message }')).toEqual([
      'nil',
      expect.stringContaining('part:1:'),
    ]);
  });

  it('raises for an argument that is no chunk', () => {
    expect(run('local ok, message = pcall(load, {}) return { ok, message }')).toEqual([
      false,
      expect.stringContaining("bad argument #1 to 'load'"),
    ]);
  });

  it('gives a chunk its own globals when it is asked to', () => {
    expect(run('x = 1 return { load("return x", "c", "t", { x = 2 })(), load("return x")() }')).toEqual([2, 1]);
    expect(run('local env = {} load("y = 5", "c", "t", env)() return { env.y, y == nil }')).toEqual([5, true]);
  });

  it('refuses compiled code in any mode', () => {
    expect(
      run(`local code = string.dump(function() return 1 end)
        return { load(code) == nil, load(code, "c", "b") == nil, load(code, "c", "bt") == nil }`),
    ).toEqual([true, true, true]);
  });
});

describe('loadfile', () => {
  it('compiles a file of the skin and nothing else', () => {
    expect(run('x = 7 return { loadfile(skin_config.get_path("part.lua"))(8) }')).toEqual([7, 8]);
    expect(run('return { loadfile("Theme/part.lua", "t", { x = 9 })() }')).toEqual([9]);
    expect(run('local f, message = loadfile("/etc/passwd") return { f == nil, message }')).toEqual([
      true,
      'cannot open /etc/passwd: No such file or directory',
    ]);
    expect(run('local f, message = loadfile("Theme/broken.lua") return { f == nil, message ~= nil }')).toEqual([
      true,
      true,
    ]);
  });
});

describe('the sandbox', () => {
  /** What must not be there, or only as the stand-in of the sandbox. */
  const REACH = `{
    package.loadlib == nil, io.popen == nil or not pcall(io.popen, "ls"), os.exit == nil, os.execute() == nil,
    os.getenv("HOME") == nil, io.open("/etc/passwd") == nil, debug.getinfo == nil, debug.sethook == nil,
    debug.getregistry == nil, debug.getupvalue == nil, loadstring == nil, js == nil,
  }`;
  const closed = Array.from({ length: 12 }, () => true);

  it('is closed to the skin, to a loaded chunk and in a coroutine', () => {
    expect(run(`return ${REACH}`)).toEqual(closed);
    expect(run(`return load([[return ${REACH}]])()`)).toEqual(closed);
    expect(run(`return coroutine.wrap(function() return ${REACH} end)()`)).toEqual(closed);
    expect(run(`return coroutine.wrap(load([[return ${REACH}]]))()`)).toEqual(closed);
  });

  it('is what every loaded chunk has for globals', () => {
    expect(run('return { load("return _G")() == _G, load("return load")() == load }')).toEqual([true, true]);
  });
});

describe('coroutine', () => {
  it('has the functions of LuaJ', () => {
    expect(
      run(`local names = {} for name in pairs(coroutine) do names[#names + 1] = name end
        table.sort(names) return { table.concat(names, " ") }`),
    ).toEqual(['create resume running status wrap yield']);
    expect(run('return { package.loaded.coroutine == coroutine, require("debug") == debug }')).toEqual([true, true]);
  });

  it('goes on from frame to frame and reads the state of each', () => {
    const skin = run(`local main_state = require("main_state")
      return { value = coroutine.wrap(function()
        while true do coroutine.yield(main_state.number(71)) end
      end) }`) as Readonly<Record<string, unknown>>;
    const { value } = skin;
    if (!isBeatorajaLuaFunctionValue(value)) throw new Error('no function');
    expect(value.evaluate({ number: () => 1 })).toBe(1);
    expect(value.evaluate({ number: () => 2 })).toBe(2);
  });

  it('may run an event that calls another function of the skin', () => {
    const skin = run(`local main_state = require("main_state")
      local seen = 0
      return {
        action = function(add) seen = seen + add return seen end,
        value = coroutine.wrap(function()
          while true do main_state.event_exec(1000, 5) coroutine.yield(seen) end
        end),
      }`) as Readonly<Record<string, unknown>>;
    const { action, value } = skin;
    if (!isBeatorajaLuaFunctionValue(value) || !isBeatorajaLuaFunctionValue(action)) throw new Error('no function');
    const context = {
      eventExec: (_: number, args: ReadonlyArray<number>) => {
        action.evaluate(context, args);
        return true;
      },
    };
    expect(value.evaluate(context)).toBe(5);
    expect(value.evaluate(context)).toBe(10);
  });
});

describe('collectgarbage', () => {
  it('answers as LuaJ does, without a size', () => {
    expect(run('return { collectgarbage(), collectgarbage("collect"), collectgarbage("step") }')).toEqual([0, 0, true]);
    expect(run('return { collectgarbage("count") }')).toEqual([0, 0]);
    expect(run('return { (pcall(collectgarbage, "stop")) }')).toEqual([false]);
  });
});
