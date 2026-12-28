import { parseBMS, parseBmson } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { detectBGAOverflow, readBGAOverflowDeclaration, resolveBGAOverflow } from './bga-overflow.ts';

const BMS_BASE = { baseWidth: 256, baseHeight: 256 };

const bmson = (overflow: unknown) =>
  parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { title: 't', init_bpm: 120, resolution: 240 },
      sound_channels: [],
      bga: { bga_header: [], bga_events: [], layer_events: [], poor_events: [], overflow },
    }),
  );

const OLD_EVIDENCE = {
  imagePaths: ['a.bmp', 'B.BMP'],
  imageSizes: [
    { width: 256, height: 256 },
    { width: 512, height: 256 },
  ],
  oldestFileTime: Date.UTC(2009, 3, 1),
};

describe('readBGAOverflowDeclaration', () => {
  test('reads #BGAOVERFLOW 0, 1 and Y in any case', () => {
    expect(readBGAOverflowDeclaration(parseBMS('#BGAOVERFLOW 0'))).toBeNull();
    expect(readBGAOverflowDeclaration(parseBMS('#BGAOVERFLOW 1'))).toEqual({ up: false, ...BMS_BASE });
    expect(readBGAOverflowDeclaration(parseBMS('#BGAOVERFLOW y'))).toEqual({ up: true, ...BMS_BASE });
  });

  test('says nothing without the header or with another value', () => {
    expect(readBGAOverflowDeclaration(parseBMS('#TITLE t'))).toBeUndefined();
    expect(readBGAOverflowDeclaration(parseBMS('#BGAOVERFLOW 2'))).toBeUndefined();
  });

  test('reads bmson bga.overflow as a boolean or an object', () => {
    expect(readBGAOverflowDeclaration(bmson(true))).toEqual({ up: false, ...BMS_BASE });
    expect(readBGAOverflowDeclaration(bmson(false))).toBeNull();
    expect(
      readBGAOverflowDeclaration(bmson({ enabled: true, base_width: 1280, base_height: 720, center: true })),
    ).toEqual({ up: true, baseWidth: 1280, baseHeight: 720 });
    expect(readBGAOverflowDeclaration(bmson({ enabled: true, base_width: -1 }))).toEqual({ up: false, ...BMS_BASE });
    expect(readBGAOverflowDeclaration(bmson({ enabled: false, center: true }))).toBeNull();
    expect(readBGAOverflowDeclaration(bmson({ center: true }))).toBeUndefined();
    expect(readBGAOverflowDeclaration(bmson('1'))).toBeUndefined();
  });
});

describe('detectBGAOverflow', () => {
  test('passes an old chart of .bmp files with a 256 x 256 image and a larger one', () => {
    expect(detectBGAOverflow(OLD_EVIDENCE)).toBe(true);
  });

  test('fails when one image is not a .bmp file', () => {
    expect(detectBGAOverflow({ ...OLD_EVIDENCE, imagePaths: ['a.bmp', 'movie.mpg'] })).toBe(false);
    expect(detectBGAOverflow({ ...OLD_EVIDENCE, imagePaths: [] })).toBe(false);
  });

  test('fails without both a 256 x 256 image and a larger one', () => {
    expect(detectBGAOverflow({ ...OLD_EVIDENCE, imageSizes: [{ width: 256, height: 256 }] })).toBe(false);
    expect(detectBGAOverflow({ ...OLD_EVIDENCE, imageSizes: [{ width: 512, height: 512 }] })).toBe(false);
    expect(
      detectBGAOverflow({
        ...OLD_EVIDENCE,
        imageSizes: [
          { width: 256, height: 256 },
          { width: 256, height: 300 },
        ],
      }),
    ).toBe(true);
  });

  test('fails when the oldest file is from 2011 or later, or its date is unknown', () => {
    expect(detectBGAOverflow({ ...OLD_EVIDENCE, oldestFileTime: Date.UTC(2010, 11, 31, 23) })).toBe(true);
    expect(detectBGAOverflow({ ...OLD_EVIDENCE, oldestFileTime: Date.UTC(2011, 0, 1) })).toBe(false);
    expect(detectBGAOverflow({ ...OLD_EVIDENCE, oldestFileTime: undefined })).toBe(false);
  });
});

describe('resolveBGAOverflow', () => {
  test('a declaration wins over the guess', () => {
    expect(resolveBGAOverflow(parseBMS('#BGAOVERFLOW 0'), OLD_EVIDENCE)).toBeUndefined();
    expect(resolveBGAOverflow(parseBMS('#BGAOVERFLOW Y'), { ...OLD_EVIDENCE, imagePaths: [] })).toEqual({
      up: true,
      ...BMS_BASE,
    });
  });

  test('guesses for a chart without a declaration', () => {
    expect(resolveBGAOverflow(parseBMS('#TITLE t'), OLD_EVIDENCE)).toEqual({ up: false, ...BMS_BASE });
    expect(resolveBGAOverflow(parseBMS('#TITLE t'), { ...OLD_EVIDENCE, oldestFileTime: undefined })).toBeUndefined();
  });
});
