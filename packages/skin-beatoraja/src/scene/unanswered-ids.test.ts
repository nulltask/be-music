import {
  DEFAULT_PLAY_OPTIONS,
  type ChartRanking,
  type CourseView,
  type LaneCoverState,
  type LibraryChart,
  type LibraryCourse,
  type LibraryEntry,
  type PlayOptions,
} from '@be-music/player-scene-model';
import { CLEAR_LAMPS, type ClearLamp } from '@be-music/player-engine/ruleset';
import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_BUTTON, BEATORAJA_NUM, BEATORAJA_TEXT } from '../runtime-ids.ts';
import type { BeatorajaChartTextInput } from './chart-text.ts';
import { resolveBeatorajaDecideNumber, type BeatorajaDecideInput } from './decide.ts';
import type { BeatorajaChartFacts, BeatorajaEarlyLate, BeatorajaScoreInput } from './inputs.ts';
import { resolveBeatorajaOptionIndex } from './option-index.ts';
import { resolveBeatorajaPlayOptionIndex } from './option-buttons.ts';
import {
  resolveBeatorajaPlayNumber,
  type BeatorajaPlayChartFacts,
  type BeatorajaPlayClock,
  type BeatorajaPlayNumberInput,
} from './play-numbers.ts';
import { resolveBeatorajaPlayText, type BeatorajaPlayTextInput } from './play-text.ts';
import {
  resolveBeatorajaResultNumber,
  resolveBeatorajaResultText,
  type BeatorajaResultFacts,
  type BeatorajaResultInput,
} from './result.ts';
import type { BeatorajaScreenNumberInput } from './screen-numbers.ts';
import type { BeatorajaScreenOpInput } from './screen-ops.ts';
import type { BeatorajaScreenTextInput } from './screen-text.ts';
import { resolveBeatorajaSelectNumber } from './select-numbers.ts';
import type { BeatorajaSelectRecord } from './select-record.ts';
import { resolveBeatorajaSelectRefValue, resolveBeatorajaSelectText, type BeatorajaSelectInput } from './select.ts';
import { BEATORAJA_UNANSWERED_IDS } from './unanswered-ids.ts';

// Every input below is filled in (`Required`: a new optional one does not compile until it is): what still reads as
// nothing has no answer.

const EARLY_LATE: Required<BeatorajaEarlyLate> = {
  PERFECT: { early: 300, late: 200 },
  GREAT: { early: 60, late: 41 },
  GOOD: { early: 20, late: 40 },
  BAD: { early: 10, late: 20 },
  POOR: { early: 5, late: 15 },
  MISS: { early: 3, late: 2 },
};
const SCORE: Required<BeatorajaScoreInput> = {
  total: 1000,
  perfect: 500,
  great: 101,
  good: 60,
  bad: 30,
  poor: 20,
  emptyPoor: 5,
  minePoor: 1,
  judgedNotes: 710,
  playedNoteCount: 1000,
  exScore: 1101,
  score: 123_456,
  fast: 80,
  slow: 81,
};
const OPTIONS: PlayOptions = {
  ...DEFAULT_PLAY_OPTIONS,
  hiSpeed: 2.5,
  noteDurationMs: 500,
  judgeTimingMs: 5,
  visualConstant: true,
};
const WALL_CLOCK = { year: 2026, month: 10, day: 16, hour: 9, minute: 5, second: 30 };
const SCREEN: Required<BeatorajaScreenNumberInput> & Required<BeatorajaScreenOpInput> = {
  wallClock: WALL_CLOCK,
  operatingMs: 3_661_000 + 60_000,
  fps: 60,
  volumes: { system: 0.9, key: 0.8, background: 0.7 },
  playerTotals: {
    plays: 9,
    clears: 6,
    fails: 3,
    judgments: { perfect: 6, great: 5, good: 4, bad: 3, poor: 2, emptyPoor: 1 },
    combo: 40,
    maxCombo: 70,
    playSeconds: 4000,
  },
  online: true,
  savesScore: true,
  playStyle: 'SINGLE',
  readme: true,
};
const TEXTS: Required<Omit<BeatorajaScreenTextInput, 'result'>> = {
  skin: { name: 'Skin', author: 'Author' },
  host: { version: 'Version', rankingName: 'Ranking', rankingPlayerName: 'Me' },
  options: { ...OPTIONS, scoreTarget: 'RATE_AAA' },
  judgeRuleset: 'beatoraja',
};
const CHART_TEXT: Required<BeatorajaChartTextInput> = {
  title: 'Title',
  subtitle: 'Subtitle',
  genre: 'Genre',
  artist: 'Artist',
  subartist: 'Subartist',
  md5: 'aa',
  sha256: 'bb',
  table: { name: 'Table', level: '12' },
};
const FACTS: Required<BeatorajaChartFacts> = {
  playVariant: '7',
  traits: {},
  difficulty: 4,
  judgeRank: 2,
  total: 300,
  lnMode: 2,
  subartist: 'Subartist',
  noteBreakdown: { normal: 700, ln: 100, scratch: 150, bss: 50 },
  density: {
    peak: { whole: 20, afterDot: 11 },
    end: { whole: 12, afterDot: 12 },
    average: { whole: 10, afterDot: 13 },
  },
  lengthSeconds: 135,
  bpmRange: { min: 75, max: 300 },
  mainBPM: 150,
};
const CHART = {
  id: 'a',
  title: 'Title',
  subtitle: 'Subtitle',
  genre: 'Genre',
  artist: 'Artist',
  playLevel: '11',
  totalNotes: 1000,
  bpm: 150,
  directoryLabel: 'Folder',
  chart: { bms: {}, bmson: { info: {} }, metadata: { difficulty: 4 } },
} as unknown as LibraryChart;
const STAGES = Array.from({ length: 10 }, (_, index) => `Stage ${index + 1}`);
const COURSE: Required<CourseView> = {
  kind: 'nonstop',
  title: 'Course',
  stages: STAGES.map((title, index) => ({ title, subtitle: title, level: index + 1, difficulty: 3 })),
  stageIndex: 1,
  connections: STAGES.slice(1).map(() => 'fade'),
};
const RANKING: Required<ChartRanking> = {
  state: 'loaded',
  sinceMs: 1,
  sentAtMs: 1,
  players: 53,
  clearedPlayers: 31,
  fullComboPlayers: 11,
  myRank: 4,
  previousRank: 9,
  rival: { name: 'Rival', exScore: 1213, lamp: 'NORMAL' },
  message: 'Sent',
};
const COVER: LaneCoverState = {
  side: '1P',
  sudden: 0.3,
  suddenOn: true,
  hidden: 0.2,
  hiddenOn: true,
  lift: 0.1,
  liftOn: true,
};
const PLAY_CHART: Required<BeatorajaPlayChartFacts> = {
  bpm: 150,
  mainBPM: 150,
  minBPM: 75,
  maxBPM: 300,
  bpmSegments: [{ timeMs: 0, bpm: 150 }],
  scrollRateAt: () => 1,
  playLevel: 11,
  judgeRank: 2,
  noteBreakdown: FACTS.noteBreakdown,
  density: FACTS.density,
};
const PLAY_CLOCK: Required<BeatorajaPlayClock> = {
  currentSeconds: 75,
  totalSeconds: 200,
  time: { playedSeconds: 75, lengthSeconds: 200 },
  reversalSeconds: 500,
};
const PLAY: Required<BeatorajaPlayNumberInput> = {
  ...SCREEN,
  score: SCORE,
  gauge: { current: 54.5, max: 100, clearThreshold: 80, effectiveTotal: 300, type: 'GROOVE' },
  combo: 12,
  maxCombo: 30,
  earlyLate: EARLY_LATE,
  chartTotal: 300,
  bestEXScore: 901,
  bestPaceEXScore: 701,
  targetEXScore: 1213,
  targetPaceEXScore: 803,
  judgeTimingMs: 5,
  hiSpeed: 2.5,
  cover: COVER,
  settledCover: COVER,
  chart: PLAY_CHART,
  clock: PLAY_CLOCK,
  plateDeltasMs: [-5, 6, 7],
  splitDeltasMs: [1, 2, 3, 4, 5, 6],
  plateCombos: [5, 6, 7],
};
const PLAY_TEXT: Required<BeatorajaPlayTextInput> = {
  ...TEXTS,
  chart: CHART_TEXT,
  course: COURSE,
  playerName: 'Player',
  targetName: 'Target',
};
const DECIDE: Required<BeatorajaDecideInput> = {
  ...SCREEN,
  chart: CHART,
  facts: FACTS,
  mainBPM: 150,
  course: COURSE,
  progress: 0.5,
  bga: true,
  playConfig: OPTIONS,
};
const RESULT_FACTS: Required<BeatorajaResultFacts> = {
  score: SCORE,
  judgedPoor: 20,
  fast: 80,
  slow: 81,
  maxCombo: 310,
  missCount: 55,
  finalGauge: { current: 80.5, max: 100, border: 80, total: 300 },
  gaugeType: 'GROOVE',
  gaugeGraphType: 'GROOVE',
  cleared: true,
  lamp: 'NORMAL',
  gaugeHistory: [],
  scoreHistory: [],
  judgeTimings: [
    { deltaMs: -10.55, judge: 'PERFECT' },
    { deltaMs: 6.31, judge: 'GREAT' },
    { deltaMs: -30.2, judge: 'GOOD' },
  ],
  earlyLate: EARLY_LATE,
  course: COURSE,
  courseRun: { playedNotes: 900, stageHistories: [] },
};
const RESULT: Required<BeatorajaResultInput> = {
  ...SCREEN,
  ...TEXTS,
  result: RESULT_FACTS,
  previousBest: { lamp: 'HARD', exScore: 901, maxCombo: 300, missCount: 80 },
  target: { exScore: 1213, name: 'Target' },
  ranking: RANKING,
  facts: FACTS,
  playLevel: 11,
  bpm: 150,
  bga: true,
  playConfig: OPTIONS,
  playerName: 'Player',
  chartTotal: 300,
  breakdown: FACTS.noteBreakdown,
  chart: CHART_TEXT,
};
const RECORD: Required<BeatorajaSelectRecord> = {
  exScore: 901,
  maxCombo: 300,
  missCount: 80,
  playCount: 12,
  clearCount: 7,
  failCount: 5,
  score: 90_000,
  judgments: { perfect: 400, great: 101, good: 50, bad: 40, poor: 30, emptyPoor: 10 },
  earlyLate: EARLY_LATE,
  lastPlayedAtMs: 1_790_000_000_000,
};
const LAMPS = Object.fromEntries(CLEAR_LAMPS.map((lamp, index) => [lamp, index + 1])) as Record<ClearLamp, number>;
const SELECT: Required<BeatorajaSelectInput> = {
  ...SCREEN,
  ...TEXTS,
  focused: { kind: 'chart', chart: CHART },
  chart: FACTS,
  folderLabel: 'Folder',
  searchText: 'search',
  list: { keysFilter: 'KEYS_7', sort: 'LEVEL', difficultyFilter: 'HYPER' },
  lnMode: 1,
  playerName: 'Player',
  replayAutoSave: ['always', 'always', 'always', 'always'],
  judgeTiming: 5,
  playConfig: OPTIONS,
  bga: true,
  position: { index: 1, count: 2 },
  record: RECORD,
  lastPlayed: WALL_CLOCK,
  hashes: { md5: 'aa', sha256: 'bb' },
  ranking: RANKING,
  folderLamps: { total: 100, playable: 66, lamps: LAMPS },
  folderRanks: [1, 2, 3],
  favorites: { music: true, chart: true },
  lampOp: 105,
  replaySlots: [true, true, true, true],
  selectedReplaySlot: 1,
};
const folder: LibraryEntry = { kind: 'folder', folder: { label: 'Folder', charts: [CHART] } };
const course: LibraryEntry = {
  kind: 'course',
  course: {
    id: 'c',
    definition: { name: 'Dan' },
    stages: STAGES.map((title) => ({ title, chart: CHART })),
  } as unknown as LibraryCourse,
};
const SELECTS = [
  SELECT,
  { ...SELECT, focused: folder },
  { ...SELECT, focused: course },
  { ...SELECT, ranking: { ...RANKING, state: 'waiting' as const } },
];

/** The image of a play option, which every screen shows. */
function optionImage(id: number): number | undefined {
  return resolveBeatorajaOptionIndex(id, {}) ?? resolveBeatorajaPlayOptionIndex(id, OPTIONS);
}

/** What each screen reads for an id; `undefined`, or an empty text, where it has no answer. */
const SCREENS = {
  select: {
    number: (id: number) => SELECTS.map((input) => resolveBeatorajaSelectNumber(id, input)),
    text: (id: number) => SELECTS.map((input) => resolveBeatorajaSelectText(id, input)),
    // Select answers a ref it does not know with 0, so its own choices are all past the first.
    image: (id: number) => optionImage(id) ?? (resolveBeatorajaSelectRefValue(id, SELECT) || undefined),
  },
  decide: { number: (id: number) => [resolveBeatorajaDecideNumber(id, DECIDE)], image: optionImage },
  play: {
    number: (id: number) => [resolveBeatorajaPlayNumber(id, PLAY)],
    text: (id: number) => [resolveBeatorajaPlayText(id, PLAY_TEXT)],
    image: optionImage,
  },
  result: {
    number: (id: number) => [resolveBeatorajaResultNumber(id, RESULT)],
    text: (id: number) => [resolveBeatorajaResultText(id, RESULT)],
    image: optionImage,
  },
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
  const { number, image } = SCREENS[screen];
  const listed = BEATORAJA_UNANSWERED_IDS[screen];

  it('are the numbers listed', () => {
    const answers = (id: number): boolean => number(id).some((value) => value !== undefined);
    expect(namesWithout(BEATORAJA_NUM, answers)).toEqual(namesOf(BEATORAJA_NUM, listed.numbers));
  });

  it('are the images listed', () => {
    const answers = (id: number): boolean => image(id) !== undefined;
    expect(namesWithout(BEATORAJA_BUTTON, answers)).toEqual(namesOf(BEATORAJA_BUTTON, listed.images));
  });
});

it.each(['select', 'play', 'result'] as const)('the texts %s leaves empty are the ones listed', (screen) => {
  const answers = (id: number): boolean => SCREENS[screen].text(id).some((value) => (value ?? '') !== '');
  expect(namesWithout(BEATORAJA_TEXT, answers)).toEqual(
    namesOf(BEATORAJA_TEXT, BEATORAJA_UNANSWERED_IDS[screen].texts),
  );
});
