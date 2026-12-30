import { expect, test } from 'vite-plus/test';
import { resolveChart } from '@be-music/chart-model';
import { parseBMS, resolveBMSControlFlow } from '@be-music/chart-parser';
import { prepare, pair, boundary, reference, audioEvents } from './fixtures.ts';
import { differences } from './compare.ts';

test('the captured corpus has a unique, nonempty, consistent baseline for every recording', () => {
  expect(reference.kaleidBeatVersion).toBe('1.0.4');
  expect(reference.columns).toEqual(['seconds', 'frequencyHz']);
  expect(reference.cases).toHaveLength(25);
  expect(new Set(reference.cases.map((c) => c.file)).size).toBe(reference.cases.length);
  for (const row of reference.cases) {
    expect(row.kaleidBeat.length).toBeGreaterThan(0);
    expect(row.beMusic.length).toBeGreaterThan(0);
    expect(
      differences(audioEvents(row.kaleidBeat), audioEvents(row.beMusic), { audio: 999 }).length === 0,
      row.file,
    ).toBe(row.audioMatch);
  }
  expect(() => audioEvents([[NaN, 440]])).toThrow();
});
test('equivalent BMS and bmson have the same lanes, beats and times', () => {
  for (const [file, source] of Object.entries(pair)) {
    const { chart } = prepare(file, source);
    expect(resolveChart(chart).notes.map((n) => [n.channel, n.beat, n.seconds])).toEqual([
      ['11', 4, 1],
      ['12', 10, 3],
    ]);
  }
});
test('a malformed condition falls through and duplicate defaults keep the first branch', () => {
  const { chart } = prepare('broken.bms', [
    '#BPM 240',
    '#CONDITIONAL 1',
    '#WHEN COMBO??',
    '#00111:01',
    '#DEFAULT',
    '#00112:01',
    '#DEFAULT',
    '#00113:01',
    '#ENDCONDITIONAL',
  ]);
  expect(chart.events.map((e) => e.channel)).toEqual(['12']);
  const missing = resolveBMSControlFlow(parseBMS('#CONDITIONAL 1\n#WHEN AUTO==1\n#00111:01\n#ENDCONDITIONAL'));
  expect(missing.events).toEqual([]);
  expect(missing.diagnostics).toContainEqual(expect.objectContaining({ code: 'unsupported-conditional' }));
});
test('static draws preserve the dynamic block and the conflicting A6 cues', () => {
  const { conditionalChart, randomDraws } = prepare('boundary.bms', boundary);
  expect(randomDraws).toHaveLength(1);
  expect(conditionalChart?.prepared?.conditionalBlocks).toHaveLength(1);
  expect(conditionalChart?.events.filter((e) => e.channel === 'A6').map((e) => e.value)).toEqual(['01', '02', '02']);
});
