import { describe, expect, it } from 'vite-plus/test';
import { evaluateBeatorajaLuaSkin } from './lua.ts';

function run(source: string): unknown {
  const result = evaluateBeatorajaLuaSkin({ entry: new TextEncoder().encode(source), modules: [] });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

// The patched interpreter hands the registers of a finished call to the next one (`scripts/patch-fengari.ts`). A value
// that outlives its call, in a closure above all, must not change with it.
describe('what outlives a Lua call', () => {
  /** Calls that fill the registers the function before them left. */
  const OVERWRITE = `
    local function overwrite(a, b, c, d) local e, f, g, h = a + 1, b + 1, c + 1, d + 1 return e + f + g + h end
    for i = 1, 5 do overwrite(i, i, i, i) end
  `;

  it.each<[string, string, unknown]>([
    [
      'the locals and arguments a closure captured',
      `local function counter(from, step) local value = from return function() value = value + step return value end end
       local a, b = counter(10, 1), counter(100, 10) a() b()
       ${OVERWRITE}
       return { a(), b(), a(), b() }`,
      [12, 120, 13, 130],
    ],
    [
      'the variable of each turn of a loop',
      `local list = {}
       for i = 1, 3 do local twice = i * 2 list[i] = function() twice = twice + 1 return i, twice end end
       ${OVERWRITE}
       local out = {}
       for i = 1, 3 do local a, b = list[i]() out[#out + 1] = a out[#out + 1] = b end
       return out`,
      [1, 3, 2, 5, 3, 7],
    ],
    [
      'a variable two closures share, one of which returned early',
      `local function pair() local n = 0
         local function add() n = n + 1 return n end
         if add() == 1 then return add, function() return n end end
       end
       local add, read = pair()
       ${OVERWRITE}
       add()
       return { add(), read() }`,
      [3, 3],
    ],
    [
      'a variable of a block that ended',
      `local f do local inner = 'kept' f = function() return inner end end
       local other = 'other'
       ${OVERWRITE}
       return { f(), other }`,
      ['kept', 'other'],
    ],
    [
      'a variable of a function that failed',
      `local f
       local ok = pcall(function() local seen = 'before' f = function() return seen end seen = 'at' error('stop') end)
       ${OVERWRITE}
       return { ok, f() }`,
      [false, 'at'],
    ],
    [
      'the extra arguments of a function',
      `local function all(...) local first = ... return function() return first end, select('#', ...), ... end
       local f, count, a, b, c = all('x', nil, 'z')
       ${OVERWRITE}
       return { f(), count, a, b == nil, c }`,
      ['x', 3, 'x', true, 'z'],
    ],
    [
      'the variables of a coroutine between its turns',
      `local co = coroutine.wrap(function(a) local sum = a while true do sum = sum + coroutine.yield(sum) end end)
       co(1) co(2)
       ${OVERWRITE}
       return { co(3), co(4) }`,
      [6, 10],
    ],
    [
      'a tail call in a function that captured its argument',
      `local kept
       local function last(n, ...) return n, select('#', ...) end
       local function first(n) kept = function() return n end return last(n + 1, n, n) end
       local a, b = first(5)
       ${OVERWRITE}
       return { a, b, kept() }`,
      [6, 2, 5],
    ],
  ])('keeps %s', (_what, source, expected) => {
    expect(run(source)).toEqual(expected);
  });

  it('starts a function with nil in the variables it has not set', () => {
    expect(
      run(`
        local function fill() local a, b, c, d = 1, 2, 3, 4 return a + b + c + d end
        local function unset(p, q) local a, b local c return p == nil, q == nil, a == nil, b == nil, c == nil end
        fill()
        return { unset() }
      `),
    ).toEqual([true, true, true, true, true]);
  });
});
