import { describe, expect, it } from 'vite-plus/test';
import { evaluateBeatorajaLuaSkin } from './lua.ts';

/** What a script returns as `v`. */
function run(body: string): unknown {
  const result = evaluateBeatorajaLuaSkin({ entry: new TextEncoder().encode(body), modules: [] });
  if (!result.ok) throw new Error(result.error.message);
  return (result.value as { readonly v?: unknown }).v;
}

const value = (expression: string): unknown => run(`return { v = ${expression} }`);

/** The keys `pairs` goes through, in order. */
const keys = (table: string): unknown =>
  run(`local seen = {} for k in pairs(${table}) do seen[#seen + 1] = tostring(k) end
    return { v = table.concat(seen, " ") }`);

describe('the numbers of LuaJ', () => {
  it('keeps a whole number an integer however it came about', () => {
    expect(value('"img_" .. 10 / 2')).toBe('img_5');
    expect(value('2 ^ 3 .. ""')).toBe('8');
    expect(value('tostring(1e3)')).toBe('1000');
    expect(value('tonumber("10.0") .. ""')).toBe('10');
    expect(value('"10" + 5 .. ""')).toBe('15');
    expect(value('math.sqrt(16) .. ""')).toBe('4');
    expect(value('math.max(1, 4 / 2) .. ""')).toBe('2');
    expect(value('table.concat({ 1, 4 / 2, 2.5 }, ",")')).toBe('1,2,2.5');
    expect(run('local n = 0.5 return { v = n + 0.5 .. "" }')).toBe('1');
  });

  it('goes on past 32 bits', () => {
    expect(run('local n = 2147483647 return { v = n + 1 .. "" }')).toBe('2147483648');
    expect(run('local n = -2147483647 return { v = n - 2 .. "" }')).toBe('-2147483649');
    expect(run('local n = 1000000 return { v = n * n .. "" }')).toBe('1000000000000');
    expect(value('2147483647 + 1 .. ""')).toBe('2147483648');
    expect(run('local n = -2147483647 - 1 return { v = -n .. "" }')).toBe('2147483648');
  });

  it('prints a fraction as a Java float', () => {
    expect(value('tostring(1 / 3)')).toBe('0.33333334');
    expect(value('tostring(0.1 + 0.2)')).toBe('0.3');
    expect(value('math.pi .. ""')).toBe('3.1415927');
    expect(value('tostring(0 / 0)')).toBe('nan');
    expect(value('tostring(-1 / 0)')).toBe('-inf');
    expect(value('tostring(-0.0)')).toBe('0');
  });

  it('has no error for a remainder of zero', () => {
    expect(run('local n = 0 return { v = tostring(5 % n) }')).toBe('nan');
    expect(run('local n = -7 return { v = n % 3 }')).toBe(2);
  });

  it('truncates a fraction where a function wants an integer', () => {
    expect(value('string.format("%d", 3.7)')).toBe('3');
    expect(value('string.format("%03d", 7 / 2)')).toBe('003');
    expect(value('string.format("%d", -3.7)')).toBe('-3');
    expect(value('string.format("%d", 1e10)')).toBe('10000000000');
    expect(value('string.sub("abcdef", 2.5, 4.9)')).toBe('bcd');
    expect(value('string.rep("a", 2.5)')).toBe('aa');
    expect(() => value('string.format("%d", "x")')).toThrow(/number expected/);
  });

  it('counts a `for` by fractions', () => {
    const loop = (range: string): unknown =>
      run(`local seen = {} for i = ${range} do seen[#seen + 1] = i end return { v = table.concat(seen, " ") }`);
    expect(loop('0, 1, 0.5')).toBe('0 0.5 1');
    expect(loop('0.5, 2, 0.5')).toBe('0.5 1 1.5 2');
    expect(loop('1, 6 / 2')).toBe('1 2 3');
    expect(loop('1, 2.5')).toBe('1 2');
    expect(loop('2, 1, -0.5')).toBe('2 1.5 1');
    expect(loop('1.5, 3')).toBe('1.5 2.5');
  });

  it('keys a table alike by a whole number', () => {
    expect(run('local t = { "a", "b" } return { v = t[4 / 2] }')).toBe('b');
    expect(run('local t = {} t[4 / 2] = "b" t[1] = "a" return { v = #t }')).toBe(2);
  });
});

describe('pairs and next', () => {
  it('goes through the array of a table in order', () => {
    expect(keys('{ 10, 20, 30, 40 }')).toBe('1 2 3 4');
    expect(keys('table.pack(10, 20, 30)')).toBe('1 2 3 n');
  });

  it('takes the other keys after the array, in the order they were added', () => {
    expect(keys('{ x = 1, 10, y = 2, 20 }')).toBe('1 2 x y');
    expect(keys('{ [0] = "zero", [-1] = "minus", "one", [1.5] = "half" }')).toBe('1 0 -1 1.5');
    expect(keys('{ [true] = 1 }')).toBe('true');
    expect(keys('{}')).toBe('');
  });

  it('goes over the gaps of the array', () => {
    expect(keys('{ [5] = "e", [3] = "c", x = 1, [1] = "a" }')).toBe('1 3 5 x');
    expect(keys('{ nil, "b", nil, "d" }')).toBe('2 4');
  });

  it('lets a loop clear and change the entries it goes through', () => {
    const body = (table: string): string => `local t, seen = ${table}, {}
      for k in pairs(t) do seen[#seen + 1] = tostring(k) t[k] = nil end
      return { v = table.concat(seen, " ") .. "|" .. tostring(next(t)) }`;
    expect(run(body('{ 10, 20, 30, x = 1, y = 2, z = 3 }'))).toBe('1 2 3 x y z|nil');
    expect(run(body('{ [4] = 1, [2] = 1, x = 1 }'))).toBe('2 4 x|nil');
    expect(
      run('local t = { 1, 2, a = 3 } for k, v in pairs(t) do t[k] = v * 2 end return { v = t[1] + t[2] + t.a }'),
    ).toBe(12);
  });

  it('answers a call of next by itself', () => {
    expect(value('next({}) == nil')).toBe(true);
    expect(value('select(2, next({ "a", "b" }))')).toBe('a');
    expect(value('select(2, next({ "a", "b" }, 1))')).toBe('b');
    expect(value('next({ "a", "b" }, 2) == nil')).toBe(true);
    expect(value('(next({ "a", x = 1 }, 1))')).toBe('x');
  });

  it('wants a table', () => {
    expect(() => value('pairs(nil)')).toThrow(/bad argument #1 to 'pairs'/);
    expect(() => value('next("text")')).toThrow(/bad argument #1 to 'next'/);
  });
});

describe('the functions Lua 5.3 dropped', () => {
  it('has the rest of math', () => {
    expect(value('math.pow(2, 10)')).toBe(1024);
    expect(value('math.atan2(1, 0)')).toBeCloseTo(Math.PI / 2);
    expect(value('math.cosh(0) + math.sinh(0) + math.tanh(0)')).toBe(1);
    expect(value('math.ldexp(0.5, 4)')).toBe(8);
    expect(run('local m, e = math.frexp(8) return { v = m .. " " .. e }')).toBe('0.5 4');
    expect(run('local m, e = math.frexp(-0.3) return { v = m * 2 ^ e }')).toBeCloseTo(-0.3);
    expect(run('local m, e = math.frexp(0) return { v = m .. " " .. e }')).toBe('0 0');
  });

  it('has bit32', () => {
    expect(value('bit32.band(6, 3)')).toBe(2);
    expect(value('bit32.band()')).toBe(0xffffffff);
    expect(value('bit32.bor(1, 2, 4)')).toBe(7);
    expect(value('bit32.bxor(5, 1)')).toBe(4);
    expect(value('bit32.bnot(0)')).toBe(0xffffffff);
    expect(value('bit32.btest(6, 1)')).toBe(false);
    expect(value('bit32.lshift(1, 31)')).toBe(0x80000000);
    expect(value('bit32.lshift(1, 32)')).toBe(0);
    expect(value('bit32.rshift(0x80000000, 31)')).toBe(1);
    expect(value('bit32.rshift(1, -4)')).toBe(16);
    expect(value('bit32.arshift(0x80000000, 31)')).toBe(0xffffffff);
    expect(value('bit32.lrotate(0x80000001, 1)')).toBe(3);
    expect(value('bit32.rrotate(3, 1)')).toBe(0x80000001);
    expect(value('bit32.extract(0xff00, 8, 4)')).toBe(15);
    expect(value('bit32.replace(0, 5, 4, 4)')).toBe(0x50);
    expect(() => value('bit32.extract(1, 31, 2)')).toThrow(/non-existent bits/);
  });
});
