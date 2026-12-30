import { parseBMS, parseChart } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import type { BeMusicReplay } from '../replay/format.ts';
import { resolveReplayGaugePick } from '../replay/modifiers.ts';
import { simulateReplay } from '../replay/simulate.ts';
import { DEFAULT_BEATORAJA_CUSTOM_JUDGE } from '../ruleset/custom-judge.ts';
import { observePlay, tap, type PlayObservation } from './characterization/harness.ts';
import type { PlayerOptions, PlayerPlaySettings } from './engine-types.ts';
import { resolvePlayChart } from './play-chart.ts';

/**
 * A replay has to carry every play setting that decides the play, or a play judged again is another play. This is the
 * place that says so for each of them: a setting added to {@link PlayerPlaySettings} does not compile until it is listed
 * here with where its replay holds it, or why it holds none.
 */

/** The play settings, and the one debugging option that decides judgments too. */
type Settings = PlayerPlaySettings & Pick<PlayerOptions, 'judgeWindowMs'>;

/** A setting the replay holds. */
interface Recorded {
  /** The settings of a play that shows it. */
  readonly play: Settings;
  /** The replay's own word for it. */
  readonly read: (replay: BeMusicReplay) => unknown;
  readonly as: unknown;
  readonly chart?: BeMusicJSON;
}

/** A setting that keeps a play from recording a replay at all. */
interface NoReplay {
  readonly noReplay: Settings;
}

/** A setting the replay does not hold, with the reason that is right. */
interface Unrecorded {
  readonly unrecorded: string;
}

/**
 * BPM 240, a bar a second. Notes on keys 1 and 2, a long note on key 3, two notes on key 4 close enough for one press to
 * reach either, a scratch, a mine and a background sound.
 */
const CHART = parseBMS(
  [
    '#PLAYER 1',
    '#BPM 240',
    '#RANK 2',
    '#TOTAL 200',
    '#LNOBJ ZZ',
    '#WAV01 a.wav',
    '#WAV02 b.wav',
    '#00101:0002',
    '#00111:01000100',
    '#00116:00010000',
    '#00118:0001',
    '#00213:01ZZ',
    '#002D2:0001',
    '#00312:01000101',
    '#00319:0001',
    '#00414:01000001000000000000000000000000',
  ].join('\n'),
);

/** Every note is missed: no gauge clears, so an auto-shift ends on its lowest one. */
const UNCLEARED = parseBMS(['#PLAYER 1', '#BPM 240', '#TOTAL 100', `#00115:${'01'.repeat(32)}`].join('\n'));

/** A native bmson chart whose TOTAL is 0, 240 BPM. */
const ZERO_TOTAL = parseChart(
  JSON.stringify({
    version: '1.0.0',
    info: { title: 'zero', init_bpm: 240, total: 0, mode_hint: 'beat-7k', resolution: 240 },
    sound_channels: [
      {
        name: 'a.wav',
        notes: [
          { x: 1, y: 960, l: 0, c: false },
          { x: 3, y: 1920, l: 0, c: false },
        ],
      },
    ],
  }),
  'bmson',
);

/** 240 BPM. The block at 2 s swaps the note on key 2 for one on key 3 for a player with a combo. */
const CONDITIONAL = resolvePlayChart(
  parseBMS(
    [
      '#PLAYER 1',
      '#BPM 240',
      '#TOTAL 200',
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=1',
      '#00313:01',
      '#DEFAULT',
      '#00312:01',
      '#ENDCONDITIONAL',
      '#00414:01',
    ].join('\n'),
  ),
  { conditionalBranches: true },
);

const conditional = (play: Settings, read: Recorded['read'], as: unknown): Recorded => ({
  play: { conditionalChart: CONDITIONAL.conditionalChart!, ...play },
  read,
  as,
  chart: CONDITIONAL.chart,
});

const CUSTOM_JUDGE = { ...DEFAULT_BEATORAJA_CUSTOM_JUDGE, keyGreat: 50 };
const COURSE = { kind: 'grade', carryIn: { gauge: 60, combo: 3, maxCombo: 5 } } as const;

const SETTINGS: Readonly<Record<keyof Settings, Recorded | NoReplay | Unrecorded>> = {
  // How a press is judged, and the gauge.
  judgeRuleset: { play: { judgeRuleset: 'beatoraja' }, read: ({ play }) => play.rules.ruleset, as: 'beatoraja' },
  judgeAlgorithm: {
    play: { judgeRuleset: 'beatoraja', judgeAlgorithm: 'lowest' },
    read: ({ play }) => play.judgeAlgorithm,
    as: 'lowest',
  },
  lr2Gambol: { play: { lr2Gambol: 2 }, read: ({ play }) => play.lr2Gambol, as: 2 },
  customJudge: {
    play: { judgeRuleset: 'beatoraja', customJudge: CUSTOM_JUDGE },
    read: ({ play }) => play.customJudge,
    as: CUSTOM_JUDGE,
  },
  judgeWindowMs: { play: { judgeWindowMs: 30 }, read: ({ play }) => play.judgeWindowOverrideMs, as: 30 },
  bmsonTotalMode: {
    play: { bmsonTotalMode: 'spec' },
    read: ({ play }) => play.bmsonTotalMode,
    as: 'spec',
    chart: ZERO_TOTAL,
  },
  anyKey: { play: { anyKey: true }, read: ({ play }) => play.anyKey, as: true },
  gauge: { play: { gauge: 'HARD' }, read: ({ play }) => play.gauge.p1, as: 'HARD' },
  gauge2P: {
    play: { battleMode: 'TWO-PLAYER', gauge: 'HARD', gauge2P: 'EASY' },
    read: ({ play }) => play.gauge.p2,
    as: 'EASY',
  },
  endOnFailure: { play: { endOnFailure: true }, read: ({ play }) => play.endOnFailure, as: true },
  gaugeAutoShift: {
    play: { gauge: 'HARD', gaugeAutoShift: 'BEST_CLEAR' },
    read: ({ play }) => play.gaugeAutoShift,
    as: 'BEST_CLEAR',
  },
  bottomShiftableGauge: {
    play: { gauge: 'HARD', gaugeAutoShift: 'BEST_CLEAR', bottomShiftableGauge: 'GROOVE' },
    read: ({ play }) => play.bottomShiftableGauge,
    as: 'GROOVE',
    chart: UNCLEARED,
  },
  course: { play: { course: COURSE }, read: ({ play }) => play.course, as: COURSE },
  stageRanks: {
    play: { stageRanks: [{ seconds: 2, rank: 0, table: 'chart' }] },
    read: ({ chart }) => chart.judgeRank.stageRanks,
    as: [{ timeUs: 2_000_000, rank: 0, table: 'chart' }],
  },
  practice: {
    noReplay: {
      practice: { startMs: 1000, endMs: 3000, gauge: 'GROOVE', startGauge: 20 },
    },
  },
  judgeTimingMs: { play: { judgeTimingMs: 12 }, read: ({ play }) => play.options?.judgeTimingMs, as: 12 },
  judgeTimingAutoAdjust: {
    play: { judgeTimingAutoAdjust: 'LR2-ON' },
    read: ({ play }) => play.options?.judgeTimingAutoAdjust,
    as: 'LR2-ON',
  },

  // Who plays the lanes.
  autoScratch: { play: { autoScratch: true }, read: ({ play }) => play.autoScratch, as: { p1: true, p2: true } },
  autoScratch1P: { play: { autoScratch1P: true }, read: ({ play }) => play.autoScratch, as: { p1: true, p2: false } },
  autoScratch2P: { play: { autoScratch2P: true }, read: ({ play }) => play.autoScratch, as: { p1: false, p2: true } },
  auto: {
    unrecorded: 'The engine does not read it: the host starts `autoPlay` or `manualPlay`, and `play.mode` is which.',
  },

  // What the chart becomes.
  longNoteModifier: {
    play: { longNoteModifier: 'REMOVE' },
    read: ({ play }) => play.longNotes?.modifier,
    as: 'REMOVE',
  },
  longNoteRate: {
    play: { longNoteModifier: 'ADD_CN', longNoteRate: 0.5 },
    read: ({ play }) => play.longNotes,
    as: { modifier: 'ADD_CN', rate: 0.5 },
  },
  longNoteOverride: {
    play: { longNoteOverride: 'FORCE_CN' },
    read: ({ play }) => play.longNoteOverride,
    as: 'FORCE_CN',
  },
  mineModifier: {
    play: { mineModifier: 'REMOVE' },
    read: ({ play }) => play.mines,
    as: { modifier: 'REMOVE', removed: 1 },
  },
  scrollModifier: {
    play: { scrollModifier: 'REMOVE' },
    read: ({ play }) => play.scroll,
    as: { modifier: 'REMOVE', changed: false },
  },
  scrollSection: {
    play: { scrollModifier: 'ADD', scrollSection: 2 },
    read: ({ play }) => play.scroll,
    as: expect.objectContaining({ section: 2 }),
  },
  scrollRate: {
    play: { scrollModifier: 'ADD', scrollRate: 0.25 },
    read: ({ play }) => play.scroll,
    as: expect.objectContaining({ rate: 0.25 }),
  },
  scrollModifierTimeline: {
    play: {
      scrollModifier: 'ADD',
      scrollSection: 2,
      scrollModifierTimeline: [
        { timeUs: 0, speed: 1 },
        { timeUs: 1_000_000, speed: 1.5 },
        { timeUs: 3_000_000, speed: 0.5 },
      ],
    },
    read: ({ play }) => (play.scroll?.modifier === 'ADD' ? play.scroll.timeline : undefined),
    as: expect.arrayContaining([{ timeUs: 1_000_000, speed: 1.5 }]),
  },
  extraNoteDepth: { play: { extraNoteDepth: 2 }, read: ({ play }) => play.extraNotes?.depth, as: 2 },
  extraNoteScratch: {
    play: { extraNoteDepth: 2, extraNoteScratch: true },
    read: ({ play }) => play.extraNotes?.scratch,
    as: true,
  },
  sevenToNinePattern: { play: { sevenToNinePattern: 3 }, read: ({ play }) => play.sevenToNine?.pattern, as: 3 },
  sevenToNineType: {
    play: { sevenToNinePattern: 3, sevenToNineType: 1 },
    read: ({ play }) => play.sevenToNine?.type,
    as: 1,
  },
  hRandomThresholdBPM: {
    play: { sevenToNinePattern: 3, sevenToNineType: 1, hRandomThresholdBPM: 150 },
    read: ({ play }) => play.sevenToNine?.thresholdBPM,
    as: 150,
  },
  battleMode: { play: { battleMode: 'D-BATTLE' }, read: ({ play }) => play.battle?.mode, as: 'D-BATTLE' },
  dBattleScratch: {
    play: { battleMode: 'D-BATTLE', dBattleScratch: true },
    read: ({ play }) => play.battle?.scratch,
    as: true,
  },
  lr2ExtraMode: { play: { lr2ExtraMode: true }, read: ({ play }) => play.lr2Extra, as: { level: 0, tempo: 1 } },
  lr2ExtraLevel: { play: { lr2ExtraMode: true, lr2ExtraLevel: 2 }, read: ({ play }) => play.lr2Extra?.level, as: 2 },
  lr2Mania: {
    play: { lr2Mania: { addMines: 30, seed: '1' } },
    read: ({ play }) => play.lr2Mania,
    as: { addNotes: 0, loudness: 0, addLongNotes: 0, addMines: 30, seed: '1' },
  },
  inferBmsLNTypeWhenMissing: { unrecorded: '`chart.notes` holds the long notes it makes.' },
  laneModeExtension: {
    play: { laneModeExtension: '.pms' },
    read: ({ chart }) => chart.laneMode,
    as: '9 KEY (PMS-COMPAT)',
  },
  playVariant: { play: { playVariant: '14' }, read: ({ chart }) => chart.laneMode, as: '14 KEY DP' },
  randomDraws: {
    play: {
      randomDraws: [{ kind: 'random', max: 2, value: 1 }] as unknown as NonNullable<PlayerOptions['randomDraws']>,
    },
    read: ({ play }) => play.randomDraws?.length,
    as: 1,
  },
  conditionalChart: conditional({}, ({ chart }) => chart.conditionalBlocks?.map(({ branch }) => branch), [0]),
  conditionalLamp: conditional({ conditionalLamp: 'HARD' }, ({ chart }) => chart.conditionalLamp, 'HARD'),
  conditionalSelections: conditional(
    { conditionalSelections: [1] },
    ({ chart }) => chart.conditionalBlocks?.map(({ branch }) => branch),
    [1],
  ),
  conditionalSelections2P: conditional(
    { battleMode: 'TWO-PLAYER', conditionalSelections: [0], conditionalSelections2P: [1] },
    ({ chart }) => chart.conditionalBlocks?.map(({ branch, secondPlayer }) => [branch, secondPlayer?.branch]),
    [[0, 1]],
  ),

  // When and how fast.
  speed: { play: { speed: 1.25 }, read: ({ play }) => play.tempo, as: 1.25 },
  openingMeasureSeconds: {
    play: { openingMeasureSeconds: 1 },
    read: ({ play }) => play.openingMeasureUs,
    as: 1_000_000,
  },
  startAtSeconds: { noReplay: { startAtSeconds: 1 } },
};

/** A few keys late, a few notes missed. The 2P player of a two-player play presses the same. */
const PRESSES = [
  [1000, '1', 40],
  [1290, '6', 40],
  [1560, '1', 40],
  [2030, '3', 400],
  [3010, '2', 40],
  [3130, '2', 40],
  [4180, '4', 40],
] as const;

async function play(options: Settings, chart: BeMusicJSON = CHART): Promise<PlayObservation> {
  const sides = options.battleMode === 'TWO-PLAYER' ? ['1', '2'] : ['1'];
  return observePlay({
    driver: 'manual',
    chart: structuredClone(chart),
    script: PRESSES.flatMap(([atMs, key, holdMs]) =>
      tap(
        atMs,
        sides.map((side) => side + key),
        holdMs,
      ),
    ).sort((left, right) => left.atMs - right.atMs),
    options,
  });
}

/** What re-judging a replay must find again of the play: the counts, the combo, the score and the gauge. */
const outcome = ({ judge, exScore, maxCombo, noteCount, gauge }: ReturnType<typeof simulateReplay>) => ({
  judge,
  exScore,
  maxCombo,
  noteCount,
  gauge: { type: gauge.type, final: Math.round(gauge.final * 1e6) / 1e6, cleared: gauge.cleared },
});

// The options that draw (generated notes, ADD) draw the same in every run.
beforeEach(() => {
  let draw = 0;
  vi.spyOn(Math, 'random').mockImplementation(() => (draw = (draw + 0.37) % 1));
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the play settings in a replay', () => {
  for (const [setting, entry] of Object.entries(SETTINGS)) {
    if ('unrecorded' in entry) continue;
    if ('noReplay' in entry) {
      test(`${setting}: the play records none`, async () => {
        const played = await play(entry.noReplay);
        expect(played.outcome).not.toMatch(/^error/);
        expect(played.replay).toBeUndefined();
      });
      continue;
    }
    test(`${setting}: held by the replay, and judged by again`, async () => {
      const { replay, outcome: ended } = await play(entry.play, entry.chart);
      expect(ended).toBe('completed');
      expect(entry.read(replay!)).toEqual(entry.as);
      const { ruleset } = replay!.play.rules;
      expect(outcome(simulateReplay(replay!, { ruleset }))).toEqual(outcome(replay!.results!.native!));
      if (replay!.results!.secondPlayer === undefined) return;
      expect(outcome(simulateReplay(replay!, { ruleset, player: 2 }))).toEqual(outcome(replay!.results!.secondPlayer));
    });
  }
});

describe('two players', () => {
  // The settings that decide how a press is judged or what the gauge does, which are the play's and not a player's.
  const shared = [
    'judgeRuleset',
    'judgeAlgorithm',
    'lr2Gambol',
    'customJudge',
    'judgeWindowMs',
    'bmsonTotalMode',
    'gauge',
    'endOnFailure',
    'gaugeAutoShift',
    'bottomShiftableGauge',
  ] as const satisfies readonly (keyof Settings)[];

  test.each(shared)('%s: the same notes and keys give both the same result, live and judged again', async (setting) => {
    const { play: settings, chart } = SETTINGS[setting] as Recorded;
    const { replay } = await play({ ...settings, battleMode: 'TWO-PLAYER' }, chart);
    const { native, secondPlayer } = replay!.results!;
    expect(outcome(secondPlayer!)).toEqual(outcome(native!));
    const { ruleset } = replay!.play.rules;
    expect(resolveReplayGaugePick(replay!.play, 2)).toBe(resolveReplayGaugePick(replay!.play, 1));
    for (const player of [1, 2] as const)
      expect(outcome(simulateReplay(replay!, { ruleset, player }))).toEqual(outcome(native!));
  });
});
