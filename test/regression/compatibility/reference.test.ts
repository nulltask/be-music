import { mkdirSync, writeFileSync } from 'node:fs';
import { afterAll, expect, test } from 'vite-plus/test';
import { resolveChart } from '@be-music/chart-model';
import { command, observePlay } from '../../../packages/player-engine/src/core/characterization/harness.ts';
import { addScrollChanges, removeScrollChanges } from '../../../packages/player-engine/src/core/scroll-modifier.ts';
import { semanticsVersion, reference, prepare, audioEvents } from './fixtures.ts';
import { compareReference, type Observation } from './compare.ts';
import scroll from './beatoraja.json';
import { preparePlaybackChart } from '../../../packages/player-engine/src/core/bootstrap.ts';
import { buildBGATimeline, pickActiveBGACue } from '../../../packages/player-browser/src/chart/bga-timeline.ts';
import followup from './kaleidbeat-1.0.4-followup.json';
const nativeCases = [
  ...reference.cases.map((row) => ({
    ...row,
    kaleidBeat: followup.rechecked.find((next) => next.file === row.file)?.kaleidBeat ?? row.kaleidBeat,
  })),
  ...followup.additional,
];
test('fresh captures cover every original discrepancy and seven independent controls', () => {
  expect(followup.rechecked.map((c) => c.file).sort()).toEqual(
    reference.cases
      .filter((c) => !c.audioMatch)
      .map((c) => c.file)
      .sort(),
  );
  expect(new Set(nativeCases.map((c) => c.file)).size).toBe(32);
  expect(followup.additional).toHaveLength(7);
});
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
  expect(results).toHaveLength(nativeCases.length + scroll.cases.length + visualCases.length);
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
  expect(['match', 'resolved'], JSON.stringify({ player, file, ...result })).toContain(result.status);
}
async function schedule(file: string, source: object, native: boolean) {
  const { chart, conditionalChart } = prepare(file, source, undefined, native ? 'kaleidbeat-1.0.4' : undefined);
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
  return audioEvents(sounds);
}

test.each(reference.cases)('preserve default play for $file', async ({ file, source, beMusic }) => {
  expect(await schedule(file, source, false)).toEqual(audioEvents(beMusic));
});

test.each(nativeCases)('Kaleid Beat AUTO $file', async ({ file, source, kaleidBeat }) => {
  const actual = await schedule(file, source, true);
  // A recording cannot distinguish callback order within one simultaneous chord.
  // Sort each contiguous tie only, retaining onset order and duplicate tones.
  for (let start = 0; start < actual.length;) {
    let end = start + 1;
    while (end < actual.length && actual[end]!.timeUs === actual[start]!.timeUs) end++;
    const chord = actual.slice(start, end).sort((a, b) => Number(a.data) - Number(b.data));
    actual.splice(start, end - start, ...chord);
    start = end;
  }
  const old = reference.cases.find((c) => c.file === file);
  const expected = audioEvents(kaleidBeat);
  check(
    'Kaleid Beat ' + reference.kaleidBeatVersion,
    file,
    expected,
    old ? audioEvents(old.beMusic) : expected,
    actual,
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

// First non-black native BGA frame is 10, then the branch changes it at frame 15 (5 fps).
const visualCases = [
  { file: 'visauto.bms', auto: 1, bmpKey: '02' },
  { file: 'visbase.bms', auto: 0, bmpKey: '03' },
];
test.each(visualCases)('Kaleid Beat AUTO BGA $file', async ({ file, auto, bmpKey }) => {
  const lines = [
    '#TITLE time',
    '#BMP01 red.bmp',
    '#BMP02 green.bmp',
    '#BMP03 blue.bmp',
    '#00204:01',
    '#PLAYER 1',
    '#BPM 240',
    '#TOTAL 200',
    '#WAV01 0.wav',
    '#WAV02 1.wav',
    '#WAV03 2.wav',
    '#BPM01 120',
    '#BPM02 -120',
    '#STOP01 96',
    '#SCROLL01 2',
    '#00211:01',
    '#CONDITIONAL 3',
    '#WHEN AUTO==1',
    '#00311:02',
    '#00304:02',
    '#DEFAULT',
    '#00311:03',
    '#00304:03',
    '#ENDCONDITIONAL',
    '#00511:01',
    '#00612:01',
  ].map((line) => line.replace('AUTO==1', 'AUTO==' + auto));
  const { chart, conditionalChart } = prepare(file, lines, undefined, 'kaleidbeat-1.0.4');
  const preparedChart = preparePlaybackChart(resolveChart(chart), { conditionalChart });
  const actual: Observation[] = [];
  let timeline = buildBGATimeline(chart, preparedChart.resolvedChart.timing).base;
  preparedChart.onConditionalTimeline = (active) => {
    timeline = buildBGATimeline(active.source, active.timing).base;
  };
  const run = await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart, preparedChart },
    script: [],
    onFrame: (frame) => {
      const cue = pickActiveBGACue(timeline, frame.currentSeconds);
      if (cue && cue.bmpKey !== actual.at(-1)?.data) {
        expect(Math.abs(frame.currentSeconds - cue.seconds)).toBeLessThan(0.2);
        actual.push({ kind: 'visual', timeUs: Math.round(cue.seconds * 1e6), data: cue.bmpKey });
      }
    },
  });
  expect(run.outcome).toBe('completed');
  const expected: Observation[] = [
    { kind: 'visual', timeUs: 2000000, data: '01' },
    { kind: 'visual', timeUs: 3000000, data: bmpKey },
  ];
  check('Kaleid Beat ' + reference.kaleidBeatVersion, file + ' BGA', expected, expected, actual);
});
