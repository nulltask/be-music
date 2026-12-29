import { resolvePlayChart } from './play-chart.ts';
import { test, expect } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import { verifyReplayChart } from '../replay/chart-verification.ts';
import {
  createPlayFingerprintDocument,
  computeChartFingerprint,
  computePlayFingerprint,
  resolveChart,
} from '@be-music/chart-model';
import { preparePlaybackChart } from './bootstrap.ts';
import { observePlay, tap } from './characterization/harness.ts';
import { simulateReplay, parseReplay, serializeReplay } from '../replay/index.ts';

function prepare(path: string, ...events: string[]) {
  return preparePlaybackChart(
    resolveChart(parseBMS(['#BPM 240', '#WAV01 a.wav', ...events].join('\n')), { chartPath: path }),
  );
}
test.each([
  ['song.bme', '26'],
  ['FP/song.bms', '17'],
  ['dir/pedal.bms', '17'],
])('binds %s channel %s separately from scratch', async (path, channel) => {
  const prepared = prepare(path, '#00111:01', '#00116:01', '#002' + channel + ':01');
  expect(prepared.laneDisplayMode).toBe('FOOTPEDAL');
  expect(prepared.laneBindings.map((lane) => lane.channel)).toEqual([
    '11',
    '12',
    '13',
    '14',
    '15',
    '18',
    '19',
    channel,
    '16',
  ]);
  expect(prepared.laneBindings.at(-2)).toMatchObject({ channel, side: '1P', isScratch: false });
  expect(prepared.inputTokenToChannels.get('b')).toEqual([channel]);
  for (const token of prepared.laneBindings.find((lane) => lane.channel === '16')!.inputTokens)
    expect(prepared.inputTokenToChannels.get(token)).not.toContain(channel);
  expect(prepared.scorableNotes).toHaveLength(3);
  expect(prepared.scorableNotes.at(-1)?.endSeconds).toBeUndefined();
  const played = await observePlay({
    driver: 'manual',
    chart: prepared.resolvedChart.source,
    options: { preparedChart: prepared },
    script: [...tap(1000, ['11', '16']), ...tap(2000, channel)],
  });
  expect(played.summary).toMatchObject({ perfect: 3, poor: 0 });
  const replay = parseReplay(serializeReplay(played.replay!));
  expect(replay.chart.laneMode).toBe('FOOTPEDAL');
  const source = prepared.resolvedChart.source;
  const document = createPlayFingerprintDocument(source, { chartPath: path });
  expect(document.footPedalChannel).toBe(channel);
  expect(replay.chart.playFingerprint).toBe(computePlayFingerprint(source, { chartPath: path }));
  expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
  for (const ruleset of ['lr2', 'beatoraja'] as const) expect(simulateReplay(replay, { ruleset }).judge.pgreat).toBe(3);
});
test('57 keeps its long-note tail', () => {
  const prepared = prepare('FP.bms', '#00111:01', '#00257:0101');
  expect(prepared.scorableNotes.at(-1)).toMatchObject({ channel: '17', endSeconds: 2.5 });
});
test('PMS, ordinary FREE ZONE, DP and a lone second scratch stay distinct', () => {
  expect(prepare('fp.pms', '#00117:01').laneDisplayMode).toContain('9 KEY');
  expect(prepare('song.bms', '#00117:01').activeFreeZoneChannels.has('17')).toBe(true);
  for (const events of [['#00111:01', '#00126:01', '#00121:01'], ['#00126:01'], ['#00117:01', '#00121:01']])
    expect(prepare('pedal.bms', ...events).laneDisplayMode).not.toBe('FOOTPEDAL');
});

test('a moved chart follows the recorded mode and custom pedal token', () => {
  const chart = parseBMS('#BPM 240\n#00111:01\n#00217:01');
  const legacy = resolveChart(chart, { chartPath: 'FP/chart.bms', recordedLaneMode: '5 KEY SP' });
  expect(legacy.footPedalChannel).toBeUndefined();
  const moved = resolveChart(chart, { chartPath: 'chart.bms', recordedLaneMode: 'FOOTPEDAL' });
  const prepared = preparePlaybackChart(moved, { laneKeys: { beat: { fp: ['p'] } } });
  expect(prepared.inputTokenToChannels.get('p')).toEqual(['17']);
  expect(computePlayFingerprint(chart, { chartPath: 'chart.bms' })).not.toBe(
    computePlayFingerprint(chart, { chartPath: 'FP/chart.bms' }),
  );
});

test('the dedicated pedal layout keeps its keys separate from DP and honors swaps', () => {
  const source = resolveChart(parseBMS('#BPM 240\n#00111:01\n#00226:01'));
  const prepared = preparePlaybackChart(source, {
    laneKeys: { beat: { '11': ['a'] }, footPedal: { '11': ['b'], fp: ['z'] } },
  });
  expect(prepared.inputTokenToChannels.get('z')).toEqual(['26']);
  expect(prepared.inputTokenToChannels.get('b')).toEqual(['11']);
  expect(prepared.inputTokenToChannels.has('a')).toBe(false);
});

test.each(['17', '26'])(
  'pedal %s stays on its own lane under mirror, scratch shuffle and DP options',
  async (channel) => {
    const { arrangeChartLanes } = await import('../lane-arrangement.ts');
    for (const random1P of ['MIRROR', 'RANDOM', 'S-RANDOM'] as const) {
      const prepared = prepare('FP.bms', '#00111:01', '#00216:01', '#003' + channel + ':01');
      arrangeChartLanes(prepared, {
        selection: { random1P, random2P: 'RANDOM', lr2RandomScratch2P: true },
        dpFlip: true,
        randomSeed1P: '1234',
        randomSeed2P: '4321',
        random: () => 0,
      });
      expect(prepared.notes.at(-1)?.channel).toBe(channel);
      expect(prepared.notes.every((note) => prepared.laneBindings.some((lane) => lane.channel === note.channel))).toBe(
        true,
      );
      if (random1P === 'MIRROR') expect(prepared.notes[0]?.channel).toBe('19');
    }
  },
);

test.each([
  [undefined, '11', false, '5 KEY DP'],
  [1, '11', false, '5 KEY DP'],
  [2, '11', false, '5 KEY DP'],
  [3, '11', false, 'FOOTPEDAL'],
  [1, '19', false, '14 KEY DP'],
  [3, '19', false, 'FOOTPEDAL'],
  [3, '11', true, '5 KEY DP'],
] as const)('KaleidBeat 1.0.4 PLAYER %s, key %s, additional 2P key %s', async (player, key, second, mode) => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#WAV01 a.wav',
      player ? '#PLAYER ' + player : '',
      '#002' + key + ':01',
      '#00326:01',
      '#00416:01',
      second ? '#00421:01' : '',
      '#00511:01',
      '#00612:01',
    ].join('\n'),
  );
  const { chart } = resolvePlayChart(source, { chartCompatibility: 'kaleidbeat-1.0.4', conditionalBranches: true });
  const prepared = preparePlaybackChart(resolveChart(chart));
  expect(prepared.laneDisplayMode).toBe(mode);
  expect(prepared.laneBindings.find((lane) => lane.channel === '26')).toMatchObject(
    mode === 'FOOTPEDAL' ? { side: '1P', isScratch: false } : { side: '2P', isScratch: true },
  );
  const played = await observePlay({
    driver: 'manual',
    chart,
    options: { preparedChart: prepared },
    script: [
      ...tap(2000, key),
      ...tap(3000, '26'),
      ...tap(4000, second ? ['16', '21'] : ['16']),
      ...tap(5000, '11'),
      ...tap(6000, '12'),
    ],
  });
  expect(played.summary?.perfect).toBe(second ? 6 : 5);
  const replay = parseReplay(serializeReplay(played.replay!));
  expect(replay.chart.laneMode).toBe(mode);
  const document = createPlayFingerprintDocument(chart, { chartPath: 'song.bms' });
  expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
  for (const ruleset of ['lr2', 'beatoraja'] as const)
    expect(simulateReplay(replay, { ruleset }).judge.pgreat).toBe(played.summary?.perfect);
  if (!second) {
    expect(resolveChart(source).footPedalChannel).toBe('26');
    expect(
      computePlayFingerprint(chart, { chartPath: 'song.bms' }) ===
        computePlayFingerprint(source, { chartPath: 'song.bms' }),
    ).toBe(mode === 'FOOTPEDAL');
  }
});

test('a pedal on 17 stays one in the branches of a conditional block, and a FREE ZONE stays a FREE ZONE', () => {
  const text = (body: string) =>
    ['#BPM 240', '#WAV01 a.wav', '#00111:01', '#00116:01', '#00118:01', ...body.split(' ')].join('\n');
  const inBranch = (body: string, path: string) => {
    const { chart, conditionalChart } = resolvePlayChart(
      parseBMS(text(body).replace('CONDITIONAL', 'CONDITIONAL 3').replace('WHEN', 'WHEN COMBO>=0')),
      { conditionalBranches: true },
    );
    // The browser hands the preparation the extension only.
    const prepared = preparePlaybackChart(resolveChart(chart, { chartPath: path }), {
      laneModeExtension: '.bms',
      conditionalChart: conditionalChart!,
    });
    return {
      lane: prepared.laneDisplayMode,
      notes: prepared.scorableNotes
        .filter((note) => note.event.prepared?.conditional?.branch === 0)
        .map((note) => note.channel),
      longNotes: prepared.scorableNotes.filter((note) => note.endSeconds !== undefined).length,
    };
  };
  const branch = '#CONDITIONAL #WHEN #00317:01 #DEFAULT #00311:01 #ENDCONDITIONAL';
  expect(inBranch(`#00217:01 ${branch}`, 'FP/song.bms')).toEqual({ lane: 'FOOTPEDAL', notes: ['17'], longNotes: 0 });
  // The lanes are those of the default chart, which has no pedal here.
  expect(inBranch(branch, 'FP/song.bms').lane).toBe('7 KEY SP');
  expect(inBranch(branch, 'FP/song.bms')).toEqual(inBranch(branch, 'song.bms'));
});

test.each([
  [
    'the branch without the pedal',
    { body: '#RANDOM 2 #IF 1 #00217:01 #ENDIF #IF 2 #00212:01 #ENDIF', draw: 0.9 },
    '5 KEY SP',
  ],
  ['a battle that drops the pedal lane', { body: '#00217:01', battleMode: 'BATTLE-AS' }, '5 KEY DP'],
] as const)('fingerprints %s by the path of its chart', async (_name, play, laneMode) => {
  const path = 'FP/song.bms';
  const source = parseBMS(
    ['#BPM 240', '#WAV01 a.wav', '#00111:01', '#00116:01', play.body.replaceAll(' #', '\n#')].join('\n'),
  );
  const { chart, randomDraws } = resolvePlayChart(source, { random: () => ('draw' in play ? play.draw : 0) });
  const prepared = preparePlaybackChart(resolveChart(chart, { chartPath: path, randomDraws }), {
    laneModeExtension: '.bms',
    ...('battleMode' in play ? { battleMode: play.battleMode } : {}),
  });
  const { replay } = await observePlay({
    driver: 'manual',
    chart,
    options: { preparedChart: prepared, randomDraws, recordReplay: { sourceChart: source, chartPath: path } },
    script: tap(1000, '11'),
  });
  expect(replay!.chart.laneMode).toBe(laneMode);
  expect(replay!.chart.chartFingerprint).toBe(computeChartFingerprint(source, { chartPath: path }));
  expect(replay!.chart.playFingerprint).toBe(computePlayFingerprint(chart, { chartPath: path }));
  expect(JSON.stringify(replay)).not.toContain(path);
});
