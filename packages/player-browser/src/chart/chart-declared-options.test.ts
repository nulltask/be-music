import { createEmptyJSON } from '@be-music/chart-source';
import { expect, test } from 'vite-plus/test';
import { chartDeclaredOptions } from './chart-declared-options.ts';

test('the display aids a chart declares are read once per chart, and none without a chart', () => {
  expect(chartDeclaredOptions(undefined)).toEqual({
    constant: false,
    forecast: false,
    displayInvisible: false,
    strictMine: false,
  });
  const json = createEmptyJSON('bms');
  json.bms.options = ['CONSTANT forecast'];
  const options = chartDeclaredOptions(json);
  expect(options).toEqual({ constant: true, forecast: true, displayInvisible: false, strictMine: false });
  expect(chartDeclaredOptions(json)).toBe(options);
  expect(chartDeclaredOptions(createEmptyJSON('bms')).constant).toBe(false);
});
