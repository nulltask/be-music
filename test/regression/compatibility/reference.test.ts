import { mkdirSync, writeFileSync } from 'node:fs';
import { afterAll, expect, test } from 'vite-plus/test';
import { resolveChart } from '@be-music/chart-model';
import { command, observePlay } from '../../../packages/player-engine/src/core/characterization/harness.ts';
import { addScrollChanges, removeScrollChanges } from '../../../packages/player-engine/src/core/scroll-modifier.ts';
import { semanticsVersion, reference, prepare, audioEvents } from './fixtures.ts';
import { compareReference, type Observation } from './compare.ts';
import scroll from './beatoraja.json';

const results: (ReturnType<typeof compareReference> & { player: string; file: string; audioToleranceUs: number })[] =
  [];
afterAll(() => {
  if (process.env.npm_lifecycle_event !== 'test:compatibility') return;
  const dir = 'tmp/compatibility';
  mkdirSync(dir, { recursive: true });
  const rows = [
    '| Reference | Chart and mode | Status | Reference differences | Baseline differences |',
    '| --- | --- | --- | ---: | ---: |',
  ];
  for (const r of results)
    rows.push(['', r.player, r.file, r.status, r.native.length, r.changes.length, ''].join(' | ').trim());
  writeFileSync(dir + '/matrix.md', rows.join('\n') + '\n');
  writeFileSync(
    dir + '/report.json',
    JSON.stringify({ semanticsVersion, beMusicAudioBaseline: reference.beMusicCommit, results }, null, 2) + '\n',
  );
  expect(results).toHaveLength(reference.cases.length + scroll.cases.length);
});

function check(
  player: string,
  file: string,
  expected: Observation[],
  baseline: Observation[],
  actual: Observation[],
  audio = 0,
) {
  const result = compareReference(expected, baseline, actual, { audio });
  results.push({ player, file, audioToleranceUs: audio, ...result });
  expect(['match', 'known'], JSON.stringify({ player, file, ...result })).toContain(result.status);
}
test.each(reference.cases)('Kaleid Beat AUTO $file', async ({ file, source, kaleidBeat, beMusic }) => {
  const { chart, conditionalChart } = prepare(file, source);
  const sounds: number[][] = [];
  const tones = new Map([
    ['0.wav', 440],
    ['1.wav', 660],
    ['2.wav', 880],
  ]);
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
        const hz = tones.get(name);
        if (!hz) throw new Error('Unknown test tone ' + name);
        sounds.push([t, hz]);
      },
    },
  });
  expect.soft(run.outcome).toBe('completed');
  check(
    'Kaleid Beat ' + reference.kaleidBeatVersion,
    file,
    audioEvents(kaleidBeat),
    audioEvents(beMusic),
    audioEvents(sounds),
    999,
  );
});
function points(rows: number[][], assist: string): Observation[] {
  const events = rows.map<Observation>(([timeUs, ...data]) => ({ kind: 'state', timeUs, data }));
  return [{ kind: 'state', timeUs: 0, data: { assist } }, ...events];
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
  const expected = points(rows, assist);
  check(
    'beatoraja ' + scroll.commit,
    file + ' ' + mode,
    expected,
    expected,
    points(actual, mode === 'REMOVE' && changed ? 'LIGHT_ASSIST' : 'NONE'),
  );
});
