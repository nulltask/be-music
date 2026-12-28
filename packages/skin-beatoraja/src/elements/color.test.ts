import { describe, expect, it } from 'vite-plus/test';
import { bpmGraphColor, gaugeGraphColor, timingGraphColor } from './color.ts';

describe('timingGraphColor', () => {
  it('reads RRGGBB and RRGGBBAA, and the fallback without a colour', () => {
    expect(timingGraphColor('123456', 'ffffff')).toEqual({ color: 0x123456, alpha: 1 });
    expect(timingGraphColor('99CCFF80', 'ffffff')).toEqual({ color: 0x99ccff, alpha: 0x80 / 255 });
    expect(timingGraphColor(undefined, '00FF0000')).toEqual({ color: 0x00ff00, alpha: 0 });
  });

  it('shows opaque red for a string that is not a colour', () => {
    const red = { color: 0xff0000, alpha: 1 };
    for (const hex of ['', 'fff', '#123456', 'zz3456']) expect(timingGraphColor(hex, 'ffffff')).toEqual(red);
  });
});

describe('bpmGraphColor', () => {
  it('takes the first six hexadecimal digits, else the fallback', () => {
    expect(bpmGraphColor('00ff7f80', 1)).toBe(0x00ff7f);
    expect(bpmGraphColor('#12 34 56', 1)).toBe(0x123456);
    for (const value of ['', 'xyz', undefined, 12]) expect(bpmGraphColor(value, 0xabcdef)).toBe(0xabcdef);
  });
});

describe('gaugeGraphColor', () => {
  it('reads a colour, black without one', () => {
    expect(gaugeGraphColor('ff8800')).toEqual({ color: 0xff8800, alpha: 1 });
    expect(gaugeGraphColor('#ff880033')).toEqual({ color: 0xff8800, alpha: 0.2 });
    expect(gaugeGraphColor(undefined)).toEqual({ color: 0, alpha: 1 });
    expect(gaugeGraphColor('red')).toEqual({ color: 0, alpha: 1 });
  });
});
