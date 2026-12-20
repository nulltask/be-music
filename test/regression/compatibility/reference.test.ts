import { expect, test } from 'vite-plus/test';
import { resolveChart } from '@be-music/chart-model';
import { command, observePlay } from '../../../packages/player-engine/src/core/characterization/harness.ts';
import { addScrollChanges, removeScrollChanges } from '../../../packages/player-engine/src/core/scroll-modifier.ts';
import { reference, prepare, audioEvents } from './fixtures.ts';
import { compareReference, type Observation } from './compare.ts';
import scroll from './beatoraja.json';

function check(
  player: string,
  file: string,
  expected: Observation[],
  baseline: Observation[],
  actual: Observation[],
  audio = 0,
) {
  const result = compareReference(expected, baseline, actual, { audio });
  expect(['match', 'known'], JSON.stringify({ player, file, ...result })).toContain(result.status);
}
test.each(reference.cases)('Kaleid Beat AUTO $file', async ({ file, source, kaleidBeat, beMusic }) => {
  const { chart, conditionalChart } = prepare(file, source);
  const sounds: number[][] = [];
  const run = await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart, laneModeExtension: file },
    script: [command(16000, { kind: 'interrupt', reason: 'escape' })],
    audio: {
      writeAheadMs: 250,
      schedulesAhead: true,
      onSchedule: (event, t) => {
        const name = chart.resources.wav[event.value];
        const hz = new Map([
          ['0.wav', 440],
          ['1.wav', 660],
          ['2.wav', 880],
        ]).get(name);
        if (!hz) throw new Error('Unknown test tone ' + name);
        sounds.push([t, hz]);
      },
    },
  });
  expect(run.outcome).toBe('completed');
  check(
    'Kaleid Beat ' + reference.kaleidBeatVersion,
    file,
    audioEvents(kaleidBeat),
    audioEvents(beMusic),
    audioEvents(sounds),
    999,
  );
});
function points(rows: number[][]): Observation[] {
  return rows.map(([timeUs, ...data]) => ({ kind: 'state', timeUs, data }));
}
test.each(scroll.cases)('beatoraja $mode $file', ({ file, mode, points: rows, assist }) => {
  const source = resolveChart(prepare(file, scroll.sources[file as keyof typeof scroll.sources]).chart);
  const { chart, changed } =
    mode === 'REMOVE'
      ? removeScrollChanges(source)
      : addScrollChanges(source, { section: 2, rate: 0, random: () => 0.1 });
  const { timing } = chart;
  const actual = chart.barLines
    .slice(0, 6)
    .map((beat) => [
      Math.round(timing.beatToSeconds(beat) * 1e6),
      beat,
      timing.bpmAtBeat(beat),
      Math.round((timing.stopPoints.find((p) => p.beat === beat)?.seconds ?? 0) * 1e6),
      chart.scroll.filter((p) => p.beat <= beat).at(-1)?.speed ?? 1,
    ]);
  expect(mode === 'REMOVE' && changed ? 'LIGHT_ASSIST' : 'NONE').toBe(assist);
  check('beatoraja ' + scroll.commit, file + ' ' + mode, points(rows), points(rows), points(actual));
});
