import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureContext, fixtureDestination, fixtureView } from './view-fixture.ts';

const rect = { x: 0, y: 0, w: 10, h: 10 };
const source = { src: 0, x: 0, y: 0, w: 100, h: 10, divx: 10, digit: 2 };

/** A Lua function that notes each call. */
function luaFunction() {
  const evaluate = vi.fn(() => 0);
  return { evaluate, fn: { kind: 'beatoraja-lua-function', evaluate, dispose: () => {} } };
}

describe('the Lua function behind a hidden element', () => {
  it.each([
    ['a number', (value: unknown) => ({ value: [{ id: 'x', ...source, value }] })],
    ['a float', (value: unknown) => ({ floatvalue: [{ id: 'x', ...source, iketa: 2, fketa: 1, value }] })],
    ['a text', (value: unknown) => ({ text: [{ id: 'x', font: 0, size: 10, value }] })],
    [
      'an image set',
      (value: unknown) => ({
        image: [{ id: 'cell', src: 0, x: 0, y: 0, w: 10, h: 10 }],
        imageset: [{ id: 'x', images: ['cell'], value }],
      }),
    ],
  ])('runs once a frame for %s, as in beatoraja', (_, elements) => {
    for (const hidden of [{ op: [900] }, { dst: [{ time: 0, ...rect, a: 0 }] }, {}]) {
      const { evaluate, fn } = luaFunction();
      const view = fixtureView({ ...elements(fn), destination: [fixtureDestination('x', rect, hidden)] });
      view.update(fixtureContext(0));
      view.update(fixtureContext(16));
      expect(evaluate).toHaveBeenCalledTimes(2);
    }
  });

  it('does not run for a number whose image is missing, which beatoraja leaves out', () => {
    const { evaluate, fn } = luaFunction();
    const view = fixtureView({
      value: [{ id: 'x', ...source, src: 9, value: fn }],
      destination: [fixtureDestination('x', rect, { op: [900] })],
    });
    view.update(fixtureContext(0));
    expect(evaluate).not.toHaveBeenCalled();
  });
});
