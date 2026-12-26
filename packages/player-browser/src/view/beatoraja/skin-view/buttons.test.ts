import { Sprite, Texture, type FederatedPointerEvent } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { bindBeatorajaButton } from './buttons.ts';

/** What a click steps: 1 forward, -1 back. */
function clicked(click: number, event: Partial<FederatedPointerEvent>, at = { x: 0, y: 0 }): number {
  const sprite = new Sprite(Texture.WHITE);
  const press = vi.fn();
  bindBeatorajaButton(sprite, { act: 42, click }, press);
  sprite.emit('pointertap', {
    button: 0,
    getLocalPosition: () => at,
    ...event,
  } as unknown as FederatedPointerEvent);
  return press.mock.calls[0]![1].shift ? -1 : 1;
}

describe('bindBeatorajaButton', () => {
  it('steps back with the right and the forward button', () => {
    expect([0, 1, 2, 3, 4].map((button) => clicked(0, { button }))).toEqual([1, 1, -1, 1, -1]);
  });

  it('turns the buttons round for `click` 1', () => {
    expect([0, 1, 2, 3, 4].map((button) => clicked(1, { button }))).toEqual([-1, -1, 1, -1, 1]);
  });

  it('goes by the half clicked for `click` 2 and 3, whatever the button', () => {
    const { width, height } = Texture.WHITE;
    const halves = [
      [2, { x: 0, y: 0 }],
      [2, { x: width, y: 0 }],
      [3, { x: 0, y: 0 }],
      [3, { x: 0, y: height }],
    ] as const;
    for (const button of [0, 2]) {
      expect(halves.map(([click, at]) => clicked(click, { button }, at))).toEqual([-1, 1, 1, -1]);
    }
  });

  it('turns round with Shift', () => {
    expect(clicked(0, { shiftKey: true })).toBe(-1);
    expect(clicked(0, { shiftKey: true, button: 2 })).toBe(1);
  });
});
