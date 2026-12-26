import { describe, expect, it } from 'vite-plus/test';
import { makeSyntheticChartImage, SYNTHETIC_IMAGE_STAGEFILE_ID, syntheticImageId } from './images.ts';

describe('syntheticImageId', () => {
  it('reads a negative number, written as a number or as a string, and no other id', () => {
    expect([-110, '-111', '-100'].map(syntheticImageId)).toEqual([-110, -111, -100]);
    expect([0, 110, '110', 'banner', '-', '-1a', ''].map(syntheticImageId)).toEqual(Array(7).fill(undefined));
  });
});

describe('makeSyntheticChartImage', () => {
  it('spans the whole texture as one static, inert cell', () => {
    expect(makeSyntheticChartImage(SYNTHETIC_IMAGE_STAGEFILE_ID, 640, 480)).toEqual({
      id: SYNTHETIC_IMAGE_STAGEFILE_ID,
      src: 0,
      x: 0,
      y: 0,
      w: 640,
      h: 480,
      divx: 1,
      divy: 1,
      timer: 0,
      cycle: 0,
      ref: 0,
      len: 0,
      act: 0,
      click: 0,
      disapearLine: -1,
      isDisapearLineLinkLift: false,
      ifCodes: [],
    });
  });
});
