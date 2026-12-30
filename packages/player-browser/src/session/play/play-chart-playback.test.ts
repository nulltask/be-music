import { parseChart } from '@be-music/chart-parser';
import type { PlayerSummary } from '@be-music/player-engine';
import {
  parseReplay,
  rejudgeReplay,
  resolveReplayArrangedNotes,
  serializeReplay,
  type BeMusicReplay,
  type ReplayInputEvent,
} from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { defaultInputSources } from '../../../../player-engine/src/test-support/recorded-play.ts';
import { manualPlay } from '../../../../player-engine/src/test-support/virtual-player.ts';
import { prepareChart } from './play-chart.ts';
import { resolveEngineSetupOptions } from './play-engine-options.ts';
import { resolveReplayRecording } from './play-engine.ts';
import type { PlaySessionOptions } from './play-options.ts';
import { PlaySession } from './play-session.ts';

/**
 * Every play a player can choose is recorded, read back, played back and re-judged. The options that generate notes and
 * mines run one after another on one chart, and playback has to tell from the recording which of them made what.
 */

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

function chartEntry(chartPath: string, source: string): LibraryChart {
  return {
    id: 'chart',
    sourceId: 'source',
    sourceKind: 'directory',
    sourceLabel: 'Source',
    chartPath,
    directoryLabel: '',
    fileLabel: chartPath,
    title: 'Chart',
    totalNotes: 0,
    chart: parseChart(source, chartPath.endsWith('.bmson') ? 'bmson' : 'bms'),
  };
}

const HEADER = '#PLAYER 1\n#BPM 187\n#TOTAL 200\n#LNTYPE 1\n#WAV00 m.wav\n#WAV01 a.wav\n#WAV02 b.wav\n#WAV03 c.wav';
/** Taps, long notes and mines on the keys and the scratch, an invisible note, and sounds for EXTRA NOTE. */
const NOTES = [
  '#00111:01000200\n#00113:0102\n#00116:0001\n#001D2:000A\n#001D6:0A00\n#00101:0102030102030102\n#00101:0302',
  '#00251:01000100\n#00212:010203\n#00219:0001\n#002D6:00000A00\n#002D3:0002\n#00201:01020001',
  '#00311:0001000200000003\n#00353:0100000000000100\n#00356:0101\n#00318:01\n#00331:00000200\n#00301:0301',
  '#00411:01\n#00412:0002\n#00416:0200\n#004D1:0000ZZ\n#00401:00010203\n#00401:0102',
];
const SEVEN_KEYS = chartEntry('seven.bme', [HEADER, ...NOTES].join('\n'));
const FIVE_KEYS = chartEntry(
  'five.bms',
  [HEADER, ...NOTES]
    .join('\n')
    .replaceAll(/(#00\d.)8:/g, '$14:')
    .replaceAll(/(#00\d.)9:/g, '$15:'),
);

/** Presses for most of the play's notes, some of them off by up to 30 ms. */
function pressesFor(play: PlaySession, seed: number): ReplayInputEvent[] {
  const random = seededRandom(seed);
  const offset = (): number => Math.round((random() - 0.5) * 60_000);
  const inputs: ReplayInputEvent[] = [];
  const freeFrom = new Map<string, number>();
  for (const note of [...play.notes].sort((left, right) => left.seconds - right.seconds)) {
    if (random() < 0.12) continue;
    const downUs = Math.round(note.seconds * 1e6) + offset();
    if (downUs < (freeFrom.get(note.channel) ?? 0)) continue;
    const upUs =
      note.endSeconds === undefined
        ? downUs + 20_000
        : Math.max(downUs + 5_000, Math.round(note.endSeconds * 1e6) + offset());
    const press = { channels: [note.channel], source: inputs.length % 4 };
    inputs.push({ timeUs: downUs, action: 'down', ...press }, { timeUs: upUs, action: 'up', ...press });
    freeFrom.set(note.channel, upUs + 1);
  }
  return inputs.sort((left, right) => left.timeUs - right.timeUs);
}

function prepare(entry: LibraryChart, options: PlaySessionOptions, seed: number): PlaySession {
  const play = new PlaySession(options);
  play.chart = entry;
  vi.spyOn(Math, 'random').mockImplementation(seededRandom(seed));
  prepareChart(play, entry);
  vi.restoreAllMocks();
  return play;
}

const timeUs = (seconds: number | undefined): number | undefined =>
  seconds === undefined ? undefined : Math.round(seconds * 1e6);

/** What the play judges and draws: each note and mine on its lane, with its time, its mode and its damage. */
function layout(play: PlaySession): string[] {
  const chart = play.preparedChart!;
  return [
    ...chart.notes.map((note) =>
      [
        'note',
        note.channel,
        timeUs(note.seconds),
        timeUs(note.endSeconds),
        note.endSeconds === undefined ? undefined : (note.longNoteMode ?? chart.resolvedChart.lnMode),
        note.event.value,
        note.event.prepared?.conditional?.branch,
      ].join('|'),
    ),
    ...chart.landmineNotes.map((mine) =>
      [
        mine.potion ? 'potion' : 'mine',
        mine.channel,
        timeUs(mine.seconds),
        mine.silent,
        mine.event.value,
        mine.event.bmson?.damage,
        mine.event.prepared?.conditional?.branch,
      ].join('|'),
    ),
  ].sort();
}

const ENGINE = { waitForStart: false, audio: false, tui: false } as const;

/** The play recorded and read back from its file, and what playing it back comes to. */
async function playAndPlayBack(
  entry: LibraryChart,
  options: PlaySessionOptions,
  seed: number,
  /** The presses of the play. Without them, {@link pressesFor} makes some. */
  presses?: readonly ReplayInputEvent[],
) {
  const live = prepare(entry, options, seed);
  const inputs = presses ?? pressesFor(live, seed);
  let recorded: BeMusicReplay | undefined;
  const summary = await manualPlay(live.resolvedChart!, {
    ...resolveEngineSetupOptions(live),
    ...ENGINE,
    replayInputs: inputs,
    replayInputSources: defaultInputSources(inputs),
    recordReplay: {
      ...resolveReplayRecording(
        { ...live.options, ...live.chartPlay?.selection } as typeof live.options,
        entry,
        {},
        live.randomSeeds,
      ),
      ...(live.chartPlay !== undefined && Object.keys(live.chartPlay.player).length > 0
        ? { playerChartPlayOptions: live.chartPlay.player }
        : {}),
    },
    onReplayRecorded: (replay) => {
      recorded = replay;
    },
  });
  const replay = parseReplay(serializeReplay(recorded!));
  // Another seed: playback draws nothing again.
  const viewer = { judgeRuleset: options.judgeRuleset };
  return { live, summary, replay, ...(await playBack(entry, viewer, replay, seed + 1)) };
}

/** What playing `replay` back comes to, for a viewer whose own options are `options`. */
async function playBack(entry: LibraryChart, options: PlaySessionOptions, replay: BeMusicReplay, seed: number) {
  const back = prepare(entry, { ...options, replay }, seed);
  const played = await manualPlay(back.resolvedChart!, {
    ...resolveEngineSetupOptions(back),
    ...ENGINE,
    replayInputs: replay.inputs,
    replayInputSources: replay.play.inputSources,
    replayReversalActivationUs: replay.chart.reversalActivationUs,
    replayEnd: replay.play.end,
  });
  return { back, played };
}

/** The judgments of a play as a re-judged result names them. */
const judgments = ({ perfect, great, good, bad, poor, emptyPoor }: PlayerSummary) => ({
  pgreat: perfect,
  great,
  good,
  bad,
  poor,
  emptyPoor,
});

const score = ({ perfect, great, good, bad, poor, exScore, maxCombo }: PlayerSummary) => ({
  perfect,
  great,
  good,
  bad,
  poor,
  exScore,
  maxCombo,
});

async function expectSamePlay(
  entry: LibraryChart,
  options: PlaySessionOptions,
  seed = 1,
  presses?: readonly ReplayInputEvent[],
): Promise<BeMusicReplay> {
  try {
    const { live, summary, replay, back, played } = await playAndPlayBack(entry, options, seed, presses);
    expect(layout(back)).toEqual(layout(live));
    expect(score(played)).toEqual(score(summary));
    expect(played.gauge).toEqual(summary.gauge);
    const rejudged = rejudgeReplay(replay, { ruleset: options.judgeRuleset ?? 'lr2' });
    expect(rejudged).toMatchObject({
      status: 'simulated',
      result: { judge: judgments(summary), exScore: summary.exScore, maxCombo: summary.maxCombo },
    });
    return replay;
  } catch (error) {
    throw new Error(`${entry.chartPath} seed ${seed} ${JSON.stringify(options)}: ${String(error)}`, { cause: error });
  }
}

// Each test records and plays back dozens of plays.
vi.setConfig({ testTimeout: 60_000 });

afterEach(() => {
  vi.restoreAllMocks();
});

const LONG_NOTES: PlaySessionOptions[] = [
  {},
  ...(['LEGACY', 'REMOVE', 'ADD_LN', 'ADD_CN', 'ADD_HCN'] as const).map((longNoteModifier) => ({ longNoteModifier })),
  { longNoteModifier: 'ADD_ALL', longNoteRate: 0.5 },
];
const MINES: PlaySessionOptions[] = [
  {},
  ...(['REMOVE', 'ADD_RANDOM', 'ADD_NEAR', 'ADD_BLANK'] as const).map((mineModifier) => ({ mineModifier })),
  { crazyAddMine: true },
];
/** LR2's generators and EXTRA NOTE. Their number shares no factor with the lists above: the rows meet them in turn. */
const GENERATORS: PlaySessionOptions[] = [
  { lr2Mania: { addLongNotes: 50, addMines: 50 } },
  { lr2Mania: { addLongNotes: 100 } },
  { lr2Mania: { addMines: 100 }, extraNoteDepth: 1, extraNoteScratch: true },
  { lr2Mania: { addNotes: 50, addLongNotes: 100, addMines: 100 }, extraNoteDepth: 100, extraNoteScratch: true },
  { extraNoteDepth: 100, extraNoteScratch: true },
];
const RULESETS = ['lr2', 'beatoraja', 'dx'] as const;

describe('a recorded play plays back, whichever of the options that change the chart were on', () => {
  test.each([
    'OFF',
    'SP-TO-DP',
    'D-BATTLE',
    'beatoraja:BATTLE',
    'dx:BATTLE',
    'BATTLE-AS',
    'TWO-PLAYER',
    'COUPLE',
  ] as const)('battle mode %s', async (battleMode) => {
    let row = 0;
    for (const longNotes of LONG_NOTES) {
      for (const mines of MINES) {
        const options: PlaySessionOptions = {
          // COUPLE is LR2's alone.
          judgeRuleset: battleMode === 'COUPLE' ? 'lr2' : RULESETS[row % RULESETS.length]!,
          battleMode,
          ...longNotes,
          ...mines,
          ...GENERATORS[row % GENERATORS.length],
        };
        const entry = row % 2 === 0 ? SEVEN_KEYS : FIVE_KEYS;
        await expectSamePlay(entry, options, row);
        row += 1;
      }
    }
  });
});

// COPY moves a note to another lane, where it keeps its own; DOUBLE can then put a copy of another note on that lane.
test.each(['RANDOM', 'S-RANDOM', 'MIRROR'] as const)(
  'NOTES DBLCOPY with %s keeps the sounds on their lanes',
  async (random) => {
    const chart = chartEntry('double.bme', [HEADER, '#00113:0002\n#00119:0001', '#00212:0003\n#00218:0002'].join('\n'));
    for (let seed = 1; seed <= 8; seed += 1) {
      const replay = await expectSamePlay(
        chart,
        { judgeRuleset: 'lr2', crazyNotes: 'DBLCOPY', random1P: random, random2P: random },
        seed,
      );
      expect(replay.chart.notes.some((note) => note.doubled === true)).toBe(true);
    }
  },
);

// Neither object of measure 3 plays with one branch alone, since the long note of block 1 covers them: the two have one
// source lane, one time and one tag, and S-RANDOM can put them on two lanes.
test('S-RANDOM keeps the notes that only several `#CONDITIONAL` blocks decide on their lanes', async () => {
  const chart = chartEntry(
    'alternates.bmd',
    [
      HEADER,
      '#00454:0000000001000000',
      '#CONDITIONAL 1\n#WHEN MISS>=3\n#00314:010000\n#WHEN RATE<80\n#00314:020000\n#ENDCONDITIONAL',
      '#CONDITIONAL 2\n#DEFAULT\n#00254:00010000\n#ENDCONDITIONAL',
    ].join('\n'),
  );
  let parted = 0;
  for (let seed = 1; seed <= 8; seed += 1) {
    const replay = await expectSamePlay(chart, { judgeRuleset: 'lr2', random1P: 'S-RANDOM' }, seed);
    const alternates = resolveReplayArrangedNotes(replay.chart).filter(({ timeUs, type }) => {
      return (
        type === 'normal' && timeUs === replay.chart.notes.find((note) => note.conditional?.alternate === 1)!.timeUs
      );
    });
    expect(alternates.map(({ conditional }) => conditional?.alternate ?? 0).sort((a, b) => a - b)).toEqual([0, 1]);
    if (alternates[0]!.channel !== alternates[1]!.channel) parted += 1;
  }
  expect(parted).toBeGreaterThan(0);
});

describe("a playback keeps the viewer's own judging options out", () => {
  const VIEWER: PlaySessionOptions = {
    judgeAlgorithm: 'lowest',
    bottomShiftableGauge: 'GROOVE',
    autoScratch1P: true,
    anyKey: true,
  };

  test.each([
    ['lr2', 'lr2'],
    ['dx', 'beatoraja'],
    ['plugout', 'beatoraja'],
    ['beatoraja', 'beatoraja'],
  ] as const)('a play under %s, watched with the options of %s', async (judgeRuleset, watchedUnder) => {
    const { summary, replay } = await playAndPlayBack(SEVEN_KEYS, { judgeRuleset }, 1);
    const { played } = await playBack(SEVEN_KEYS, { ...VIEWER, judgeRuleset: watchedUnder }, replay, 2);
    expect(score(played)).toEqual(score(summary));
    expect(played.gauge).toEqual(summary.gauge);
  });

  test('a play that recorded no bottom for its gauge shift goes down as far as it did', async () => {
    const options: PlaySessionOptions = { judgeRuleset: 'lr2', gaugeAutoShift: 'SELECT_TO_UNDER' };
    const { summary, replay } = await playAndPlayBack(SEVEN_KEYS, options, 1, []);
    expect(replay.play.bottomShiftableGauge).toBeUndefined();
    const { played } = await playBack(SEVEN_KEYS, { judgeRuleset: 'lr2', bottomShiftableGauge: 'GROOVE' }, replay, 2);
    expect(played.gauge).toEqual(summary.gauge);
  });
});

const EVERY_LR2_GENERATOR = { addNotes: 50, addLongNotes: 100, addMines: 100 };

describe('a recorded play plays back on a chart of', () => {
  const lines = (...source: string[]): string => source.join('\n');
  const bmson = (modeHint: string, lanes: readonly number[]): string =>
    JSON.stringify({
      version: '1.0.0',
      // A blank measure of 1,283,422.46 µs, which a replay rounds.
      info: { init_bpm: 187, resolution: 240, judge_rank: 100, total: 200, mode_hint: modeHint },
      lines: [0, 960, 1920, 2880].map((y) => ({ y })),
      sound_channels: [
        {
          name: 'a.wav',
          notes: lanes.flatMap((x, index) =>
            [0, 480, 1200, 1680, 2400].map((y, note) => ({
              x,
              y: y + index * 120,
              l: note % 3 === 2 ? 240 : 0,
              c: false,
            })),
          ),
        },
        { name: 'b.wav', notes: [0, 480, 960, 1440, 1920, 2400].map((y) => ({ x: 0, y, l: 0, c: false })) },
      ],
    });

  test.each<[name: string, entry: LibraryChart, options: PlaySessionOptions]>([
    ['9 keys', chartEntry('nine.pms', lines(HEADER, ...NOTES.slice(0, 1), '#00122:0100', '#00224:0001')), {}],
    [
      '14 keys',
      chartEntry('fourteen.bme', lines(HEADER.replace('#PLAYER 1', '#PLAYER 3'), ...NOTES, '#00123:0102')),
      {},
    ],
    [
      'two players',
      chartEntry('couple.bme', lines(HEADER.replace('#PLAYER 1', '#PLAYER 2'), ...NOTES, '#00121:0102', '#00223:01')),
      { battleMode: 'COUPLE' },
    ],
    ['7 keys arranged to 9', SEVEN_KEYS, { sevenToNinePattern: 2 }],
    [
      'bmson, whose opening measure is a fraction of a microsecond long',
      chartEntry('7k.bmson', bmson('beat-7k', [1, 3, 5, 8])),
      {},
    ],
    [
      '24 keys, its two wheel lanes in the background',
      chartEntry('24k.bmson', bmson('keyboard-24k', [1, 2, 13, 25, 26])),
      { battleMode: 'BATTLE-AS' },
    ],
  ])('%s', async (_name, entry, options) => {
    for (const [seed, longNoteModifier] of (['OFF', 'ADD_LN', 'ADD_ALL'] as const).entries())
      for (const mineModifier of ['OFF', 'ADD_RANDOM', 'ADD_NEAR'] as const)
        await expectSamePlay(
          entry,
          {
            judgeRuleset: 'lr2',
            longNoteModifier,
            longNoteRate: 0.5,
            mineModifier,
            lr2Mania: EVERY_LR2_GENERATOR,
            extraNoteDepth: 2,
            extraNoteScratch: true,
            ...options,
          },
          seed,
        );
  });

  // DP FLIP moves the merged notes onto the 2P side, where 7 TO 9 finds none; the corrected merge keeps them.
  test.each(['SP-TO-DP', 'SP-TO-DP-CORRECTED'] as const)('14 keys merged by %s, flipped, to 9', async (battleMode) => {
    const entry = chartEntry(
      'merge.bme',
      lines(HEADER.replace('#PLAYER 1', '#PLAYER 3'), ...NOTES, '#00118:0100', '#00123:0102', '#00241:0101'),
    );
    for (const seed of [1, 2])
      await expectSamePlay(
        entry,
        { judgeRuleset: 'lr2', battleMode, dpFlip: true, sevenToNinePattern: 1, random1P: 'S-RANDOM' },
        seed,
      );
  });

  test('`#CONDITIONAL` branches that put a note in the same cell', async () => {
    const branches = chartEntry(
      'branches.bmd',
      lines(
        HEADER,
        '#00111:01010101',
        '#CONDITIONAL 1',
        '#WHEN COMBO>=3',
        '#00211:0102',
        '#00212:01000200',
        '#DEFAULT',
        '#00211:0201',
        '#00213:0101',
        '#ENDCONDITIONAL',
        '#00311:0101',
        '#00301:01020301',
      ),
    );
    for (const seed of [1, 2, 3, 4])
      for (const longNoteModifier of ['ADD_LN', 'ADD_ALL'] as const)
        await expectSamePlay(
          branches,
          { judgeRuleset: 'lr2', longNoteModifier, longNoteRate: 0.5, lr2Mania: { addLongNotes: 50 * (seed % 3) } },
          seed,
        );
  });
});

describe('a play near `#CONDITIONAL` blocks that share a place on a lane plays back', () => {
  const HEAD = '#PLAYER 1\n#BPM 240\n#TOTAL 200\n#RANK 3\n#LNTYPE 1\n#STOP01 192\n#WAV01 a.wav';
  const block = (measure: number, when: readonly string[], fallback: readonly string[], combo = 0) => [
    `#CONDITIONAL ${measure}`,
    `#WHEN COMBO>=${combo}`,
    ...when,
    '#DEFAULT',
    ...fallback,
    '#ENDCONDITIONAL',
  ];
  const chart = (...body: string[]) => chartEntry('blocks.bmd', [HEAD, ...body, '#00513:01'].join('\n'));
  /** Presses `channel` at `downMs` for `holdMs`. */
  const hold = (channel: string, downMs: number, holdMs: number): ReplayInputEvent[] => [
    { timeUs: downMs * 1000, action: 'down', channels: [channel], source: 0 },
    { timeUs: (downMs + holdMs) * 1000, action: 'up', channels: [channel], source: 0 },
  ];

  test.each(['lr2', 'beatoraja'] as const)('pressed just before a block under %s', async (judgeRuleset) => {
    // The first block leaves the note out, and the second brings it in.
    const entry = chart(...block(1, [], ['#00251:01']), ...block(2, ['#00251:01'], []));
    const { summary } = await playAndPlayBack(entry, { judgeRuleset }, 1, hold('11', 1970, 5));
    expect(judgments(summary)).toMatchObject({ great: 1, poor: 1, emptyPoor: 0 });
    await expectSamePlay(entry, { judgeRuleset }, 1, hold('11', 1970, 5));
    await expectSamePlay(entry, { judgeRuleset, anyKey: true }, 1, hold('14', 1970, 5));
  });

  test("with a mine of LR2's ADD MINES at the place of one that a block leaves out", async () => {
    // It lies half-way from that mine to the next note: a STOP of a second keeps it at the place of that one.
    const mine = '#002D1:0004';
    // The long note of lane 12 has the blocks settle what is in play at every place.
    const pairs = ['#00152:01', '#00352:01', ...block(1, [], ['#00252:0101'])];
    const entry = chart('#00311:01', '#00209:0001', ...pairs, ...block(2, [mine], [], 99));
    const options: PlaySessionOptions = { judgeRuleset: 'lr2', lr2Mania: { addMines: 100 } };
    const replay = await expectSamePlay(entry, options, 1, hold('11', 3000, 500));
    expect(replay.chart.notes.filter(({ silent }) => silent)).toMatchObject([{ channel: '11', timeUs: 3_250_000 }]);
    expect(replay.chart.notes.find(({ silent }) => silent)).not.toHaveProperty('conditional');
  });

  test("with a long-note object that LR2's EXTRA MODE makes a tap", async () => {
    // As written it is the head of a long note that ends at the second block, whose branch then has one start there.
    const branches = [...block(2, ['#00311:01'], ['#00351:01'], 99), ...block(3, ['#00451:01'], [])];
    const entry = chart('#RANK 2', '#00464:01', ...branches);
    const options: PlaySessionOptions = { judgeRuleset: 'beatoraja', lr2ExtraMode: true };
    const { summary } = await playAndPlayBack(entry, options, 1, hold('11', 2886, 5));
    expect(judgments(summary)).toMatchObject({ bad: 1 });
    await expectSamePlay(entry, options, 1, hold('11', 2886, 5));
  });
});

describe("the mines LR2's ADD MINES puts on a bmson chart", () => {
  // Notes on lane 11 a second apart, and a mine of the chart's own that states no damage.
  const entry = chartEntry(
    'mines.bmson',
    JSON.stringify({
      version: '1.0.0',
      info: { init_bpm: 120, resolution: 240, total: 10, mode_hint: 'beat-7k' },
      lines: [0, 960, 1920, 2880].map((y) => ({ y })),
      sound_channels: [{ name: 'a.wav', notes: [960, 1440, 1920, 2400].map((y) => ({ x: 1, y, l: 0, c: false })) }],
      mine_channels: [{ name: 'mine.wav', notes: [{ x: 2, y: 1920 }] }],
    }),
  );
  /** Each note pressed on time and held across the mine after it, and lane 12 held across the chart's own mine. */
  const presses: ReplayInputEvent[] = [
    { timeUs: 1_900_000, action: 'down', channels: ['12'], source: 1 },
    ...[2, 3, 4, 5].flatMap((second): ReplayInputEvent[] => [
      { timeUs: second * 1e6, action: 'down', channels: ['11'], source: 0 },
      { timeUs: second * 1e6 + 900_000, action: 'up', channels: ['11'], source: 0 },
    ]),
    { timeUs: 5_950_000, action: 'up', channels: ['12'], source: 1 },
  ];
  /** The mines of a replay and of a prepared play, as `lane:damage`. */
  const recordedMines = (replay: BeMusicReplay): string[] =>
    replay.chart.notes
      .filter(({ type }) => type === 'mine')
      .map(({ channel, damage }) => `${channel}:${damage}`)
      .sort();
  const preparedMines = (play: PlaySession): string[] =>
    play.preparedChart!.landmineNotes.map(({ channel, event }) => `${channel}:${event.bmson?.damage ?? 0}`).sort();
  const rejudgedGauge = (replay: BeMusicReplay, ruleset: (typeof RULESETS)[number]) => {
    const rejudged = rejudgeReplay(replay, { ruleset });
    if (rejudged.status !== 'simulated') throw new Error(rejudged.status);
    return rejudged.result.gauge.final;
  };

  test.each(RULESETS)('deal their damage under %s in the play, its playback and its re-judging', async (ruleset) => {
    // A HARD gauge starts full and recovers little, so every mine shows on it.
    const options: PlaySessionOptions = { judgeRuleset: ruleset, gauge: 'HARD', lr2Mania: { addMines: 100 } };
    const plain = await playAndPlayBack(entry, { ...options, lr2Mania: undefined }, 1, presses);
    const { summary, replay, back, played } = await playAndPlayBack(entry, options, 1, presses);
    expect(recordedMines(replay)).toEqual(['11:4', '11:4', '11:4', '12:0']);
    expect(preparedMines(back)).toEqual(recordedMines(replay));
    expect(plain.summary.gauge!.current).toBe(100);
    expect(summary.gauge!.current).toBeGreaterThanOrEqual(88);
    expect(summary.gauge!.current).toBeLessThan(90);
    expect(played.gauge).toEqual(summary.gauge);
    expect(rejudgedGauge(replay, ruleset)).toBeCloseTo(summary.gauge!.current, 6);
  });

  test.each(RULESETS)('deal none under %s in a replay that recorded them so', async (ruleset) => {
    // A HARD gauge starts full and recovers little, so every mine shows on it.
    const options: PlaySessionOptions = { judgeRuleset: ruleset, gauge: 'HARD', lr2Mania: { addMines: 100 } };
    const plain = await playAndPlayBack(entry, { ...options, lr2Mania: undefined }, 1, presses);
    const { replay } = await playAndPlayBack(entry, options, 1, presses);
    // As plays were recorded while an added mine did not carry its damage.
    const older = parseReplay(
      serializeReplay({
        ...replay,
        chart: {
          ...replay.chart,
          notes: replay.chart.notes.map((note) => (note.silent === true ? { ...note, damage: 0 } : note)),
        },
      }),
    );
    const { back, played } = await playBack(entry, options, older, 2);
    expect(preparedMines(back)).toEqual(['11:0', '11:0', '11:0', '12:0']);
    expect(played.gauge!.current).toBe(plain.summary.gauge!.current);
    expect(rejudgedGauge(older, ruleset)).toBeCloseTo(played.gauge!.current, 6);
  });
});

test("NOTES DOUBLE copies a note whose tail went and came back with LR2's ADD LONGNOTES", async () => {
  const replay = await expectSamePlay(SEVEN_KEYS, {
    judgeRuleset: 'lr2',
    longNoteModifier: 'REMOVE',
    crazyNotes: 'DOUBLE',
    lr2Mania: { addLongNotes: 100 },
  });
  const marked = replay.chart.notes.filter((note) => note.type === 'long' && note.tailRemoved === true);
  expect(marked.some((note) => note.generatedLongNote !== true)).toBe(true);
});

test('the scratch that goes to the background leaves enough to rebuild the keys', async () => {
  const [generated, mines] = [
    ['ADD_CN', 'ADD_ALL'],
    ['OFF', 'REMOVE', 'ADD_NEAR', 'ADD_BLANK', 'ADD_RANDOM'],
  ] as const;
  for (const [index, mineModifier] of mines.entries())
    for (const longNoteModifier of generated)
      for (const extraNoteDepth of [1, 100])
        await expectSamePlay(
          extraNoteDepth === 1 ? SEVEN_KEYS : FIVE_KEYS,
          {
            judgeRuleset: 'beatoraja',
            battleMode: index % 2 === 0 ? 'D-BATTLE' : 'BATTLE-AS',
            longNoteModifier,
            longNoteRate: 0.5,
            mineModifier,
            extraNoteDepth,
            extraNoteScratch: true,
            lr2Mania: EVERY_LR2_GENERATOR,
          },
          index + extraNoteDepth,
        );
});

describe('NOTES DOUBLE copies what EXTRA NOTE put on the keys while the scratch goes to the background', () => {
  // With most keys open, the sounds that find the scratch full go to keys that NOTES DOUBLE copies.
  const entry = chartEntry(
    'open-keys.bme',
    [HEADER, '#00111:00010000\n#00112:02030000\n#00158:0002000000000000\n#00119:01000200\n#00101:00030300'].join('\n'),
  );
  test.each<[string, PlaySessionOptions]>([
    ['mine ADD RANDOM', { mineModifier: 'ADD_RANDOM' }],
    ['mine ADD NEAR', { mineModifier: 'ADD_NEAR' }],
    ['ADDMINE', { crazyAddMine: true }],
    ['ADD CN', { longNoteModifier: 'ADD_CN', longNoteRate: 0.5 }],
    ['ADD ALL and ADD RANDOM', { longNoteModifier: 'ADD_ALL', longNoteRate: 0.5, mineModifier: 'ADD_RANDOM' }],
  ])('%s', async (_name, options) => {
    for (const battleMode of ['BATTLE-AS', 'D-BATTLE'] as const)
      for (const extraNoteDepth of [1, 2])
        for (let seed = 1; seed <= 12; seed++)
          await expectSamePlay(
            entry,
            {
              judgeRuleset: 'lr2',
              battleMode,
              crazyNotes: 'DOUBLE',
              extraNoteDepth,
              extraNoteScratch: true,
              ...options,
            },
            seed,
          );
  });
});

test('a mine on a lane neither side of a copied chart has', async () => {
  // #17 is no lane of a 7 KEY chart: the battles that copy the chart, and 7 TO 9, drop its mine, so a replay has none.
  const entry = chartEntry('lane17.bme', [HEADER, ...NOTES, '#001D7:000A0000', '#002D7:0A'].join('\n'));
  const modes: PlaySessionOptions[] = [
    { judgeRuleset: 'lr2', battleMode: 'TWO-PLAYER' },
    { judgeRuleset: 'lr2', battleMode: 'D-BATTLE' },
    { judgeRuleset: 'beatoraja', battleMode: 'BATTLE-AS' },
    { judgeRuleset: 'beatoraja', battleMode: 'beatoraja:BATTLE' },
    { judgeRuleset: 'beatoraja', sevenToNinePattern: 1 },
    { judgeRuleset: 'beatoraja' },
  ];
  for (const mode of modes)
    for (const added of [{ mineModifier: 'ADD_RANDOM' }, { mineModifier: 'ADD_NEAR' }, { crazyAddMine: true }] as const)
      await expectSamePlay(entry, { ...mode, ...added });
});

test('long notes that end in the microsecond they start in', async () => {
  // Measure 2 passes in a fraction of a microsecond.
  const entry = chartEntry(
    'warp.bme',
    [HEADER, '#BPM01 1e12\n#BPM02 187\n#00208:01\n#00308:02', '#00111:0102\n#00211:01\n#00212:0001\n#00311:0101'].join(
      '\n',
    ),
  );
  for (const options of [{ longNoteModifier: 'ADD_LN' }, { lr2Mania: { addLongNotes: 100 } }] as const) {
    const replay = await expectSamePlay(entry, { judgeRuleset: 'lr2', ...options });
    expect(replay.chart.notes.some((note) => note.type === 'long' && note.endTimeUs === note.timeUs)).toBe(true);
  }
});

test('S-RANDOM keeps the sounds of the notes in one microsecond on their lanes', async () => {
  // Measure 2 passes in a fraction of a microsecond, with a visible and an invisible note of one lane on each row.
  const entry = chartEntry(
    'warp-shuffle.bme',
    [HEADER, '#BPM01 1e12\n#BPM02 187\n#00208:01\n#00308:02\n#00111:01\n#00211:0102030102\n#00233:0201030201'].join(
      '\n',
    ),
  );
  let recorded = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { chart } = await expectSamePlay(entry, { judgeRuleset: 'lr2', random1P: 'S-RANDOM' }, seed);
    recorded += chart.notes.filter(({ alternate }) => alternate !== undefined).length;
  }
  expect(recorded).toBeGreaterThan(0);
});

test.each([
  ['LR2 ADD LONGNOTES beside ADD LN', { lr2Mania: { addNotes: 0, loudness: 0, addLongNotes: 50, addMines: 0 } }],
  ['ADD LN alone', {}],
])('%s makes the same notes of one microsecond long', async (_, options) => {
  // Measure 2 passes in a fraction of a microsecond, with the notes of key 1 on every other row.
  const lines = ['#BPM01 1e12', '#BPM02 187', '#00208:01', '#00308:02', '#00211:0100020003000100', '#00312:01'];
  const entry = chartEntry('warp-holds.bme', [HEADER, ...lines].join('\n'));
  let recorded = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { chart } = await expectSamePlay(
      entry,
      { judgeRuleset: 'lr2', longNoteModifier: 'ADD_LN', longNoteRate: 0.4, ...options },
      seed,
    );
    recorded += chart.notes.filter(({ alternate }) => alternate !== undefined).length;
  }
  expect(recorded).toBeGreaterThan(0);
});

test('each long note of one microsecond keeps its mode when options make all of them long', async () => {
  // Measure 2 passes in a fraction of a microsecond, with the notes of key 1 and key 2 taking turns. ADD CN makes some of
  // them long, and LR2 the others.
  const lines = [
    '#BPM01 1e12',
    '#BPM02 187',
    '#00208:01',
    '#00308:02',
    '#00211:01000200',
    '#00212:00010001',
    '#00313:01',
  ];
  const entry = chartEntry('warp-all-long.bme', [HEADER, ...lines].join('\n'));
  let mixed = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { chart } = await expectSamePlay(
      entry,
      {
        judgeRuleset: 'lr2',
        longNoteModifier: 'ADD_CN',
        longNoteRate: 0.4,
        lr2Mania: { addNotes: 0, loudness: 0, addLongNotes: 100, addMines: 0 },
      },
      seed,
    );
    const modes = new Set(chart.notes.filter(({ channel }) => channel === '11').map(({ lnMode }) => lnMode));
    if (modes.size > 1 && chart.notes.every(({ alternate }) => alternate === undefined)) mixed += 1;
  }
  expect(mixed).toBeGreaterThan(0);
});

test('a lane option keeps the sound that LR2 EXTRA MODE put where a note is on its lane', async () => {
  // EXTRA MODE makes the 2P scratch a sound for a key again. Sound 01 belongs to key 1, which has a note in measure 3.
  const lines = ['#00111:01', '#00211:0002', '#00226:0001', '#00311:0002', '#00326:0001', '#00421:03', '#00528:03'];
  const entry = chartEntry('extra-cell.bme', [HEADER, ...lines].join('\n'));
  let recorded = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { chart } = await expectSamePlay(
      entry,
      { judgeRuleset: 'lr2', lr2ExtraMode: true, random1P: 'lr2:CONVERGE' },
      seed,
    );
    recorded += chart.notes.filter(({ alternate }) => alternate !== undefined).length;
  }
  expect(recorded).toBeGreaterThan(0);
});

test('EXTRA NOTE beside mines added to rows of one microsecond', async () => {
  // Measure 2 passes in a fraction of a microsecond. Each of its rows has a sound for a cell its mines leave open.
  const entry = chartEntry(
    'warp-extra.bme',
    [HEADER, '#BPM01 1e12\n#BPM02 187\n#00208:01\n#00308:02\n#00111:01\n#00201:0102030102030102\n#00311:01'].join('\n'),
  );
  for (const options of [{ mineModifier: 'ADD_RANDOM' }, { crazyAddMine: true }] as const) {
    let recorded = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { chart } = await expectSamePlay(entry, { judgeRuleset: 'lr2', extraNoteDepth: 1, ...options }, seed);
      recorded += chart.notes.filter(({ beat }) => beat !== undefined).length;
    }
    expect(recorded).toBeGreaterThan(0);
  }
});

describe.each(['lr2', 'beatoraja'] as const)('re-judging reaches the live score under %s', (judgeRuleset) => {
  test.each<[name: string, options: PlaySessionOptions]>([
    ["LR2's ADD LONGNOTES", { lr2Mania: { addLongNotes: 90 } }],
    ['ADD_LN', { longNoteModifier: 'ADD_LN' }],
  ])("with two notes of LR2's EXTRA MODE in one cell, one of them made a long note by %s", async (_name, options) => {
    // EXTRA moves the note on lane 26 that is at the time of the first one on lane 11 to that lane.
    const entry = chartEntry(
      'extra.bme',
      [
        HEADER.replace('#PLAYER 1', '#PLAYER 3'),
        '#00111:0000000000000001\n#001D8:00000000000000ZZ\n#00116:020000\n#00126:0000010000020303\n#00101:03000000',
        '#00211:00030000',
      ].join('\n'),
    );
    let longSecond = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { chart } = await expectSamePlay(entry, { judgeRuleset, lr2ExtraMode: true, ...options }, seed);
      longSecond += chart.notes.filter(({ type, channel, timeUs }, index) => {
        const next = chart.notes[index + 1];
        return type === 'normal' && next?.type === 'long' && next.channel === channel && next.timeUs === timeUs;
      }).length;
    }
    expect(longSecond).toBeGreaterThan(0);
  });

  // The tempo of the `#WHEN` branch goes on behind the second block, so the play times its notes again at each choice.
  const stops = (condition: string): LibraryChart =>
    chartEntry(
      'stops.bmd',
      [
        HEADER,
        '#BPM01 120\n#STOP01 96',
        '#00109:00010001\n#00111:01010101\n#00112:01010101\n#00209:00010001\n#00212:01010101',
        `#CONDITIONAL 2\n#WHEN ${condition}\n#00208:01\n#DEFAULT\n#00211:01010101\n#ENDCONDITIONAL`,
        '#CONDITIONAL 3\n#DEFAULT\n#ENDCONDITIONAL',
        '#00309:0001\n#00311:01010101',
      ].join('\n'),
    );

  test.each<[name: string, options: PlaySessionOptions]>([
    ['a long note that ends', { lr2Mania: { addLongNotes: 100 }, longNoteOverride: 'FORCE_CN' }],
    ['a mine that lies', { lr2Mania: { addMines: 100 } }],
    // Scroll REMOVE counts beats by time, so the place of an object in its measure does not tell its beat.
    ['a long note that ends, with Scroll REMOVE,', { lr2Mania: { addLongNotes: 100 }, scrollModifier: 'REMOVE' }],
    ['a mine that lies, with Scroll REMOVE,', { lr2Mania: { addMines: 100 }, scrollModifier: 'REMOVE' }],
  ])('with %s during a STOP of a chart with `#CONDITIONAL` blocks', async (_name, options) => {
    for (const condition of ['COMBO>=999', 'COMBO>=0'])
      for (const seed of [1, 2, 3]) {
        const { chart } = await expectSamePlay(stops(condition), { judgeRuleset, ...options }, seed);
        // The clock of Scroll REMOVE has no STOPs, so there the tempo of a branch still takes a tail back to its head.
        if (options.scrollModifier === 'REMOVE' && condition === 'COMBO>=0') continue;
        // Neither the start of the play nor the branch's tempo takes a tail back to the beat of the STOP, its own head.
        const tails = chart.notes.filter(({ type }) => type === 'long');
        expect(tails.filter(({ timeUs, endTimeUs = 0 }) => endTimeUs - timeUs < 100_000)).toEqual([]);
      }
  });
});
