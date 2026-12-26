import { describe, expect, it } from 'vite-plus/test';
import { BeatorajaListWheel, resolveBeatorajaBarTap } from './bar-pointer.ts';

const move = (delta: number) => ({ type: 'browse', command: { type: 'move', delta } });
const activate = { type: 'activate' };
const close = { type: 'browse', command: { type: 'close' } };

describe('resolveBeatorajaBarTap', () => {
  it('opens the bar clicked at once', () => {
    expect(resolveBeatorajaBarTap({ button: 0, pointerType: 'mouse' }, 0)).toEqual([activate]);
    expect(resolveBeatorajaBarTap({ button: 0, pointerType: 'mouse' }, -3)).toEqual([move(-3), activate]);
  });

  it('closes the folder with any other button', () => {
    for (const button of [1, 2, 3, 4]) {
      expect(resolveBeatorajaBarTap({ button, pointerType: 'mouse' }, 2)).toEqual([close]);
    }
  });

  it('moves the cursor onto another bar first for a finger and a pen', () => {
    for (const pointerType of ['touch', 'pen']) {
      expect(resolveBeatorajaBarTap({ button: 0, pointerType }, 2)).toEqual([move(2)]);
      expect(resolveBeatorajaBarTap({ button: 0, pointerType }, 0)).toEqual([activate]);
    }
  });
});

describe('BeatorajaListWheel', () => {
  it('moves one bar a notch, the way the wheel turns', () => {
    const wheel = new BeatorajaListWheel();
    const notch = (deltaY: number) => wheel.step({ deltaMode: 0, deltaY, wheelDeltaY: -deltaY * 1.2 });
    expect([notch(100), notch(-200), notch(0)]).toEqual([1, -1, 0]);
  });

  it('adds up what a trackpad travels', () => {
    const wheel = new BeatorajaListWheel();
    const travel = (deltaY: number) => wheel.step({ deltaMode: 0, deltaY, wheelDeltaY: -deltaY * 3 });
    expect([travel(20), travel(20), travel(75), travel(-31)]).toEqual([0, 1, 2, -1]);
  });
});
