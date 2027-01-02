import { describe, expect, test } from 'vite-plus/test';
import { isIIDXArcadeGamepad, sampleArcadeScratch, type ArcadeScratchState } from './arcade-gamepad.ts';

test('recognizes INFINITAS HID IDs and the PHOENIXWAN product name', () => {
  const pad = { id: '', mapping: '' as const, axes: [0, 0], buttons: Array<GamepadButton>(16) };
  expect(isIIDXArcadeGamepad({ ...pad, id: 'Gamepad (Vendor: 1ccf Product: 8048)' })).toBe(true);
  expect(isIIDXArcadeGamepad({ ...pad, id: '1ccf-8048-Gamepad' })).toBe(true);
  expect(isIIDXArcadeGamepad({ ...pad, id: 'Controller INF&BMS' })).toBe(true);
  expect(isIIDXArcadeGamepad({ ...pad, id: 'Gamepad (Vendor: 1ccf Product: 0001)' })).toBe(false);
  expect(isIIDXArcadeGamepad({ ...pad, id: '1ccf-8048-Gamepad', mapping: 'standard' })).toBe(false);
});

test.each([
  ['FP7 EMP', 'GAMO2 FP7 EMP'],
  ['arcin INFINITAS', '1ccf-8048-arcin'],
  ['KONAMI Entry', 'Gamepad (Vendor: 1ccf Product: 1018)'],
  ['KONAMI Entry by name', 'beatmania IIDX controller Entry Model'],
  ['KONAMI Premium', 'beatmania IIDX controller Premium Model'],
  ['KONAMI Professional', 'beatmania IIDX Pro Contoller(HID)'],
  ['YuanCon Dx6th+', 'YuanCon Dx6th+'],
])('accepts %s when exposed with the arcade layout', (_model, id) => {
  const pad = { id, mapping: '' as const, axes: [0, 0], buttons: Array<GamepadButton>(16) };
  expect(isIIDXArcadeGamepad(pad)).toBe(true);
});

test('converts wrapping encoder movement to a held direction and releases when it stops', () => {
  const axis = (tick: number): number => tick / 127.5 - 1;
  const initial = sampleArcadeScratch(axis(254), 0);
  expect(initial?.direction).toBeUndefined();
  expect(sampleArcadeScratch(axis(255), 4, initial)?.direction).toBeUndefined();
  const forward = sampleArcadeScratch(axis(1), 8, initial);
  expect(forward?.direction).toBe('up');
  const backward = sampleArcadeScratch(axis(254), 12, forward);
  expect(backward?.direction).toBe('down');
  expect(sampleArcadeScratch(axis(254), 111, backward)?.direction).toBe('down');
  expect(sampleArcadeScratch(axis(254), 112, backward)?.direction).toBeUndefined();
});

describe('a digital turntable axis (beatoraja mode)', () => {
  /** The direction after each axis value, sampled every `stepMs`. */
  const directions = (axes: readonly number[], stepMs = 4): (string | undefined)[] => {
    let state: ArcadeScratchState | undefined;
    return axes.map((axis, index) => {
      state = sampleArcadeScratch(axis, index * stepMs, state);
      return state?.direction;
    });
  };

  test.each([
    { name: 'up', end: 1, direction: 'up' },
    { name: 'down', end: -1, direction: 'down' },
  ])('one scratch $name is one press, released at the centre', ({ end, direction }) => {
    expect(directions([0, end, end, 0, 0])).toEqual([undefined, direction, direction, undefined, undefined]);
  });

  test('holds the direction for as long as the disc spins', () => {
    expect(directions([0, 1, 1, 1], 150)).toEqual([undefined, 'up', 'up', 'up']);
  });

  test('reverses straight from one end to the other', () => {
    expect(directions([0, 1, -1, 1, 0])).toEqual([undefined, 'up', 'down', 'up', undefined]);
  });

  test.each([127, 128])('takes tick %i, either side of the middle of an 8-bit axis, as the centre', (tick) => {
    const centre = tick / 127.5 - 1;
    expect(directions([centre, 1, centre, -1, centre])).toEqual([undefined, 'up', undefined, 'down', undefined]);
  });

  test('presses nothing when a disc already spinning at the first sample stops', () => {
    expect(directions([1, 1, 0, -1])).toEqual([undefined, undefined, undefined, 'down']);
  });

  test('reads the axis as an encoder again once it stops between the centre and an end', () => {
    const axis = (tick: number): number => tick / 127.5 - 1;
    expect(directions([0, 1, axis(200), axis(203), axis(200)])).toEqual([undefined, 'up', undefined, 'up', 'down']);
  });

  test('an encoder turning through the centre or the wrap stays an encoder', () => {
    const axis = (tick: number): number => tick / 127.5 - 1;
    expect(directions([axis(120), axis(128), axis(136)])).toEqual([undefined, 'up', 'up']);
    expect(directions([axis(250), axis(255), axis(4)])).toEqual([undefined, 'up', 'up']);
  });
});
