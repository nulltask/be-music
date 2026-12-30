import { DecideSession } from '../decide/decide-session.ts';
import { PlaySession } from './play-session.ts';
import type { LibraryChart } from '@be-music/player-scene-model';
import { resolveChart, type ChartPlayVariant } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { autoPlay, preparePlaybackChart, resolvePlayChart } from '@be-music/player-engine';
import {
  createReplayRecorder,
  parseReplay,
  serializeReplay,
  type BeMusicReplay,
  resolveReplayArrangedNotes,
} from '@be-music/player-engine/replay';
import { createEmptyScore } from '@be-music/player-engine/ruleset';
import { applyReplayArrangement } from '../../chart/replay-arrangement.ts';

import { describe, expect, test } from 'vite-plus/test';
import { applyRandomMode, arrangeChartLanes, resolveLaneOptionChannels } from '@be-music/player-engine/lanes';
import { extractChartExtension, prepareChart } from './play-chart.ts';

/** A seeded random (mulberry32), so every draw is the same on every run. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const KEYS_1P = resolveLaneOptionChannels('1P', '7');

describe('extractChartExtension', () => {
  test('returns the chart file extension, lowercased', () => {
    expect(extractChartExtension('Songs/A/main.PMS')).toBe('.pms');
    expect(extractChartExtension('Songs\\A\\main.bme')).toBe('.bme');
  });

  test('ignores dots in folder names and paths without an extension', () => {
    expect(extractChartExtension('Songs/Bok.fps/01')).toBeUndefined();
    expect(extractChartExtension('main.')).toBeUndefined();
    expect(extractChartExtension('')).toBeUndefined();
    expect(extractChartExtension(undefined)).toBeUndefined();
  });
});

test('recorded arrangements preserve the resolved full-mode placement and old sparse placements', () => {
  const json = parseChart('#BPM 120\n#LNOBJ AA\n#00012:0001\n#00112:00AA', 'bms');
  const prepare = () => preparePlaybackChart(resolveChart(json, { playVariant: '7' as ChartPlayVariant }));
  const chart = prepare();
  applyRandomMode(chart.notes, resolveLaneOptionChannels('1P', '7'), 'MIRROR', seededRandom(1));
  const replay = createReplayRecorder({
    json,
    chart,
    play: { mode: 'auto', autoScratch: { p1: false, p2: false }, randomLane: { p1: 'MIRROR' } },
  }).finalize({ summary: { ...createEmptyScore(1), fast: 0, slow: 0 } });
  expect(replay.chart.notes).toMatchObject([{ channel: '18', timeUs: 1_000_000, endTimeUs: 3_000_000 }]);
  const target = prepare();
  expect(applyReplayArrangement(replay.chart.notes, target)).toEqual({ ok: true });
  expect(target.notes[0]!.channel).toBe('18');
  // Historical files already store the exact channels; do not re-roll their old subset MIRROR.
  const oldNotes = replay.chart.notes.map((note) => ({ ...note, channel: '12' }));
  const oldTarget = prepare();
  expect(applyReplayArrangement(oldNotes, oldTarget)).toEqual({ ok: true });
  expect(oldTarget.notes[0]!.channel).toBe('12');
});

test('R-RANDOM keeps LN ends, both DP sides and recorded arrangements stable', () => {
  const json = parseChart('#BPM 120\n#PLAYER 3\n#LNOBJ AA\n#00012:0001\n#00112:00AA\n#00022:0001\n#00122:00AA', 'bms');
  const prepare = () => preparePlaybackChart(resolveChart(json, { playVariant: '14' }));
  const chart = prepare();
  for (const side of ['1P', '2P'] as const)
    applyRandomMode(
      chart.notes,
      resolveLaneOptionChannels(side, '14'),
      'R-RANDOM',
      seededRandom(side === '1P' ? 1 : 2),
      { ruleset: 'beatoraja' },
    );
  const replay = createReplayRecorder({
    json,
    chart,
    play: { mode: 'auto', autoScratch: { p1: false, p2: false }, randomLane: { p1: 'R-RANDOM', p2: 'R-RANDOM' } },
  }).finalize({ summary: { ...createEmptyScore(2), fast: 0, slow: 0 } });
  const target = prepare();
  expect(applyReplayArrangement(replay.chart.notes, target)).toEqual({ ok: true });
  expect(target.notes.map(({ channel, seconds, endSeconds }) => ({ channel, seconds, endSeconds }))).toEqual(
    chart.notes.map(({ channel, seconds, endSeconds }) => ({ channel, seconds, endSeconds })),
  );
  expect(chart.notes.every((note) => note.endSeconds !== undefined)).toBe(true);
  expect(chart.notes[0]!.channel).toMatch(/^1/);
  expect(chart.notes[1]!.channel).toMatch(/^2/);
});

test('a replay of a DP FLIP play brings the FREE ZONE columns back on the side it moved them to', () => {
  const json = parseChart(
    ['#PLAYER 3', '#BPM 120', '#00111:01', '#00121:01', '#00116:01', '#00117:01', '#002SF:01', '#00216:01'].join('\n'),
    'bms',
  );
  const prepare = () => preparePlaybackChart(resolveChart(json, { playVariant: '14' }));
  const chart = prepare();
  arrangeChartLanes(chart, { selection: {}, dpFlip: true, random: () => 0 });
  const replay = createReplayRecorder({
    json,
    chart,
    play: { mode: 'auto', autoScratch: { p1: false, p2: false } },
  }).finalize({
    summary: { ...createEmptyScore(1), fast: 0, slow: 0 },
  });
  expect(replay.chart.notes.filter((note) => note.type === 'freezone')).toMatchObject([
    { channel: '27', sourceChannel: '17', timeUs: 2_000_000 },
    { channel: '27', sourceChannel: '17', timeUs: 4_000_000, zone: true },
  ]);
  const target = prepare();
  expect(applyReplayArrangement(replay.chart.notes, target)).toEqual({ ok: true });
  expect(target.notes.map((note) => note.channel)).toEqual(chart.notes.map((note) => note.channel));
  expect(target.activeFreeZoneChannels).toEqual(new Set(['27']));
});

test('RANDOM-EX records the effective LN placement for replay without re-rolling', () => {
  const json = parseChart('#BPM 120\n#LNOBJ AA\n#00012:0001\n#00112:00AA', 'bms');
  const prepare = () => preparePlaybackChart(resolveChart(json, { playVariant: '7' }));
  const chart = prepare();
  applyRandomMode(chart.notes, KEYS_1P, 'RANDOM-EX', () => 0.99, { ruleset: 'beatoraja', scratchLanes: ['16'] });
  const replay = createReplayRecorder({
    json,
    chart,
    play: { mode: 'auto', autoScratch: { p1: false, p2: false }, randomLane: { p1: 'RANDOM-EX' } },
  }).finalize({ summary: { ...createEmptyScore(1), fast: 0, slow: 0 } });
  const target = prepare();
  expect(applyReplayArrangement(replay.chart.notes, target)).toEqual({ ok: true });
  expect(target.notes.map(({ channel, endSeconds }) => ({ channel, endSeconds }))).toEqual(
    chart.notes.map(({ channel, endSeconds }) => ({ channel, endSeconds })),
  );
});

test.each([
  ['1P', 'S-RANDOM'],
  ['2P', 'S-RANDOM'],
  ['1P', 'CONVERGE'],
  ['2P', 'CONVERGE'],
] as const)('LR2 14 KEY %s %s follows the sorted BMS object order', (side, mode) => {
  const right = side === '2P';
  const scratch = right ? '26' : '16';
  const key = right ? '21' : '11';
  const lanes = resolveLaneOptionChannels(side, '14');
  const far = right ? 1 : 4;
  const near = right ? 4 : 0;
  for (const [pattern, expected] of [
    ['01', near],
    ['0001', far],
  ] as const) {
    const json = parseChart(
      `#BPM 120\n#PLAYER 3\n#001${scratch}:${pattern}\n#001${key}:${pattern}\n#00219:01\n#00229:01`,
      'bms',
    );
    const entry: LibraryChart = {
      id: 'scratch-order',
      sourceId: 'scratch-order',
      sourceLabel: 'Scratch order',
      sourceKind: 'directory',
      chartPath: 'scratch-order.bms',
      directoryLabel: '',
      fileLabel: 'scratch-order.bms',
      title: 'Scratch order',
      totalNotes: 4,
      chart: json,
    };
    const play = new PlaySession({
      judgeRuleset: 'lr2',
      ...(right
        ? { random2P: mode, randomSeed2P: '74', randomFixedLane2P: far }
        : { random1P: mode, randomSeed1P: '48', randomFixedLane1P: far + 1 }),
    });
    play.chart = entry;
    prepareChart(play, entry);
    expect(play.resolvedPlayChart?.playVariant).toBe('14');
    expect(play.notes.find((note) => note.event.channel === key)?.channel).toBe(lanes[expected]);
    expect(play.notes.find((note) => note.event.channel === scratch)?.channel).toBe(scratch);
  }
});

test.each([
  ['lr2', 'lr2:S-RANDOM'],
  ['beatoraja', 'lr2:S-RANDOM'],
  ['dx', 'lr2:S-RANDOM'],
  ['dx', 'S-RANDOM'],
] as const)('%s judging runs LR2 14 KEY scratch avoidance for %s', (ruleset, mode) => {
  const json = parseChart('#BPM 120\n#PLAYER 3\n#00116:01\n#00111:01\n#00219:01\n#00229:01', 'bms');
  const entry: LibraryChart = {
    id: 'scratch-order',
    sourceId: 'scratch-order',
    sourceLabel: 'Scratch order',
    sourceKind: 'directory',
    chartPath: 'scratch-order.bms',
    directoryLabel: '',
    fileLabel: 'scratch-order.bms',
    title: 'Scratch order',
    totalNotes: 4,
    chart: json,
  };
  const play = new PlaySession({ judgeRuleset: ruleset, random1P: mode, randomSeed1P: '48' });
  play.chart = entry;
  prepareChart(play, entry);
  expect(play.resolvedPlayChart?.playVariant).toBe('14');
  expect(play.notes.find((note) => note.event.channel === '11')?.channel).toBe('11');
  expect(play.notes.find((note) => note.event.channel === '16')?.channel).toBe('16');
});

describe('a #CONDITIONAL chart', () => {
  const entry: LibraryChart = {
    id: 'conditional',
    sourceId: 'conditional',
    sourceLabel: 'Conditional',
    sourceKind: 'directory',
    chartPath: 'conditional.bmc',
    directoryLabel: '',
    fileLabel: 'conditional.bmc',
    title: 'Conditional',
    totalNotes: 2,
    chart: parseChart(
      [
        '#BPM 240',
        '#WAV01 a.wav',
        '#RANDOM 2',
        '#IF 1',
        '#00111:01',
        '#ENDIF',
        '#IF 2',
        '#00113:01',
        '#ENDIF',
        '#ENDRANDOM',
        '#CONDITIONAL 2',
        '#WHEN MISS>=1',
        '#00211:01',
        '#DEFAULT',
        '#00212:01',
        '#ENDCONDITIONAL',
      ].join('\n'),
      'bms',
    ),
  };
  const prepare = (options: ConstructorParameters<typeof PlaySession>[0] = {}, chart = entry): PlaySession => {
    const play = new PlaySession({ judgeRuleset: 'lr2', ...options });
    play.chart = chart;
    prepareChart(play, chart);
    return play;
  };
  const channelsOf = (play: PlaySession, measure: number) =>
    play.resolvedChart?.events.filter((event) => event.measure === measure).map((event) => event.channel);
  const expectBranchesReady = (play: PlaySession): void => {
    expect(play.conditionalChart?.prepared?.conditionalBlocks).toHaveLength(1);
    // The play runs on the `#DEFAULT` content; the engine keeps the other branch's note dormant as the play starts.
    expect(channelsOf(play, 2)).toEqual(['12']);
    const branchNotes = play.preparedChart!.notes.filter((note) => note.beat >= 8);
    expect(branchNotes.map((note) => note.channel)).toEqual(['11', '12']);
  };

  test('plays its #DEFAULT content and prepares the other branches too', () => {
    expectBranchesReady(prepare());
  });

  test('LN MODE decides the undefined long notes of every branch, a mode the chart names winning', () => {
    const lines = ['#BPM 240', '#LNTYPE 1', '#WAV01 a.wav', '#00151:0101', '#CONDITIONAL 2', '#WHEN COMBO>=1'];
    const block = [...lines, '#00251:0101', '#DEFAULT', '#00252:0101', '#ENDCONDITIONAL'];
    const kindsOf = (text: string[], options: ConstructorParameters<typeof PlaySession>[0]) => {
      const chart = { ...entry, chart: parseChart(text.join('\n'), 'bms') };
      const kinds = [undefined, resolvePlayChart(chart.chart, { conditionalBranches: true })].map((preResolved) => {
        const play = prepare({ ...options, ...(preResolved !== undefined ? { preResolved } : {}) }, chart);
        return play.preparedChart!.notes.map((note) => [note.channel, note.longNoteMode]);
      });
      // A play started from the decide screen's chart and one that resolves its own are the same.
      expect(kinds[0]).toEqual(kinds[1]);
      return kinds[0];
    };
    for (const [longNoteMode, kind] of [
      ['LN', 1],
      ['CN', 2],
      ['HCN', 3],
    ] as const) {
      expect(kindsOf(block, { longNoteMode })).toEqual([
        ['11', kind],
        ['11', kind],
        ['12', kind],
      ]);
    }
    expect(kindsOf(['#LNMODE 3', ...block], { longNoteMode: 'CN' })?.map(([, kind]) => kind)).toEqual([3, 3, 3]);
  });

  test('prepares the other branches as well when the decide screen resolved it, on the #RANDOM branch it drew', () => {
    for (const [roll, channel] of [
      [0, '11'],
      [0.9, '13'],
    ] as const) {
      const decide = new DecideSession({
        chart: entry,
        sounds: {},
        audio: { playJingle: async () => true, stopOwned: () => undefined },
        timing: { inputDelayMs: 0, fadeOutMs: 0 },
        random: () => roll,
        on: { continue: () => undefined, cancel: () => undefined },
      });
      const play = prepare({ preResolved: decide.resolved });
      expectBranchesReady(play);
      expect(play.randomDraws).toBe(decide.resolved.randomDraws);
      expect(channelsOf(play, 1)).toEqual([channel]);
    }
  });
});

test('a play whose #CONDITIONAL branch moved its notes plays back and retries on the lanes it had', async () => {
  // At the block both branches have a note on lane 11, and the branch taken moves every later note by its tempo.
  const chart = parseChart(
    [
      '#BPM 240',
      '#BPM01 120',
      '#WAV01 a.wav',
      '#LNTYPE 1',
      '#00111:0101',
      '#00153:01',
      '#00453:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#00208:01',
      '#00211:0101',
      '#DEFAULT',
      '#00211:01',
      '#00214:01',
      '#ENDCONDITIONAL',
      '#00312:01',
      '#00515:01',
      '#005D4:01',
      '#00531:01',
    ].join('\n'),
    'bms',
  );
  const entry: LibraryChart = {
    id: 'moved',
    sourceId: 'moved',
    sourceLabel: 'Moved',
    sourceKind: 'directory',
    chartPath: 'moved.bms',
    directoryLabel: '',
    fileLabel: 'moved.bms',
    title: 'Moved',
    totalNotes: 6,
    chart,
  };
  const prepare = (options: ConstructorParameters<typeof PlaySession>[0]): PlaySession => {
    const play = new PlaySession({ judgeRuleset: 'beatoraja', ...options });
    play.chart = entry;
    prepareChart(play, entry);
    return play;
  };
  const layoutOf = ({ preparedChart }: PlaySession) =>
    [preparedChart!.notes, preparedChart!.landmineNotes, preparedChart!.invisibleNotes].map((notes) =>
      notes.map(({ channel, seconds, event }) => [event.channel, seconds, channel]),
    );
  for (const seed of ['1', '2', '3', '4']) {
    const first = prepare({ random1P: 'S-RANDOM', randomSeed1P: seed });
    const layout = layoutOf(first);
    let recorded: BeMusicReplay | undefined;
    await autoPlay(first.resolvedChart!, {
      auto: true,
      audio: false,
      tui: false,
      leadInMs: 0,
      speed: 50,
      judgeRuleset: 'beatoraja',
      preparedChart: first.preparedChart,
      conditionalChart: first.conditionalChart,
      writeOutput: () => undefined,
      onReplayRecorded: (replay) => {
        recorded = replay;
      },
    });
    const replay = parseReplay(serializeReplay(recorded!));
    expect(replay.chart.conditionalBlocks).toMatchObject([{ branch: 0, defaultBranch: 1 }]);
    // The branch moved the notes the replay is judged by, so it also keeps them as they were laid out.
    expect(replay.chart.notes.map((note) => note.timeUs)).not.toEqual(
      resolveReplayArrangedNotes(replay.chart).map((note) => note.timeUs),
    );
    expect(layoutOf(prepare({ replay }))).toEqual(layout);
    expect(layoutOf(prepare({ fixedArrangement: replay }))).toEqual(layout);
  }
});

test('conditional presentation switches BPM, scroll and BGA and restores the default on seek', () => {
  const json = parseChart(
    [
      '#BPM 240',
      '#WAV01 tap.wav',
      '#SCROLL01 2',
      '#BMP01 alt.bmp',
      '#CONDITIONAL 1',
      '#WHEN AUTO==1',
      '#00103:78',
      '#001SC:01',
      '#00204:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00311:01',
    ].join('\n'),
    'bms',
  );
  const entry: LibraryChart = {
    id: 'visual',
    sourceId: 'visual',
    sourceLabel: 'Visual',
    sourceKind: 'directory',
    chartPath: 'visual.bmc',
    directoryLabel: '',
    fileLabel: 'visual.bmc',
    title: 'Visual',
    totalNotes: 1,
    chart: json,
  };
  const play = new PlaySession({ judgeRuleset: 'lr2' });
  play.chart = entry;
  prepareChart(play, entry);
  expect(play.hasBGA).toBe(true);
  expect(play.bgaTimeline.base).toEqual([]);
  const all = play.conditionalChart!;
  const selected = resolveChart({
    ...all,
    events: all.events.filter((event) => event.prepared?.conditional?.branch !== 1),
  });
  const mounted = play.bgaTimeline;
  const refresh = play.preparedChart!.onConditionalTimeline!;
  // The engine reports the default path as the play starts: the BGA the branch may still bring keeps its place.
  refresh(resolveChart(play.resolvedChart!), [1]);
  expect(play.hasBGA).toBe(true);
  refresh(selected, [0]);
  expect(play.bgaTimeline).toBe(mounted);
  expect(play.beatAtSeconds!(2)).toBeCloseTo(6);
  expect(play.scrollMapper).toBeDefined();
  expect(play.bgaTimeline.base).toMatchObject([{ bmpKey: '01', seconds: 3 }]);
  expect(play.activePlayChart).toBe(selected);
  refresh(resolveChart(play.resolvedChart!), [1]);
  expect(play.beatAtSeconds!(2)).toBeCloseTo(8);
  expect(play.scrollMapper).toBeUndefined();
  expect(play.bgaTimeline.base).toEqual([]);
});

test.each(['VIDEOFILE', 'MOVIE'] as const)('a #%s alone counts as a BGA', (command) => {
  const entry: LibraryChart = {
    id: 'video',
    sourceId: 'video',
    sourceLabel: 'video',
    sourceKind: 'directory',
    chartPath: 'video.bms',
    directoryLabel: '',
    fileLabel: 'video.bms',
    title: 'video',
    totalNotes: 1,
    chart: parseChart(`#BPM 120\n#WAV01 a.wav\n#${command} back.mpg\n#00111:01`, 'bms'),
  };
  const play = new PlaySession({ judgeRuleset: 'lr2' });
  play.chart = entry;
  prepareChart(play, entry);
  expect(play.hasBGA).toBe(true);
  expect(play.bgaTimeline.videoFile).toMatchObject({ seconds: 0 });
});

test('a key-bound BGA only a branch names counts as a BGA', () => {
  const block = ['#CONDITIONAL 1', '#WHEN AUTO==1', '#001A5:01', '#DEFAULT', '#ENDCONDITIONAL'];
  const prepareWith = (swBGA: string) => {
    const lines = ['#BPM 120', '#WAV01 a.wav', '#BMP01 a.bmp', swBGA, '#00211:01', ...block];
    const entry: LibraryChart = {
      id: 'keys',
      sourceId: 'keys',
      sourceLabel: 'keys',
      sourceKind: 'directory',
      chartPath: 'keys.bms',
      directoryLabel: '',
      fileLabel: 'keys.bms',
      title: 'keys',
      totalNotes: 1,
      chart: parseChart(lines.join('\n'), 'bms'),
    };
    const play = new PlaySession({ judgeRuleset: 'lr2' });
    play.chart = entry;
    prepareChart(play, entry);
    return play;
  };
  expect(prepareWith('#SWBGA01 100:400:11:0:255,255,255,255 01').hasBGA).toBe(true);
  expect(prepareWith('#SWBGA02 100:400:11:0:255,255,255,255 01').hasBGA).toBe(false);
});

test('a branch that lengthens a measure lengthens the lookback for the long notes across it', () => {
  const chart = parseChart(
    '#BPM 120\n#WAV01 a.wav\n#CONDITIONAL 1\n#WHEN AUTO==1\n#00202:4\n#DEFAULT\n#ENDCONDITIONAL\n#00251:01\n#00351:01',
    'bms',
  );
  const entry: LibraryChart = {
    id: 'long',
    sourceId: 'long',
    sourceLabel: 'long',
    sourceKind: 'directory',
    chartPath: 'long.bms',
    directoryLabel: '',
    fileLabel: 'long.bms',
    title: 'long',
    totalNotes: 1,
    chart,
  };
  const play = new PlaySession({ judgeRuleset: 'lr2' });
  play.chart = entry;
  prepareChart(play, entry);
  expect(play.maxLongNoteBeatSpan).toBe(4);
  // The engine moves the notes, then hands the timeline over.
  play.notes[0]!.endBeat = play.notes[0]!.beat + 16;
  play.preparedChart!.onConditionalTimeline!(resolveChart(play.resolvedChart!), [0]);
  expect(play.maxLongNoteBeatSpan).toBe(16);
});

test("keeps the chart's events with the 2P player's branches beside the 1P player's path", () => {
  const chart = parseChart(
    '#BPM 120\n#WAV01 a.wav\n#00111:01\n#CONDITIONAL 2\n#WHEN MISS>0\n#00221:01\n#DEFAULT\n#00321:01\n#ENDCONDITIONAL',
    'bms',
  );
  const entry: LibraryChart = {
    id: 'sides',
    sourceId: 'sides',
    sourceLabel: 'sides',
    sourceKind: 'directory',
    chartPath: 'sides.bms',
    directoryLabel: '',
    fileLabel: 'sides.bms',
    title: 'sides',
    totalNotes: 2,
    chart,
  };
  const play = new PlaySession({ judgeRuleset: 'lr2' });
  play.chart = entry;
  prepareChart(play, entry);
  expect(play.secondPlayerEvents).toBeUndefined();
  const path = resolveChart(play.resolvedChart!);
  play.preparedChart!.onConditionalTimeline!(path, [1], [0]);
  expect(play.activePlayChart).toBe(path);
  expect(play.secondPlayerEvents!.map((event) => event.measure)).toEqual([1, 2]);
  // A one-player play reports one path.
  play.preparedChart!.onConditionalTimeline!(path, [1]);
  expect(play.secondPlayerEvents).toBeUndefined();
});

test('the play is as long as the #CONDITIONAL branches in play, their background sounds on their own clock', () => {
  const chart = parseChart(
    [
      '#BPM 240',
      '#BPM01 60',
      '#WAV01 a.wav',
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=99',
      '#00208:01',
      '#00901:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00311:01',
      '#00401:01',
    ].join('\n'),
    'bms',
  );
  const entry: LibraryChart = {
    id: 'length',
    sourceId: 'length',
    sourceLabel: 'length',
    sourceKind: 'directory',
    chartPath: 'length.bms',
    directoryLabel: '',
    fileLabel: 'length.bms',
    title: 'length',
    totalNotes: 2,
    chart,
  };
  const play = new PlaySession({ judgeRuleset: 'lr2' });
  play.chart = entry;
  prepareChart(play, entry);
  const sounds = () => play.autoSampleTriggers.map((trigger) => trigger.seconds);
  expect(play.chartDurationSeconds).toBe(4);
  expect(sounds()).toEqual([4]);

  const all = play.conditionalChart!;
  const take = play.preparedChart!.onConditionalTimeline!;
  take(resolveChart({ ...all, events: all.events.filter((event) => event.prepared?.conditional?.branch !== 1) }), [0]);
  expect(sounds()).toEqual([10, 30]);
  expect(play.chartDurationSeconds).toBe(30);
  // A seek back before the block puts the default branch in play again.
  take(resolveChart(play.resolvedChart!), [1]);
  expect(sounds()).toEqual([4]);
});

describe('the notes in play of a chart with a #CONDITIONAL block', () => {
  const LINES = [
    '#BPM 240',
    '#WAV01 a.wav',
    '#00111:01',
    '#CONDITIONAL 2',
    '#WHEN COMBO>=1',
    '#00212:0101',
    '#00213:01',
    '#002D4:01',
    '#00235:01',
    '#DEFAULT',
    '#00211:01',
    '#002D6:01',
    '#00237:01',
    '#ENDCONDITIONAL',
    '#00311:01',
  ];
  const load = (options: ConstructorParameters<typeof PlaySession>[0] = {}): PlaySession => {
    const entry: LibraryChart = {
      id: 'branches',
      sourceId: 'branches',
      sourceLabel: 'branches',
      sourceKind: 'directory',
      chartPath: 'branches.bms',
      directoryLabel: '',
      fileLabel: 'branches.bms',
      title: 'branches',
      totalNotes: 3,
      chart: parseChart(LINES.join('\n'), 'bms'),
    };
    const play = new PlaySession({ judgeRuleset: 'lr2', ...options });
    play.chart = entry;
    prepareChart(play, entry);
    return play;
  };
  const channelsOf = (play: PlaySession) => ({
    notes: play.notes.map((note) => note.channel),
    drawNotes: play.drawNotes.map((note) => note.channel),
    mineNotes: play.mineNotes.map((mine) => mine.channel),
    invisibleNotes: play.invisibleNotes.map((note) => note.channel),
  });
  const DEFAULT_PATH = {
    notes: ['11', '11', '11'],
    drawNotes: ['11', '11', '11'],
    mineNotes: ['16'],
    invisibleNotes: ['17'],
  };

  test('are those of the default branch until the engine plays, and so is their count', () => {
    const play = load();
    expect(channelsOf(play)).toEqual(DEFAULT_PATH);
    expect(play.score.total).toBe(3);
    // The lanes are there for every branch: a block does not add one during the play.
    expect(play.laneChannels).toEqual(expect.arrayContaining(['11', '12', '13']));
  });

  test('are counted for each side of a two-player play', () => {
    const play = load({ battleMode: 'TWO-PLAYER' });
    expect(play.secondPlayer!.score.total).toBe(3);
  });

  test('are listed again when a block picks', async () => {
    const play = load();
    const shown: Array<ReturnType<typeof channelsOf>> = [];
    const prepared = play.preparedChart!;
    const refresh = prepared.onConditionalTimeline!;
    prepared.onConditionalTimeline = (...path) => {
      refresh(...path);
      shown.push(channelsOf(play));
    };
    await autoPlay(play.resolvedChart!, {
      auto: true,
      speed: 8,
      leadInMs: 0,
      audio: false,
      judgeRuleset: 'lr2',
      conditionalChart: play.conditionalChart!,
      preparedChart: prepared,
      createUIRuntime: async () => ({
        tuiEnabled: true,
        start: () => undefined,
        stop: () => undefined,
        dispose: () => undefined,
        triggerPoor: () => undefined,
        clearPoor: () => undefined,
      }),
    });
    expect(shown).toEqual([
      DEFAULT_PATH,
      {
        notes: ['11', '12', '13', '12', '11'],
        drawNotes: ['11', '12', '13', '12', '11'],
        mineNotes: ['14'],
        invisibleNotes: ['15'],
      },
    ]);
  });
});

describe('a nanasi pedal chart', () => {
  const load = (path: string, body: string): PlaySession => {
    const chart = parseChart(`#BPM 120\n#WAV01 a.wav\n${body}`, 'bms');
    const entry: LibraryChart = {
      id: path,
      sourceId: path,
      sourceLabel: path,
      sourceKind: 'directory',
      chartPath: path,
      directoryLabel: '',
      fileLabel: path,
      title: path,
      totalNotes: 3,
      chart,
    };
    const play = new PlaySession({ judgeRuleset: 'lr2' });
    play.chart = entry;
    prepareChart(play, entry);
    return play;
  };

  test.each([
    ['fp-26.bms', '26'],
    ['fp-17.bms', '17'],
  ])('%s keeps its pedal lane beside seven keys, with one side of lane covers', (path, pedal) => {
    const play = load(path, `#00111:01\n#00116:01\n#002${pedal}:01`);
    expect(play.footPedalChannel).toBe(pedal);
    expect(play.laneChannels).toEqual(['11', '12', '13', '14', '15', '18', '19', pedal, '16']);
    expect(play.playState.view.covers.map((cover) => cover.side)).toEqual(['1P']);
  });

  test('a chart without a pedal has no pedal channel', () => {
    expect(load('sp.bms', '#00111:01\n#00116:01').footPedalChannel).toBeUndefined();
    expect(load('dp.bms', '#00111:01\n#00121:01\n#00226:01').footPedalChannel).toBeUndefined();
  });
});
