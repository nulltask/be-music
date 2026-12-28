import { describe, expect, it } from 'vite-plus/test';
import { compileBMZCondition } from './bmz-conditions.ts';
import type { BeatorajaLuaRuntimeContext } from './lua.ts';

function evaluate(text: string, context?: BeatorajaLuaRuntimeContext): unknown {
  const condition = compileBMZCondition(text);
  if (condition === undefined) throw new Error(`no condition: ${text}`);
  return condition.evaluate(context);
}

describe('compileBMZCondition', () => {
  it('holds when every comparison does', () => {
    const at = (value: number) => ({ number: (id: number) => (id === 19062 ? value : undefined) });
    const twoDigits = 'number(19062) >= 10 && number(19062) < 100';
    expect([9, 10, 99, 100].map((value) => evaluate(twoDigits, at(value)))).toEqual([false, true, true, false]);
    const negative = 'number(19062) <= -10 && number(19062) > -100';
    expect([-9, -10, -99, -100].map((value) => evaluate(negative, at(value)))).toEqual([false, true, true, false]);
  });

  it('reads the ops, the indices and the names of numbers', () => {
    const context: BeatorajaLuaRuntimeContext = {
      option: (id) => id === 32,
      eventIndex: (id) => (id === 42 ? 2 : undefined),
      number: (id) => (id === 71 ? 1000 : undefined),
    };
    expect(evaluate('option(32) && event_index(42)==2 && number(score) == 1000', context)).toBe(true);
    expect(evaluate('option(-32) && event_index(42) == 2', context)).toBe(false);
    expect(evaluate('option(-33) && event_index(43) == 0', context)).toBe(true);
  });

  it('reads a number without a value as 0, also without a context', () => {
    expect(evaluate('number(19061) >= 0 && number(19061) <= 0', { number: () => undefined })).toBe(true);
    expect(evaluate('number(19061) > 0 && number(19061) >= 0')).toBe(false);
  });

  it('leaves every other text to Lua', () => {
    for (const text of ['number(1) > 5', 'autoplay_on', '', 'number(1) > 5 and option(2)'])
      expect(compileBMZCondition(text)).toBeUndefined();
    for (const text of ['number(1) > 5 &&', 'number(1) && option(2)', 'number(1) > x && option(2)'])
      expect(compileBMZCondition(text)).toBeUndefined();
  });
});
