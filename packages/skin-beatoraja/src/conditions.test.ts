import { describe, expect, it } from 'vite-plus/test';
import { resolveBeatorajaSkinConditions } from './conditions.ts';

const PICKED = { 'Play Side': 920, 'Score Graph': 901, 'Judge Detail': 911 };

function resolveArray(items: readonly unknown[]): unknown {
  return resolveBeatorajaSkinConditions({ image: items }, PICKED).image;
}

describe('resolveBeatorajaSkinConditions', () => {
  it('returns a skin without conditions as it is', () => {
    const skin = { image: [{ id: 'a' }], note: { id: 'notes', dst: [{ x: 1 }] } };
    expect(resolveBeatorajaSkinConditions(skin, PICKED)).toBe(skin);
  });

  it('puts the value and the values of a condition that holds in its place', () => {
    expect(
      resolveArray([
        { id: 'first' },
        { if: [920], value: { id: 'one' }, values: [{ id: 'two' }, { id: 'three' }] },
        { if: [921], values: [{ id: 'other side' }] },
        { id: 'last' },
      ]),
    ).toEqual([{ id: 'first' }, { id: 'one' }, { id: 'two' }, { id: 'three' }, { id: 'last' }]);
  });

  it.each([
    [901, true],
    [902, false],
    [-901, false],
    [-902, true],
    [[], true],
    [[901, 911], true],
    [[901, 912], false],
    [[[902, 901], 911], true],
    [[[902, 903], 911], false],
    [[-902, [912, -913]], true],
    ['901', false],
  ])('reads the condition %j as %s', (condition, holds) => {
    expect(resolveArray([{ if: condition, value: { id: 'a' } }])).toEqual(holds ? [{ id: 'a' }] : []);
  });

  it('resolves the conditions inside the ones that hold, and inside keyframes', () => {
    expect(
      resolveArray([
        {
          if: [920],
          values: [{ id: 'a', dst: [{ if: [901], value: { x: 1 } }, { if: [902], value: { x: 2 } }, { time: 10 }] }],
        },
      ]),
    ).toEqual([{ id: 'a', dst: [{ x: 1 }, { time: 10 }] }]);
  });

  it('takes the first branch that holds for a conditional object', () => {
    const branches = [
      { if: [921], value: { id: 1000, align: 1 } },
      { if: [], value: { id: 1000, align: 0 } },
      { value: { id: 1000, align: 2 } },
    ];
    expect(resolveArray([branches, { id: 'b' }])).toEqual([{ id: 1000, align: 0 }, { id: 'b' }]);
    expect(resolveBeatorajaSkinConditions({ gauge: branches }, PICKED)).toEqual({ gauge: { id: 1000, align: 0 } });
  });

  it('drops a conditional object none of whose branches holds', () => {
    const branches = [{ if: [921], value: { id: 'a' } }];
    expect(resolveArray([branches, { id: 'b' }])).toEqual([{ id: 'b' }]);
    expect(resolveBeatorajaSkinConditions({ note: branches, w: 1 }, PICKED)).toEqual({ w: 1 });
  });

  it('holds no option as picked without options', () => {
    expect(resolveBeatorajaSkinConditions({ image: [{ if: 901, value: {} }] }, undefined)).toEqual({ image: [] });
  });

  it('leaves Lua functions alone', () => {
    const draw = { kind: 'beatoraja-lua-function', evaluate: () => true };
    const skin = { destination: [{ if: [920], value: { id: 'a', draw } }] };
    expect((resolveBeatorajaSkinConditions(skin, PICKED).destination[0] as { draw?: unknown }).draw).toBe(draw);
  });
});
