import { DEFAULT_LR2_RANDOM_MIX_SETTINGS, type CourseDraft } from '@be-music/player-engine/course';
import { CLEAR_LAMPS, LR2_GAUGE_TYPES, type ScoreSummary } from '@be-music/player-engine/ruleset';
import {
  BGA_CYCLE,
  BGA_SIZE_CYCLE,
  DEFAULT_PLAY_OPTIONS,
  KEYS_FILTER_CYCLE,
  type ChartRankingState,
  type CourseView,
  type LibraryChart,
  type PlayOptions,
  type PlayResult,
} from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { LR2_BARGRAPH, LR2_NUM, LR2_OP, LR2_SLIDER, LR2_TEXT } from '../ids/index.ts';
import { lr2UnansweredNumber, type LR2BestRecord, type LR2Ranking, type LR2Rival } from './chart-facts.ts';
import { resolveLR2DecideState, type LR2DecideInput } from './decide.ts';
import { LR2_BATTLE_CYCLE } from './options.ts';
import { resolveLR2PlayState, type LR2PlayFrame, type LR2PlaySetup, type LR2PlayTarget } from './play.ts';
import { resolveLR2ResultState, type LR2ResultInput } from './result.ts';
import type { LR2Pace } from './score.ts';
import { resolveLR2SelectState, type LR2SelectInput } from './select.ts';
import type { LR2SongSceneInput } from './song-scene.ts';
import { makeChartWith, makeCourse } from './test-support.ts';
import { LR2_UNANSWERED_IDS, LR2_UNLIT_OPS } from './unanswered-ids.ts';

// Every input below is filled in (`Required`: a new optional one does not compile until it is), and with values that
// leave no number, graph or slider at 0: what still reads as nothing has no answer.

/** A 7 KEYS chart with everything a list entry can say of one. */
function fullChart(difficulty: number, playLevel: number): LibraryChart {
  const chart = makeChartWith(
    { channels: ['11', '12', '16', '18', '51', '03', '04'], difficulty, rank: 1 },
    { title: 'Title', subtitle: 'Subtitle', artist: 'Artist', genre: 'Genre', playLevel, bpm: 150, totalNotes: 1000 },
  );
  chart.chart.bmson.info.subartists = ['Subartist'];
  return chart;
}

const CHART = fullChart(5, 11);
const CLOCK = { year: 2026, month: 10, day: 16, hour: 9, minute: 5, second: 30 };
const STAGES = Array.from({ length: 10 }, (_, index) => `Stage ${index + 1}`);
const OPTIONS: PlayOptions = {
  ...DEFAULT_PLAY_OPTIONS,
  hiSpeed: 2.5,
  judgeTimingMs: 5,
  laneCover: true,
  shutter: 0.3,
  liftOn1P: true,
  liftOn2P: true,
};
const RECORD: Required<LR2BestRecord> = {
  lamp: 'HARD',
  exScore: 901,
  maxCombo: 300,
  missCount: 80,
  playCount: 12,
  clearCount: 7,
  failCount: 5,
  score: 90_000,
  judgments: { perfect: 400, great: 101, good: 50, bad: 40, poor: 30, emptyPoor: 10 },
  lr2ClearOptions: 1,
};
const RIVAL: Required<LR2Rival> = { name: 'Rival', exScore: 1100, lamp: 'NORMAL' };
const RANKING: Required<LR2Ranking> = {
  state: 'loaded',
  players: 50,
  clearedPlayers: 30,
  fullComboPlayers: 10,
  myRank: 4,
  previousRank: 9,
};
const COURSE: Required<CourseView> = {
  kind: 'nonstop',
  title: 'Course',
  stages: STAGES.map((title, index) => ({ title, subtitle: title, level: index + 1, difficulty: 3 })),
  stageIndex: 1,
  connections: STAGES.slice(1).map(() => 'fade'),
};
const SONG_SCENE: Required<LR2SongSceneInput> = {
  options: OPTIONS,
  course: COURSE,
  customOps: [900],
  volumes: { master: 0.9, key: 0.8, bgm: 0.7 },
  replaySave: 'always',
  playerName: 'Player',
  gaugeTotal: 300,
  laneLayouts: { '1P': 7_654_321, '2P': 1_234_567 },
  record: RECORD,
  separateLamps: { extra: RECORD },
  rival: RIVAL,
  siblings: [1, 2, 3, 4, 5].map((difficulty) => ({ chart: fullChart(difficulty, difficulty * 2), lamp: 'EASY' })),
  ranking: RANKING,
  bpmRange: { min: 75, max: 300 },
  readme: true,
  replayExists: true,
  playerTotals: {
    plays: 9,
    clears: 6,
    fails: 3,
    judgments: { perfect: 6, great: 5, good: 4, bad: 3, poor: 2, emptyPoor: 1 },
    combo: 40,
    maxCombo: 70,
    playSeconds: 900,
  },
  courseNotes: 5000,
};
const DRAFT: CourseDraft = {
  kind: 'nonstop',
  name: 'Draft',
  stages: STAGES.slice(0, 9).map((title) => ({ md5: title, keyMode: 7, title, subtitle: title })),
};
const SELECT: Required<LR2SelectInput> = {
  ...SONG_SCENE,
  focused: { kind: 'chart', chart: CHART },
  options: OPTIONS,
  openPanels: [1],
  searchText: 'search',
  listPosition: 0.5,
  favorite: true,
  courseMaker: {
    draft: DRAFT,
    defaultConnection: 'fade',
    namePrompt: 'Name',
    randomMixSettings: DEFAULT_LR2_RANDOM_MIX_SETTINGS,
  },
  clock: CLOCK,
  fps: 60,
};
const SELECT_COURSE: Required<LR2SelectInput> = {
  ...SELECT,
  focused: {
    kind: 'course',
    course: makeCourse({ stages: STAGES.map((title, index) => ({ title, chart: fullChart(3, index + 1) })) }),
  },
};
const DECIDE: Required<LR2DecideInput> = { ...SONG_SCENE, chart: CHART, replay: true, clock: CLOCK, fps: 60 };

const SCORE: ScoreSummary = {
  total: 1000,
  perfect: 500,
  great: 101,
  good: 60,
  bad: 30,
  poor: 20,
  emptyPoor: 5,
  exScore: 1101,
  score: 123_456,
};
const SCORE_2P: ScoreSummary = { ...SCORE, perfect: 450, exScore: 1001 };
const EARLY_LATE = {
  GREAT: { early: 60, late: 41 },
  GOOD: { early: 20, late: 40 },
  BAD: { early: 10, late: 20 },
};
const PLAY_SETUP: Required<LR2PlaySetup> = {
  ...SONG_SCENE,
  chart: CHART,
  lanes: { playVariant: '7', channels: ['11', '18'] },
  features: { longNote: true, bpmChange: true, bga: true },
  options: OPTIONS,
  gauge: 'GROOVE',
  gauge2P: 'GROOVE',
  courseGauge: true,
  replay: true,
  flipResult: true,
};
const RUNNING_PLAY: Required<LR2PlayFrame['play']> = {
  gauge: 54,
  combo: 12,
  maxCombo: 30,
  courseCombo: { combo: 120, maxCombo: 300 },
  view: {
    hiSpeed: { player: 2.5 },
    covers: (['1P', '2P'] as const).map((side) => ({
      side,
      sudden: 0.3,
      suddenOn: true,
      hidden: 0.2,
      hiddenOn: true,
      lift: 0.1,
      liftOn: true,
    })),
  },
  earlyLate: EARLY_LATE,
};
const BEST: Required<LR2Pace> = { exScore: 701, finalEXScore: 901 };
const TARGET: Required<LR2PlayTarget> = { exScore: 801, finalEXScore: 1203, name: 'Target' };
const PLAY_FRAME: Required<LR2PlayFrame> = {
  play: RUNNING_PLAY,
  score: SCORE,
  seconds: 75,
  time: { playedSeconds: 75, lengthSeconds: 200 },
  loaded: true,
  loadProgress: 1,
  nonstopStage: 1,
  displayedScore: 100_000,
  displayedGauge: 50,
  bpm: 150,
  rolledBPM: 1,
  fps: 60,
  clock: CLOCK,
  judgeTimingMs: 3,
  secondPlayer: { play: RUNNING_PLAY, score: SCORE_2P, displayedGauge: 40, displayedScore: 90_000 },
  judgments: { '1P': 'GREAT', '2P': 'GOOD' },
  lastHitMs: { '1P': -12, '2P': 15 },
  missShown: { '1P': true, '2P': true },
  coverKeysHeld: { '1P': true, '2P': true },
  best: BEST,
  target: TARGET,
};

const PLAY_RESULT_2P: PlayResult = {
  score: SCORE_2P,
  maxCombo: 200,
  missCount: 60,
  gauge: 80,
  finalGauge: { current: 80, max: 100, border: 80 },
  cleared: true,
  playSeconds: 75,
  playLengthSeconds: 200,
  chart: CHART,
  gaugeHistory: [],
  scoreHistory: [],
  lamp: 'NORMAL',
  assisted: false,
  savesScore: true,
  battleMode: 'OFF',
  gaugeType: 'GROOVE',
  gaugeTotal: 300,
  earlyLate: { ...EARLY_LATE, PERFECT: { early: 1, late: 1 }, POOR: { early: 0, late: 0 } },
};
const PLAY_RESULT: PlayResult = { ...PLAY_RESULT_2P, score: SCORE, maxCombo: 310, secondPlayer: PLAY_RESULT_2P };
const RESULT: Required<LR2ResultInput> = {
  ...SONG_SCENE,
  result: PLAY_RESULT,
  flipResult: false,
  target: { exScore: 1203, name: 'Target' },
  rankingCounts: false,
  rankingMessage: 'Sent',
  clock: CLOCK,
  fps: 60,
};

/** The states an id may be answered in, by screen: a course bar has what a chart does not. */
const STATES = {
  select: [resolveLR2SelectState(SELECT), resolveLR2SelectState(SELECT_COURSE)],
  decide: [resolveLR2DecideState(DECIDE)],
  play: [resolveLR2PlayState(PLAY_SETUP, PLAY_FRAME)],
  result: [resolveLR2ResultState(RESULT)],
};

/** The names of the ids of `table` that `answers` is false for, in order. */
function namesWithout(table: Readonly<Record<string, number>>, answers: (id: number) => boolean): string[] {
  return Object.keys(table).filter((name) => !answers(table[name]!));
}

/** The names of the listed ids, in the order of `table`; an id listed twice is named twice. */
function namesOf(table: Readonly<Record<string, number>>, listed: readonly number[]): string[] {
  return Object.keys(table).flatMap((name) => listed.filter((id) => id === table[name]).map(() => name));
}

describe.each(['select', 'decide', 'play', 'result'] as const)('the ids %s leaves unanswered', (screen) => {
  const states = STATES[screen];
  const listed = LR2_UNANSWERED_IDS[screen];

  it('are the numbers listed', () => {
    const answers = (id: number): boolean =>
      states.some((state) => ![undefined, lr2UnansweredNumber(id)].includes(state.number(id)));
    expect(namesWithout(LR2_NUM, answers)).toEqual(namesOf(LR2_NUM, listed.numbers));
  });

  it('are the texts listed', () => {
    const answers = (id: number): boolean => states.some((state) => (state.text(id) ?? '') !== '');
    expect(namesWithout(LR2_TEXT, answers)).toEqual(namesOf(LR2_TEXT, listed.texts));
  });

  it('are the sliders listed', () => {
    const answers = (id: number): boolean => states.some((state) => (state.slider(id) ?? 0) !== 0);
    expect(namesWithout(LR2_SLIDER, answers)).toEqual(namesOf(LR2_SLIDER, listed.sliders));
  });

  it('are the bar graphs listed', () => {
    const answers = (id: number): boolean => states.some((state) => (state.bargraph(id) ?? 0) !== 0);
    expect(namesWithout(LR2_BARGRAPH, answers)).toEqual(namesOf(LR2_BARGRAPH, listed.bargraphs));
  });
});

/** EX scores over {@link SCORE}'s 1000 notes that reach every rank, AAA to F, and 0. */
const RANK_SCORES = [1900, 1600, 1400, 1200, 1000, 800, 600, 100, 0];
const TENS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** The ops lit over inputs that go through every choice, lamp, rank, count and moment an op tells apart. */
function litOps(): ReadonlySet<number> {
  const lit = new Set<number>();
  const add = ({ ops }: { readonly ops: ReadonlySet<number> }): void => {
    for (const op of ops) lit.add(op);
  };
  const select = (input: Partial<LR2SelectInput>): void =>
    add(resolveLR2SelectState({ options: DEFAULT_PLAY_OPTIONS, ...input }));
  const decide = (input: Partial<LR2DecideInput>): void => add(resolveLR2DecideState({ chart: CHART, ...input }));
  const play = (setup: Partial<LR2PlaySetup>, frame: Partial<LR2PlayFrame>): void =>
    add(resolveLR2PlayState({ ...PLAY_SETUP, ...setup }, { ...PLAY_FRAME, ...frame }));
  const result = (input: Partial<LR2ResultInput>, changes: Partial<PlayResult> = {}): void =>
    add(resolveLR2ResultState({ ...RESULT, ...input, result: { ...PLAY_RESULT, ...changes } }));

  for (const state of Object.values(STATES).flat()) add(state);

  // The options.
  const options = (changes: Partial<PlayOptions>): void => decide({ options: { ...DEFAULT_PLAY_OPTIONS, ...changes } });
  for (const keysFilter of KEYS_FILTER_CYCLE) options({ keysFilter });
  for (const battleMode of LR2_BATTLE_CYCLE) options({ battleMode });
  for (const bga of BGA_CYCLE) options({ bga });
  for (const bgaSize of BGA_SIZE_CYCLE) options({ bgaSize });
  for (const gauge of LR2_GAUGE_TYPES) options({ gauge1P: gauge, gauge2P: gauge });
  for (const on of [false, true]) {
    options({ autoPlay: on, scoreGraph: on, autoScratch1P: on, autoScratch2P: on, lr2ExtraMode: on });
    decide({ replay: on, readme: on, replayExists: on });
  }

  // The chart and its folder.
  for (const channels of [['11'], ['11', '18'], ['11', '21'], ['11', '18', '21', '28']]) {
    const chart = makeChartWith({ channels });
    decide({ chart });
    result({}, { chart });
  }
  const popn = makeChartWith({ modeHint: 'popn-9k' });
  decide({ chart: popn });
  result({}, { chart: popn });
  for (const rank of [0, 1, 2, 3]) decide({ chart: makeChartWith({ rank }) });
  const full = makeChartWith({ difficulty: 1 });
  Object.assign(full.chart.metadata, { stageFile: 'a.png', banner: 'b.png', backBMP: 'c.png' });
  full.chart.bms.controlFlow = [{ kind: 'directive', command: 'RANDOM', value: '2' }];
  decide({ chart: full });
  for (const playLevel of [1, 99]) {
    const folder = [1, 2, 3, 4, 5].map((difficulty) => ({ chart: fullChart(difficulty, playLevel) }));
    for (const { chart } of folder) decide({ chart, siblings: folder });
    decide({ chart: fullChart(0, playLevel), siblings: [...folder, ...folder] });
  }

  // The records.
  for (const lamp of CLEAR_LAMPS) decide({ record: { lamp, lr2ClearOptions: -1 }, rival: { lamp, exScore: 0 } });
  for (const exScore of RANK_SCORES) {
    decide({ record: { lamp: 'EASY', exScore }, rival: { lamp: 'EASY', exScore } });
    for (const flipResult of [false, true]) {
      result({ flipResult, record: { exScore }, target: { exScore } }, { score: { ...SCORE, exScore } });
    }
    play(
      {},
      {
        score: { ...SCORE, exScore: exScore * 0.7 },
        secondPlayer: { play: RUNNING_PLAY, score: { ...SCORE, exScore: exScore * 0.7 } },
      },
    );
  }
  for (const state of ['offline', 'none', 'waiting', 'loading', 'loaded', 'failed'] satisfies ChartRankingState[]) {
    for (const players of [0, 10]) decide({ ranking: { state, players } });
  }

  // The select screen.
  for (const panel of TENS.slice(1, 10)) select({ openPanels: [panel] });
  select({
    focused: { kind: 'folder', folder: { label: 'Folder', charts: [] } } as unknown as LR2SelectInput['focused'],
  });
  select({ courseMaker: { defaultConnection: 'fade', draft: { ...DRAFT, stages: [] } } });
  select({ ...SELECT_COURSE, courseMaker: { defaultConnection: 'fade' } });

  // The courses, a play and its result.
  for (const kind of ['nonstop', 'expert', 'grade'] as const) {
    for (const stageIndex of TENS.slice(0, 10)) decide({ course: { ...COURSE, kind, stageIndex } });
  }
  for (const tens of TENS) {
    const running = { ...RUNNING_PLAY, gauge: tens * 10 };
    play({}, { play: running, secondPlayer: { play: running, score: SCORE } });
  }
  for (const judgment of ['PERFECT', 'GREAT', 'GOOD', 'BAD', 'POOR', 'EMPTY_POOR'] as const) {
    play({}, { judgments: { '1P': judgment, '2P': judgment } });
  }
  play({}, { loaded: false, missShown: {} });
  result({}, { cleared: false });
  result({ record: { exScore: 0, missCount: 1000 } });
  return lit;
}

it('the ops no screen lights are the ones listed', () => {
  const lit = litOps();
  expect(namesWithout(LR2_OP, (op) => lit.has(op))).toEqual(namesOf(LR2_OP, LR2_UNLIT_OPS));
});
