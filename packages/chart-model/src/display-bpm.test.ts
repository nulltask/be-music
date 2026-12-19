import { parseBMS, parseBmson } from '@be-music/chart-parser';
import { stringifyBmson, stringifyBMS } from '@be-music/chart-writer';
import { expect, test } from 'vite-plus/test';
import { resolveChart, computePlayFingerprint } from './index.ts';

test('the selection BPM survives conversion without changing the timing or play fingerprint', () => {
  const body = '#BPM 120\n#WAV01 a.wav\n#00111:01\n#00203:F0\n#00311:01';
  const source = parseBMS('#DISPLAYBPM 130\n#DISPLAYBPM 150\n' + body);
  const converted = parseBmson(stringifyBmson(source));
  for (const chart of [source, converted, parseBMS(stringifyBMS(converted))]) {
    expect(chart.bms.displayBPM).toBe('150');
    expect(chart.metadata.bpm).toBe(120);
    expect(resolveChart(chart).notes.map((n) => n.seconds)).toEqual([2, 5]);
  }
  const options = { chartPath: undefined };
  expect(computePlayFingerprint(source, options)).toBe(computePlayFingerprint(parseBMS(body), options));
});
