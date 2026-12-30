import { expect, test } from 'vite-plus/test';
import { parseBMS, parseBmson } from '@be-music/chart-parser';
import { resolveChart } from '@be-music/chart-model';
import { resolvePlayChart } from './play-chart.ts';

const native = { chartCompatibility: 'kaleidbeat-1.0.4', conditionalBranches: true } as const;
test('profile does not change the source or remove timing outside a block', () => {
  const source = parseBMS(
    '#BPM 240\n#4K\n#00103:78\n#CONDITIONAL 2\n#WHEN AUTO==1\n#00203:F0\n#00211:01\n#DEFAULT\n#00202:0.5\n#ENDCONDITIONAL\n#00311:01',
  );
  const copy = structuredClone(source);
  const result = resolvePlayChart(source, native);
  expect(result.chart.bms.keyMode).toBeUndefined();
  expect(result.conditionalChart?.events.filter((e) => e.channel === '03').map((e) => e.measure)).toEqual([1]);
  expect(resolveChart(result.chart).notes.at(-1)?.seconds).toBe(5);
  expect(source).toEqual(copy);
  expect(resolvePlayChart(source).chart.bms.keyMode).toBe(4);
});
test('nested opening is ignored and the first end closes the block', () => {
  const source = parseBMS(
    '#BPM 120\n#CONDITIONAL 1\n#WHEN AUTO==1\n#00111:01\n#CONDITIONAL 2\n#WHEN AUTO==1\n#00211:02\n#ENDCONDITIONAL\n#DEFAULT\n#00311:03\n#ENDCONDITIONAL',
  );
  const { conditionalChart, chart } = resolvePlayChart(source, native);
  expect(conditionalChart?.prepared?.conditionalBlocks).toMatchObject([
    { measure: 1, branches: [{ when: 'AUTO==1' }, { when: 'AUTO==1' }] },
  ]);
  expect(chart.events.map((e) => e.measure)).toEqual([3]);
});
test('a full row keeps the pedal and PMS exceptions', () => {
  const source = parseBMS(['#BPM 120', ...Array.from({ length: 9 }, (_, i) => '#0011' + (i + 1) + ':01')].join('\n'));
  for (const [chartPath, count] of [
    ['keys.bms', 8],
    ['keys.pms', 9],
    ['pedal.bms', 9],
  ] as const) {
    const { chart } = resolvePlayChart(source, { ...native, chartPath });
    expect(chart.events).toHaveLength(count);
  }
});
test('bmson keeps global timing while dropping default branch timing', () => {
  const source = parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { init_bpm: 240, resolution: 240 },
      bpm_events: [{ y: 960, bpm: 120 }],
      conditional_blocks: [{ y: 1920, branches: [{ default: true, bpm_events: [{ y: 1920, bpm: 60 }] }] }],
    }),
  );
  for (const conditionalBranches of [true, false]) {
    const { chart } = resolvePlayChart(source, { ...native, conditionalBranches });
    expect(resolveChart(chart).timing.bpmAtBeat(12)).toBe(120);
  }
});
