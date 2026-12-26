import { describe, expect, it } from 'vite-plus/test';
import { BeatorajaSkinInput } from './skin-input.ts';

const UP = 19;
const A = 29;

function listening(): {
  readonly input: BeatorajaSkinInput;
  readonly page: EventTarget;
  readonly canvas: EventTarget;
  readonly fire: (target: EventTarget, type: string, fields?: object) => void;
} {
  const input = new BeatorajaSkinInput();
  const page = new EventTarget();
  const canvas = new EventTarget();
  input.listen(page, canvas);
  return {
    input,
    page,
    canvas,
    fire: (target, type, fields = {}) => target.dispatchEvent(Object.assign(new Event(type), fields)),
  };
}

describe('BeatorajaSkinInput', () => {
  it('holds a key until it is released and reports the press for one frame', () => {
    const { input, page, fire } = listening();
    fire(page, 'keydown', { code: 'ArrowUp' });
    input.nextFrame();
    expect([input.keys.has(UP), input.pressedKeys.has(UP)]).toEqual([true, true]);
    fire(page, 'keydown', { code: 'ArrowUp', repeat: true });
    input.nextFrame();
    expect([input.keys.has(UP), input.pressedKeys.has(UP)]).toEqual([true, false]);
    fire(page, 'keyup', { code: 'ArrowUp' });
    expect(input.keys.has(UP)).toBe(false);
  });

  it('reports a press shorter than a frame', () => {
    const { input, page, fire } = listening();
    fire(page, 'keydown', { code: 'KeyA' });
    fire(page, 'keyup', { code: 'KeyA' });
    input.nextFrame();
    expect([input.keys.has(A), input.pressedKeys.has(A)]).toEqual([false, true]);
  });

  it('does not take a key held since before the screen for a press', () => {
    const { input, page, fire } = listening();
    fire(page, 'keydown', { code: 'KeyA', repeat: true });
    input.nextFrame();
    expect([input.keys.has(A), input.pressedKeys.has(A)]).toEqual([true, false]);
  });

  it('leaves the keys of a dialog or a field alone', () => {
    const { input, page } = listening();
    const event = Object.assign(new Event('keydown'), { code: 'KeyA' });
    Object.defineProperty(event, 'target', { value: { closest: () => ({}) } });
    page.dispatchEvent(event);
    expect(input.keys.size).toBe(0);
  });

  it('lets go of everything when the window loses the focus, and of the keys after Command', () => {
    const { input, page, canvas, fire } = listening();
    fire(page, 'keydown', { code: 'KeyA' });
    fire(canvas, 'pointerdown', { buttons: 1 });
    fire(page, 'blur');
    expect([input.keys.size, input.buttons.size]).toEqual([0, 0]);
    fire(page, 'keydown', { code: 'MetaLeft' });
    fire(page, 'keydown', { code: 'KeyA' });
    fire(page, 'keyup', { code: 'MetaLeft' });
    expect(input.keys.size).toBe(0);
  });

  it('numbers the buttons as libGDX does', () => {
    const { input, page, canvas, fire } = listening();
    fire(canvas, 'pointerdown', { buttons: 1 });
    // A second button of a held mouse arrives as a move.
    fire(canvas, 'pointermove', { buttons: 1 | 4 });
    input.nextFrame();
    expect([[...input.buttons], [...input.pressedButtons]]).toEqual([
      [0, 2],
      [0, 2],
    ]);
    fire(page, 'pointerup', { buttons: 0 });
    input.nextFrame();
    expect([input.buttons.size, input.pressedButtons.size]).toEqual([0, 0]);
  });

  it('counts a button only when it goes down on the canvas', () => {
    const { input, page, fire } = listening();
    fire(page, 'pointerup', { buttons: 2 });
    expect(input.buttons.size).toBe(0);
  });

  it('tells how far the pointer went in a frame', () => {
    const { input } = listening();
    input.movePointer({ x: 100.7, y: 50 }, { x: 10.5, y: 20.25 });
    input.nextFrame();
    expect([input.screenX, input.mouseX, input.mouseY, input.deltaX]).toEqual([100, 10.5, 20.25, 0]);
    input.movePointer({ x: 90, y: 55 }, { x: 0, y: 0 });
    input.nextFrame();
    expect([input.deltaX, input.deltaY]).toEqual([-10, 5]);
    input.nextFrame();
    expect([input.deltaX, input.deltaY]).toEqual([0, 0]);
  });

  it('hears nothing once disposed', () => {
    const { input, page, fire } = listening();
    fire(page, 'keydown', { code: 'KeyA' });
    input.dispose();
    fire(page, 'keydown', { code: 'ArrowUp' });
    expect(input.keys.size).toBe(0);
  });
});
