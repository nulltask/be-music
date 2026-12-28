import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { resolveBMSSubartist } from './subartist.ts';

function chartWith(extras: Record<string, string>) {
  const json = createEmptyJSON('bms');
  json.metadata.extras = extras;
  return json;
}

describe('resolveBMSSubartist', () => {
  test('reads #SUBARTIST', () => {
    expect(resolveBMSSubartist(chartWith({ SUBARTIST: 'obj: someone' }))).toBe('obj: someone');
  });

  test('falls back on #MAKER', () => {
    expect(resolveBMSSubartist(chartWith({ MAKER: 'chart maker' }))).toBe('chart maker');
  });

  test('prefers #SUBARTIST over #MAKER', () => {
    expect(resolveBMSSubartist(chartWith({ SUBARTIST: 'sub', MAKER: 'maker' }))).toBe('sub');
  });

  test('is undefined without either header', () => {
    expect(resolveBMSSubartist(chartWith({}))).toBeUndefined();
  });
});
