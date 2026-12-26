import { describe, expect, it, vi } from 'vite-plus/test';
import { SelectPointer, type SelectPointerContext } from './select-pointer.ts';

/** A pointer over a 640x480 canvas drawn at its design size, whose theme takes a press left of x = 100. */
function createPointer() {
  const calls: string[] = [];
  const pointer = new SelectPointer({
    visible: true,
    mouseX: undefined,
    mouseY: undefined,
    screen: { width: 640, height: 480 },
    themeDesignSize: { width: 640, height: 480 },
    resolveDesignSize: () => ({ width: 640, height: 480 }),
    startSelectBGM: vi.fn(async () => {}),
    handleThemePointerDown: (x: number, y: number) => calls.push(`press ${x},${y}`),
    beginThemeDrag: (x: number, y: number) => {
      if (x >= 100) return false;
      calls.push(`grip ${x},${y}`);
      return true;
    },
    moveThemeDrag: (x: number, y: number) => calls.push(`drag ${x},${y}`),
    endThemeDrag: () => calls.push('let go'),
  } as unknown as SelectPointerContext);
  const event = (offsetX: number, offsetY: number, pointerId = 1, pointerType = 'mouse') =>
    ({ offsetX, offsetY, pointerId, pointerType, button: 0, target: null }) as unknown as PointerEvent;
  return { pointer, calls, event };
}

describe('SelectPointer dragging the theme', () => {
  it.each(['mouse', 'touch'])('drags what a %s press grips until the pointer lifts', (type) => {
    const { pointer, calls, event } = createPointer();
    pointer.handlePointerDown(event(50, 60, 1, type));
    pointer.handlePointerMove(event(300, 70, 1, type));
    // Another pointer drags nothing.
    pointer.handlePointerMove(event(320, 70, 2, type));
    pointer.handlePointerUp(event(300, 70, 1, type));
    pointer.handlePointerMove(event(310, 80, 1, type));
    expect(calls).toEqual(['grip 50,60', 'drag 300,70', 'let go']);
  });

  it('lets go when the pointer is cancelled, and hands a press that grips nothing to the theme', () => {
    const { pointer, calls, event } = createPointer();
    pointer.handlePointerDown(event(50, 60));
    pointer.handlePointerCancel(event(50, 60));
    pointer.handlePointerDown(event(200, 60));
    expect(calls).toEqual(['grip 50,60', 'let go', 'press 200,60']);
  });
});
