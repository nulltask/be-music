import { describe, expect, it } from 'vite-plus/test';
import { gdxKeyField, gdxKeyOfCode, gdxKeyOfName } from './gdx-keys.ts';

describe('gdxKeyOfCode', () => {
  it('maps the keys of a keyboard', () => {
    expect(['KeyA', 'KeyZ', 'Digit0', 'Digit9', 'F1', 'F12', 'F13', 'Numpad0', 'Numpad9'].map(gdxKeyOfCode)).toEqual([
      29, 54, 7, 16, 131, 142, 183, 144, 153,
    ]);
    expect(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Space', 'Escape'].map(gdxKeyOfCode)).toEqual([
      19, 20, 21, 22, 66, 62, 111,
    ]);
    // Backspace is `DEL` in libGDX, the delete key `FORWARD_DEL`.
    expect(['Backspace', 'Delete'].map(gdxKeyOfCode)).toEqual([67, 112]);
  });

  it('knows no other code', () => {
    expect(['', 'IntlRo', 'toString'].map(gdxKeyOfCode)).toEqual([undefined, undefined, undefined]);
  });
});

describe('gdxKeyOfName', () => {
  it('takes a constant or a label in any case', () => {
    expect(['SHIFT_LEFT', 'shift_left', 'L-Shift', 'l-shift'].map(gdxKeyOfName)).toEqual([59, 59, 59, 59]);
    expect(['Up', 'NUM_1', 'Page Up', 'Num Enter', 'a', '*'].map(gdxKeyOfName)).toEqual([19, 8, 92, 160, 29, 17]);
    expect(gdxKeyOfName('no such key')).toBeUndefined();
  });
});

describe('gdxKeyField', () => {
  it('takes a constant in any case, and a label only as it is printed', () => {
    expect(['UP', 'Enter', 'ANY_KEY'].map(gdxKeyField)).toEqual([19, 66, -1]);
    expect(['L-Shift', 'l-shift'].map(gdxKeyField)).toEqual([59, undefined]);
  });
});
