import { createReplayRules } from './rules.ts';
import type { ChartOptionState, ChartPlayOptions } from '@be-music/chart-model';
import type { EveryField } from '@be-music/shared-utils/core';
import { describe, expect, test } from 'vite-plus/test';
import { NONSTOP_STITCH_VERSION } from '../course/nonstop/stitch-version.ts';
import type { RulesetChartFacts } from '../ruleset/facts.ts';
import {
  BE_MUSIC_COURSE_REPLAY_FORMAT,
  parseCourseReplay,
  type ReplayCourseResult,
  type StagedCourseReplay,
  type NonstopCourseReplay,
} from './course.ts';
import {
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  parseReplay,
  type BeMusicReplay,
  type ReplayChart,
  type ReplayInputEvent,
  type ReplayNote,
  type ReplayPlay,
  type ReplayRulesetResult,
} from './format.ts';
import { ReplayParseError } from './parse.ts';

// A replay and a course replay with every object the format has. `EveryField` keeps the sections whole: a field added to
// one of their types does not compile until it has a value here, and the walk below then reaches the objects inside it.

const NOTE: EveryField<ReplayNote> = {
  channel: '11',
  sourceChannel: '12',
  generatedLongNote: true,
  type: 'long',
  timeUs: 1_000_000,
  endTimeUs: 2_000_000,
  playedEndTimeUs: 2_100_000,
  lnMode: 2,
  sourceLNMode: 1,
  doubled: true,
  damage: 10,
  uncounted: true,
  conditional: { block: 0, branch: 1, clock: true, alternate: 1 },
  movedAtUs: 500_000,
  deciding: { blocks: [0], leaves: 0 },
  defaultTimeUs: 3,
  changes: [{ block: 0, clock: true, timeUs: 1_100_000, endTimeUs: 2_200_000, inPlay: true }],
  // Another type's: a potion's, a mine's, that of a note a modifier shortened and those of a FREE ZONE.
  recovery: undefined,
  silent: undefined,
  beat: undefined,
  // On a note without a tag.
  alternate: undefined,
  tailRemoved: undefined,
  zone: undefined,
  zoneInner: undefined,
};
const JUDGE_RANK: EveryField<ReplayChart['judgeRank']> = {
  rank: { value: 2, unit: 'index' },
  defExRank: 100,
  timeline: [{ timeUs: 4_000_000, exRankValue: 48 }],
  stageRanks: [{ timeUs: 0, rank: 2, table: 'chart' }],
};
const CHART_OPTION_STATE: EveryField<ChartOptionState> = {
  hiSpeed: 2,
  bgaMode: 1,
  hidden: 'SUDDEN',
  changeHS: 'ACCEL',
  crazySize: 'BIG',
  crazyWave: 'XWAVE',
  crazyColor: 'STAR',
  crazySpin: 'SPIN',
  crazyClone: 'CLONE2',
  crazyLine: 'LINEMOVE',
  crazyJudge: 'HIDJUDGE',
  crazyDark: 'DARK',
  crazyReverse: 'REVERSE',
};
const CHART_PLAY_OPTIONS: EveryField<ChartPlayOptions> = {
  random: 'MIRROR',
  judge: 'GOOD2BAD',
  hellJudge: true,
  addMine: true,
  notes: 'DOUBLE',
  baseSpeed: 1.5,
  strictMine: true,
};
const CHART: EveryField<ReplayChart> = {
  chartOptions: { version: 0, initial: CHART_OPTION_STATE, cues: [{ timeUs: 1, state: { hiSpeed: 3 } }] },
  chartPlayOptions: { version: 0, options: CHART_PLAY_OPTIONS },
  headerBPM: 130,
  bpmRange: { min: 100, max: 200 },
  title: 'title',
  subtitle: 'subtitle',
  artist: 'artist',
  genre: 'genre',
  playLevel: '12',
  difficulty: 3,
  sha256: 'a'.repeat(64),
  md5: 'b'.repeat(32),
  chartFingerprint: `bmfp0:${'c'.repeat(64)}`,
  playFingerprint: `bmfp0:${'d'.repeat(64)}`,
  sourceFormat: 'bms',
  bmd: true,
  laneMode: '7 KEY SP',
  total: { value: 300, unit: 'absolute' },
  lnMode: 2,
  judgeRank: JUDGE_RANK,
  reversalTimeUs: 3_000_000,
  reversalActivationUs: 2_900_000,
  conditionalBlocks: [
    {
      timeUs: 500_000,
      defaultBranch: 0,
      branch: 1,
      secondPlayer: { branch: 1, timeUs: 600_000, earlierTimes: [{ timeUs: 650_000, until: 0 }] },
      previousReversal: { timeUs: 2_500_000 },
      earlierTimes: [{ timeUs: 550_000, until: 0 }],
    },
    { timeUs: 700_000, defaultBranch: 0, parent: { block: 0, branch: 1 } },
  ],
  conditionalLamp: 'HARD',
  notes: [NOTE],
  arrangedNotes: { removed: [0], added: [NOTE], changesRecorded: true },
  backgroundNotes: [NOTE],
};
const INPUT: EveryField<ReplayInputEvent> = {
  timeUs: 990_000,
  action: 'down',
  channels: ['11'],
  source: 0,
  code: 'KeyZ',
  spin: 'cw',
  // `true` on an 'up' only, which has neither `spin` nor `undecided`.
  inferred: undefined,
  undecided: { waited: true, noteTimeUs: 1_000_000 },
};
const NOTE_COUNTS = { normal: 7, long: { 1: 0, 2: 0, 3: 0, 4: 0 } };
/** The sections of `play` that hold objects. `parse-play.test.ts` has every field of it. */
const PLAY: ReplayPlay = {
  inputSources: [
    { id: 0, kind: 'turntable', device: 'controller', label: 'tt', direction: 'down', deviceName: 'Controller' },
  ],
  analogScratch: { algorithm: 'be-music/1', thresholdTicks: 2, stopMs: 100 },
  mode: 'manual',
  autoScratch: { p1: false, p2: false },
  gauge: { p1: 'GROOVE' },
  rules: createReplayRules('lr2'),
  end: { reason: 'complete' },
  randomLane: { p1: 'MIRROR', p2: 'RANDOM' },
  randomDraws: [{ command: 'RANDOM', range: 2, value: 1 }],
  customJudge: {
    keyPerfectGreat: 100,
    keyGreat: 90,
    keyGood: 80,
    scratchPerfectGreat: 70,
    scratchGreat: 60,
    scratchGood: 50,
    longNoteMargin: 0,
  },
  scroll: { modifier: 'ADD', section: 4, rate: 0.25, timeline: [{ timeUs: 0, speed: 1 }] },
  playerChartPlayOptions: { judge: 'GOOD2BAD' },
  lr2Mania: {
    addNotes: 10,
    loudness: 20,
    addLongNotes: 30,
    addMines: 40,
    seed: '12345',
  },
  course: {
    kind: 'nonstop',
    gaugeSet: '7k',
    judge: 'no-good',
    carryIn: { gauges: { CLASS: 60, EXCLASS: 40, EXHARDCLASS: 0 }, gauge: 60, combo: 31, maxCombo: 120 },
    rate: 1.1,
    gaugeNotes: { all: NOTE_COUNTS, autoScratch: NOTE_COUNTS, uncounted: NOTE_COUNTS },
  },
  tempoChanges: [{ timeUs: 1, tempo: 0.5 }],
  view: { hiSpeed: 2, covers: [{ side: '1P', sudden: 0.2, hidden: 0, lift: 0.1 }] },
  viewChanges: [{ timeUs: 2, hiSpeed: 4, covers: [{ side: '1P', sudden: 0.3, hidden: 0, lift: 0.1 }] }],
  controlInputs: [{ timeUs: 3, action: 'down', button: '1P-start', code: 'KeyQ' }],
  options: { displayAreaInfo: 'ON' },
  optionChanges: [{ timeUs: 4, values: { displayAreaInfo: 'OFF' } }],
};
const RESULT: EveryField<ReplayRulesetResult> = {
  ruleset: 'be-music/native',
  judge: { pgreat: 1, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
  fast: 0,
  slow: 0,
  exScore: 2,
  noteCount: 1,
  fullCombo: true,
  playedNoteCount: 1,
  maxCombo: 1,
  minePoor: 0,
  judgedNotes: 1,
  score: 200_000,
  djLevel: 'AAA',
  gauge: { values: { GROOVE: 80 }, type: 'GROOVE', source: 'lr2', final: 80, cleared: true, failedMidPlay: false },
  course: { combo: 1, maxCombo: 1 },
};
const REPLAY: EveryField<BeMusicReplay> = {
  format: BE_MUSIC_REPLAY_FORMAT,
  version: BE_MUSIC_REPLAY_VERSION,
  createdAt: '2026-08-17T01:02:03.456Z',
  recorder: { name: 'be-music-web', version: '0.5.0', build: '6471cd16', engine: '0.8.0', platform: 'web' },
  clock: { unit: 'us', origin: 'chart-zero' },
  chart: CHART,
  inputs: [INPUT],
  play: PLAY,
  results: { native: RESULT },
};

const FACTS: EveryField<RulesetChartFacts> = {
  sourceFormat: 'bms',
  laneMode: '7 KEY SP',
  total: { value: 300, unit: 'absolute' },
  lnMode: 1,
  judgeRank: JUDGE_RANK,
  notes: NOTE_COUNTS,
};
const COURSE_RESULT: EveryField<ReplayCourseResult> = {
  ruleset: 'be-music/native',
  judge: RESULT.judge,
  fast: 0,
  slow: 0,
  exScore: 2,
  noteCount: 8,
  missCount: 7,
  maxCombo: 1,
  minePoor: 0,
  judgedNotes: 1,
  fullCombo: false,
  djLevel: 'F',
  gauge: { type: 'GRADE', source: 'lr2', final: 80, cleared: false },
  stagesPlayed: 1,
  lamp: 'FAILED',
  trophy: 'silver',
  stages: [RESULT],
};
const COURSE_FILE = {
  format: BE_MUSIC_COURSE_REPLAY_FORMAT,
  version: BE_MUSIC_REPLAY_VERSION,
  createdAt: '2026-08-17T01:02:03.456Z',
  recorder: { name: 'be-music-web' },
  course: {
    name: 'Course',
    kind: 'grade',
    constraints: ['no_good'],
    trophies: [{ name: 'silver', missRate: 10, scoreRate: 50 }],
    release: false,
  },
  results: { native: COURSE_RESULT },
} satisfies Partial<StagedCourseReplay>;
const COURSE: EveryField<Omit<StagedCourseReplay, 'nonstop'>> = {
  ...COURSE_FILE,
  stages: [
    { played: true, replay: REPLAY },
    { played: false, sha256: 'e'.repeat(64), md5: 'f'.repeat(32), chartFingerprint: 'bmfp0:0', facts: FACTS },
  ],
};
const NONSTOP_COURSE: EveryField<Omit<NonstopCourseReplay, 'stages'>> = {
  ...COURSE_FILE,
  course: { ...COURSE_FILE.course, kind: 'nonstop' },
  nonstop: {
    connections: ['cut'],
    placement: 'intended',
    stitch: NONSTOP_STITCH_VERSION,
    replay: REPLAY,
    stages: [
      {
        chart: {
          title: 'Title',
          subtitle: '[ANOTHER]',
          artist: 'Artist',
          genre: 'Genre',
          playLevel: '12',
          difficulty: 4,
          sha256: 'a'.repeat(64),
          md5: 'b'.repeat(32),
          chartFingerprint: 'bmfp0:1',
          bmd: true,
        },
        offsetUs: 0,
        windowStartUs: 0,
        windowEndUs: 3_000_000,
        rate: 1,
        randomDraws: [{ command: 'RANDOM', range: 2, value: 1 }],
      },
      { chart: {}, offsetUs: 3_000_000, windowStartUs: 3_000_000, windowEndUs: 6_000_000, rate: 1 },
    ],
    noteStages: [0],
  },
};

type JSONObject = Record<string, unknown>;
const copy = (value: unknown): JSONObject => JSON.parse(JSON.stringify(value)) as JSONObject;

/** The path of every object in `value`, as the reader's messages write one; the root is ''. */
function objectPaths(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((entry, index) => objectPaths(entry, `${path}[${index}]`));
  if (typeof value !== 'object' || value === null) return [];
  const fields = Object.entries(value);
  return [path, ...fields.flatMap(([key, entry]) => objectPaths(entry, path === '' ? key : `${path}.${key}`))];
}

/** `value` with a field nobody knows added to the object at `path`. */
function withUnknownField(value: unknown, path: string): JSONObject {
  const root = copy(value);
  let target = root;
  for (const key of path.split(/[.[\]]+/).filter((part) => part !== '')) target = target[key] as JSONObject;
  target.futureField = 1;
  return root;
}

/** The chart's option programs say which part has the field, not its name. */
const REFUSED = /futureField: |^chart\.chart(Play)?Options: unknown (program|effective state|cue) field$/;

/** Objects whose names the format leaves open: what the player's options are called. */
const OPEN_NAMES = ['play.options', 'play.optionChanges[0].values'];

describe('a field the reader does not know', () => {
  test('the replays of these tests are readable as they are', () => {
    expect(copy(parseReplay(copy(REPLAY)))).toEqual(copy(REPLAY));
    expect(copy(parseCourseReplay(copy(COURSE)))).toEqual(copy(COURSE));
    expect(copy(parseCourseReplay(copy(NONSTOP_COURSE)))).toEqual(copy(NONSTOP_COURSE));
  });

  test.each(objectPaths(copy(REPLAY)).filter((path) => !OPEN_NAMES.includes(path)))(
    'refuses the replay it is in: %j',
    (path) => {
      expect(() => parseReplay(withUnknownField(REPLAY, path))).toThrow(REFUSED);
    },
  );

  test.each(
    [COURSE, NONSTOP_COURSE].flatMap((course) =>
      objectPaths(copy(course))
        // The replays inside are read as a replay of their own is; one path each shows that they are.
        .filter((path) => !/\breplay\../.test(path))
        .map((path) => [course.course.kind, path, course] as const),
    ),
  )('refuses the course replay it is in: %s, %j', (_kind, path, course) => {
    expect(() => parseCourseReplay(withUnknownField(course, path))).toThrow(REFUSED);
  });

  test.each([
    ['', 'futureField: unknown field'],
    ['chart', 'chart.futureField: unknown field'],
    ['chart.notes[0]', 'chart.notes[0].futureField: unknown field'],
    ['chart.judgeRank.stageRanks[0]', 'chart.judgeRank.stageRanks[0].futureField: unknown field'],
    ['inputs[0].undecided', 'inputs[0].undecided.futureField: unknown field'],
    ['play', 'play.futureField: unknown field'],
    ['play.customJudge', 'play.customJudge.futureField: unknown field'],
    ['play.viewChanges[0].covers[0]', 'play.viewChanges[0].covers[0].futureField: unknown field'],
    ['play.course.carryIn', 'play.course.carryIn.futureField: unknown field'],
    ['results.native.gauge', 'results.native.gauge.futureField: unknown field'],
  ])('is named with its path: %j', (path, message) => {
    expect(() => parseReplay(withUnknownField(REPLAY, path))).toThrow(new ReplayParseError(message));
  });

  test.each([
    ['stages[0].replay.play', 'stages[0].replay: play.futureField: unknown field'],
    ['stages[1].facts.judgeRank', 'stages[1].facts.judgeRank.futureField: unknown field'],
    ['results.native', 'results.native.futureField: unknown field'],
    ['results.native.stages[0]', 'results.native.stages[0].futureField: unknown field'],
  ])('is named with its path in a course replay: %j', (path, message) => {
    expect(() => parseCourseReplay(withUnknownField(COURSE, path))).toThrow(new ReplayParseError(message));
  });

  test.each([
    ['nonstop.stages[0]', 'nonstop.stages[0].futureField: unknown field'],
    ['nonstop.stages[0].chart', 'nonstop.stages[0].chart.futureField: unknown field'],
    ['nonstop.replay.play', 'nonstop.replay: play.futureField: unknown field'],
  ])('is named with its path in a NONSTOP course replay: %j', (path, message) => {
    expect(() => parseCourseReplay(withUnknownField(NONSTOP_COURSE, path))).toThrow(new ReplayParseError(message));
  });

  test('a course is played stage by stage or as a NONSTOP run, never both', () => {
    const { stages } = copy(COURSE);
    const { nonstop } = copy(NONSTOP_COURSE);
    expect(() => parseCourseReplay({ ...copy(NONSTOP_COURSE), stages })).toThrow('stages: unknown field');
    const neither = "course.kind: expected 'nonstop' on a NONSTOP run, and only there";
    expect(() => parseCourseReplay({ ...copy(COURSE), stages: undefined, nonstop })).toThrow(neither);
    expect(() => parseCourseReplay({ ...copy(NONSTOP_COURSE), stages, nonstop: undefined })).toThrow(neither);
  });

  test('a name the format leaves open is kept', () => {
    for (const path of OPEN_NAMES) {
      const replay = withUnknownField(REPLAY, path);
      expect(copy(parseReplay(replay))).toEqual(replay);
    }
  });

  test('a field left undefined in memory is no field: a file would not have it', () => {
    expect(copy(parseReplay({ ...REPLAY, futureField: undefined }))).toEqual(copy(REPLAY));
  });

  test('a renamed field no longer passes for a play without it', () => {
    const replay = copy(REPLAY);
    const { customJudge, ...play } = replay.play as JSONObject;
    expect(() => parseReplay({ ...replay, play: { ...play, customJudgment: customJudge } })).toThrow(
      'play.customJudgment: unknown field',
    );
  });

  test('a replay of other rules is refused by their revision, whatever else it holds', () => {
    const replay = withUnknownField(REPLAY, 'play');
    ((replay.play as JSONObject).rules as JSONObject).longNotes = 1;
    expect(() => parseReplay(replay)).toThrow('play.rules.longNotes: unsupported revision 1');
    const future = { ...withUnknownField(REPLAY, ''), version: '1.0.0' };
    expect(() => parseReplay(future)).toThrow('version: unsupported version "1.0.0"');
    const course = withUnknownField(NONSTOP_COURSE, 'nonstop');
    (course.nonstop as JSONObject).stitch = NONSTOP_STITCH_VERSION + 1;
    expect(() => parseCourseReplay(course)).toThrow('nonstop.stitch: unsupported version');
  });
});
