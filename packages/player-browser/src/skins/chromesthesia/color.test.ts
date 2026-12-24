import { describe, expect, it } from 'vite-plus/test';
import {
  SPECTRUM_STOPS,
  decodeChannel,
  encodeChannel,
  hexToLinear,
  linearToHex,
  mixLight,
  pointColor,
  textHue,
  spectrumColor,
  spectrumHex,
} from './color.ts';

describe('spectrumColor', () => {
  it('meets every stop', () => {
    for (const [at, color] of SPECTRUM_STOPS) {
      spectrumColor(at).forEach((channel, index) => expect(channel).toBeCloseTo(color[index]!, 6));
    }
  });

  it('runs from a warm bass to a cool treble', () => {
    const [lowR, , lowB] = spectrumColor(0);
    const [highR, highG] = spectrumColor(1);
    expect(lowR).toBeGreaterThan(lowB);
    expect(highG).toBeGreaterThan(highR);
  });

  it('clamps what lies outside the spectrum', () => {
    expect(spectrumColor(-1)).toEqual(spectrumColor(0));
    expect(spectrumColor(2)).toEqual(spectrumColor(1));
    expect(spectrumColor(Number.NaN)).toEqual(spectrumColor(0));
  });
});

describe('the sRGB encoding', () => {
  it('round-trips every byte', () => {
    for (let byte = 0; byte < 256; byte += 1) expect(encodeChannel(decodeChannel(byte))).toBe(byte);
  });

  it('round-trips a packed colour', () => {
    expect(linearToHex(hexToLinear(0x4f8dff))).toBe(0x4f8dff);
  });
});

describe('mixLight', () => {
  it('returns the ends as they are', () => {
    expect(mixLight(0x123456, 0xabcdef, 0)).toBe(0x123456);
    expect(mixLight(0x123456, 0xabcdef, 1)).toBe(0xabcdef);
  });

  it('mixes in linear light, so the middle of black and white is brighter than half the byte', () => {
    expect(mixLight(0x000000, 0xffffff, 0.5)).toBe(0xbcbcbc);
  });
});

describe('spectrumHex', () => {
  it('encodes the spectrum, lifted toward white', () => {
    expect(spectrumHex(0)).toBe(linearToHex(spectrumColor(0)));
    expect(spectrumHex(0.5, 1)).toBe(0xffffff);
  });
});

describe('pointColor', () => {
  it('holds hues and lifts to their range', () => {
    expect(pointColor(-1, 0.5)).toBe(pointColor(0, 0.5));
    expect(pointColor(2, 3)).toBe(pointColor(1, 1));
    expect(pointColor(0.2, 0.5)).not.toBe(pointColor(0.8, 0.5));
  });
});

describe('textHue', () => {
  it('keeps a text its hue, clear of both ends of the spectrum', () => {
    const hues = Array.from({ length: 200 }, (_, index) => textHue(`chart-${index}`));
    expect(textHue('chart-7')).toBe(hues[7]);
    expect(Math.min(...hues)).toBeGreaterThanOrEqual(0.08);
    expect(Math.max(...hues)).toBeLessThanOrEqual(0.92);
  });

  it('spreads similar texts over the whole of it', () => {
    const thirds = [0, 0, 0];
    for (let index = 0; index < 300; index += 1) {
      thirds[Math.min(2, Math.floor(((textHue(`a${index}`) - 0.08) / 0.84) * 3))]! += 1;
    }
    for (const third of thirds) expect(third).toBeGreaterThan(60);
  });
});
