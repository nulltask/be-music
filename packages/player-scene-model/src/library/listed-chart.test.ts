import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { makeChartWith } from '../test-support/library.ts';
import { resolveLibraryChartKeyMode, resolveLibraryChartPlayVariant } from './key-mode.ts';
import { resolveListedChart } from './listed-chart.ts';

const CONDITIONAL = parseChart(
  ['#00111:01', '#CONDITIONAL 2', '#WHEN MISS>=1', '#00222:01', '#DEFAULT', '#00218:01', '#ENDCONDITIONAL'].join('\n'),
  'bms',
);

describe('resolveListedChart', () => {
  test('returns a chart without #CONDITIONAL as it is', () => {
    const chart = parseChart('#RANDOM 2\n#IF 1\n#00118:01\n#ENDIF\n#ENDRANDOM\n#00111:01', 'bms');
    expect(resolveListedChart(chart)).toBe(chart);
  });

  test('reads the #DEFAULT branches, resolved once per chart', () => {
    const listed = resolveListedChart(CONDITIONAL);
    expect(listed.events.map((event) => event.channel)).toEqual(['11', '18']);
    expect(resolveListedChart(CONDITIONAL)).toBe(listed);
    expect(resolveListedChart(listed)).toBe(listed);
    expect(CONDITIONAL.events.map((event) => event.channel)).toEqual(['11']);
  });

  test('a lane used only in a #DEFAULT branch counts toward the play variant and key mode', () => {
    const entry = { ...makeChartWith('chart', 'Song', { chartPath: 'Song/main.bms' }), chart: CONDITIONAL };
    expect(resolveLibraryChartPlayVariant(entry)).toBe('7');
    expect(resolveLibraryChartKeyMode(entry)).toBe(7);
  });
});
