import * as sceneAPI from '@be-music/skin-beatoraja/scene';
import { BEATORAJA_NUM, BEATORAJA_TEXT, OFFSET_HIDDEN_COVER } from '@be-music/skin-beatoraja';
import type { LibraryChart, LibraryCourse, LibraryEntry, LaneCoverState } from '@be-music/player-scene-model';
import { CLEAR_LAMPS } from '@be-music/player-engine/ruleset';
import type { DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';

// The cases measure `@be-music/skin-beatoraja/scene`, the scene mapping a skin view asks every frame. The parser and
// theme loader of the package's main entry are measured in `exports-cases.ts`.

const BENCH_COVER: LaneCoverState = {
  side: '1P',
  sudden: 0.25,
  suddenOn: true,
  hidden: 0.2,
  hiddenOn: true,
  lift: 0.1,
};
const BENCH_SCORE: sceneAPI.BeatorajaScoreInput = {
  total: 1200,
  perfect: 900,
  great: 200,
  good: 50,
  bad: 20,
  poor: 30,
  exScore: 2000,
  score: 180_000,
  fast: 120,
  slow: 130,
};
const BENCH_GAUGE: sceneAPI.BeatorajaGaugeInput = {
  current: 82,
  max: 100,
  clearThreshold: 80,
  effectiveTotal: 300,
  type: 'GROOVE',
};
const BENCH_BPM_SEGMENTS: readonly sceneAPI.BeatorajaBPMSegment[] = Array.from({ length: 64 }, (_, index) => ({
  timeMs: index * 2000,
  bpm: index % 9 === 8 ? 0 : 120 + (index % 5) * 20,
}));
const BENCH_CHART_FACTS: sceneAPI.BeatorajaPlayChartFacts = {
  bpm: 150,
  mainBPM: 150,
  minBPM: 120,
  maxBPM: 200,
  bpmSegments: BENCH_BPM_SEGMENTS,
  playLevel: 12,
};
const BENCH_TIMINGS = Array.from({ length: 1200 }, (_, index) => ({
  deltaMs: ((index * 37) % 61) - 30,
  judge: index % 7 === 0 ? 'GREAT' : 'PERFECT',
}));
const BENCH_PLAY_NUMBERS: sceneAPI.BeatorajaPlayNumberInput = {
  score: BENCH_SCORE,
  gauge: BENCH_GAUGE,
  combo: 321,
  maxCombo: 654,
  earlyLate: { PERFECT: { early: 400, late: 500 }, GREAT: { early: 90, late: 110 } },
  chartTotal: 300,
  hiSpeed: 2.5,
  cover: BENCH_COVER,
  chart: BENCH_CHART_FACTS,
  clock: { currentSeconds: 64.5, totalSeconds: 128, time: { playedSeconds: 64.5, lengthSeconds: 128 } },
  plateCombos: [321, 0, 0],
  plateDeltasMs: [-7.5, 0, 0],
  wallClock: { year: 2026, month: 10, day: 16, hour: 12, minute: 34, second: 56 },
  operatingMs: 3_725_000,
  fps: 120,
};
const BENCH_BREAKDOWN: sceneAPI.BeatorajaNoteBreakdown = { normal: 900, ln: 150, scratch: 120, bss: 30 };
const BENCH_SCORE_HISTORY = Array.from({ length: 1200 }, (_, index) => ({
  progress: index / 1200,
  exScore: Math.round((index * 2000) / 1200),
}));
const BENCH_GAUGE_HISTORY = Array.from({ length: 1200 }, (_, index) => ({
  progress: index / 1200,
  value: 20 + ((index * 3) % 80),
}));
const BENCH_JUDGED_NOTES: readonly sceneAPI.BeatorajaJudgeGraphNote[] = Array.from({ length: 1024 }, (_, index) => ({
  channel: `1${1 + (index % 5)}`,
  startMs: index * 125,
  endMs: index * 125,
}));
const BENCH_PLACEMENT = sceneAPI.resolveBeatorajaLanePlacement('13', '7', 3);
const BENCH_OFFSET_INPUT: sceneAPI.BeatorajaPlayOffsetInput = {
  cover: BENCH_COVER,
  laneHeight: 580,
  plateCombos: [654, 0, 0],
  comboDigits: { 1: { width: 40, space: 0 }, 2: { width: 40, space: 0 } },
};
const BENCH_OFFSET = { x: 0, y: 0, a: 0 };
const BENCH_COURSE_VIEW = {
  kind: 'grade' as const,
  title: 'Bench Dan',
  stages: [{ title: 'One' }, { title: 'Two' }, { title: 'Three' }, { title: 'Four' }],
  stageIndex: 2,
};
const BENCH_RESULT: sceneAPI.BeatorajaResultInput = {
  result: {
    score: BENCH_SCORE,
    fast: 120,
    slow: 130,
    maxCombo: 654,
    missCount: 40,
    finalGauge: { current: BENCH_GAUGE.current, max: BENCH_GAUGE.max, border: 80, total: 300 },
    cleared: true,
    lamp: 'NORMAL',
    gaugeHistory: BENCH_GAUGE_HISTORY,
    scoreHistory: BENCH_SCORE_HISTORY,
    judgeTimings: BENCH_TIMINGS,
    course: BENCH_COURSE_VIEW,
  },
  previousBest: { lamp: 'EASY', exScore: 1200, maxCombo: 500, missCount: 40 },
  chartTotal: 300,
  breakdown: BENCH_BREAKDOWN,
  chart: { title: 'Bench', subtitle: '[ANOTHER]', artist: 'be-music', genre: 'BENCH' },
  skin: { name: 'Bench Skin', author: 'be-music' },
};
const BENCH_SONG: LibraryChart = {
  id: 'bench',
  sourceId: 'source',
  sourceLabel: 'Bench',
  sourceKind: 'directory',
  chartPath: 'Pack/bench.bms',
  directoryLabel: 'Pack',
  fileLabel: 'bench.bms',
  title: 'Bench',
  subtitle: '[ANOTHER]',
  artist: 'be-music',
  playLevel: 12,
  bpm: 150,
  totalNotes: 1200,
  chart: { metadata: { difficulty: 4 } } as unknown as LibraryChart['chart'],
};
const BENCH_DECIDE: sceneAPI.BeatorajaDecideInput = { chart: BENCH_SONG, mainBPM: 180, progress: 0.5 };
const BENCH_COURSE: LibraryCourse = {
  id: 'Dan#0',
  definition: {
    name: 'Bench Dan',
    kind: 'grade',
    stages: [],
    constraints: ['grade_mirror', 'gauge_lr2', 'no_speed'],
    trophies: [],
    release: true,
    source: { format: 'beatoraja-json' },
  },
  stages: [{ title: 'One', chart: BENCH_SONG }, { title: 'Two' }],
  playable: false,
};
const BENCH_SELECT_FACTS: sceneAPI.BeatorajaChartFacts = {
  playVariant: '7',
  traits: { longNote: true, bga: true, bpmChange: true, random: false, stop: true, stageFile: true, banner: false },
  difficulty: 4,
  judgeRank: 2,
  total: 300,
  lnMode: 2,
  subartist: 'obj: bench',
  noteBreakdown: BENCH_BREAKDOWN,
  density: { peak: { whole: 21, afterDot: 4 }, end: { whole: 9, afterDot: 0 }, average: { whole: 6, afterDot: 5 } },
  lengthSeconds: 128,
  bpmRange: { min: 120, max: 200 },
  mainBPM: 180,
};
const BENCH_SONG_BAR: LibraryEntry = { kind: 'chart', chart: BENCH_SONG };
const BENCH_SELECT: sceneAPI.BeatorajaSelectInput = {
  focused: BENCH_SONG_BAR,
  chart: BENCH_SELECT_FACTS,
  folderLabel: 'Pack',
  searchText: 'bench',
  list: { keysFilter: 'KEYS_7', sort: 'LEVEL' },
  skin: { name: 'Bench Skin', author: 'be-music' },
  judgeTiming: -10,
  position: { index: 40, count: 200 },
  record: { exScore: 2000, maxCombo: 654, missCount: 50, playCount: 12 },
  wallClock: { year: 2026, month: 10, day: 16, hour: 12, minute: 34, second: 56 },
};
const BENCH_COURSE_SELECT: sceneAPI.BeatorajaSelectInput = {
  ...BENCH_SELECT,
  focused: { kind: 'course', course: BENCH_COURSE },
};
const BENCH_RANKED_CHARTS = Array.from({ length: 500 }, (_, index) => ({ notes: 1000, exScore: index * 4 }));
const BENCH_FOLDER_SELECT: sceneAPI.BeatorajaSelectInput = {
  ...BENCH_SELECT,
  focused: { kind: 'folder', folder: { label: 'Pack', charts: [] } } as unknown as LibraryEntry,
  folderRanks: sceneAPI.countBeatorajaFolderRanks(BENCH_RANKED_CHARTS),
};
const BENCH_FOLDER_LAMPS = Object.fromEntries(CLEAR_LAMPS.map((lamp, index) => [lamp, index])) as Record<
  (typeof CLEAR_LAMPS)[number],
  number
>;
const BENCH_LANE_MOVES: readonly sceneAPI.BeatorajaLaneMove[] = [1, 2, 3, 4, 5, 6, 7].map((from) => ({
  side: 1,
  from,
  to: 8 - from,
}));
const BENCH_ASSIGNED_LANES: sceneAPI.BeatorajaAssignedLaneInput = {
  playVariant: '7',
  playOptions: { random1P: 'RANDOM' },
  moves: () => BENCH_LANE_MOVES,
};
const BENCH_FILES = new Map<string, Uint8Array>(
  [
    'Theme/sound/Cursor.wav',
    'sound/decide.ogg',
    'sound/back.wav',
    'sound/f-open.wav',
    'BGM/select.ogg',
    'Theme/Sound/clear.wav',
    'Theme/Sound/fail.wav',
    'Theme/Sound/course_clear.wav',
    ...Array.from({ length: 200 }, (_, index) => `Theme/parts/image${index}.png`),
  ].map((path) => [path, new Uint8Array(0)]),
);
const BENCH_DATE = new Date(2026, 9, 16, 12, 34, 56);

const BMZ_FACTS: sceneAPI.BMZFacts = {
  keyMode: 14,
  sourceKeyMode: 7,
  longNoteProfile: 5,
  judgeRuleset: 'lr2',
  longNotes: { longNoteMode: 'CN', longNoteOverride: 'AUTO' },
  hiSpeed: { floating: true, normal: false, greenNumber: 300 },
  score: { exScore: 1550, total: 1000 },
  firstPlay: true,
};
const BMZ_BPM_SEGMENTS = Array.from({ length: 200 }, (_, index) => ({ seconds: index, bpm: 120 + (index % 7) * 20 }));

export function registerBeatorajaSkinSceneExportsCases(define: DefineBenchmarkCase): void {
  // Inputs and the score numbers
  define('skin-beatoraja.scene.beatorajaWallClockOf', {
    run: () => {
      sceneAPI.beatorajaWallClockOf(BENCH_DATE);
    },
  });
  define('skin-beatoraja.scene.beatorajaScoreRate', {
    run: () => {
      sceneAPI.beatorajaScoreRate(BENCH_SCORE.exScore, 1200);
    },
  });
  define('skin-beatoraja.scene.beatorajaNextRankDistance', {
    run: () => {
      sceneAPI.beatorajaNextRankDistance(BENCH_SCORE.exScore, 1200);
    },
  });
  define('skin-beatoraja.scene.beatorajaNotesJudged', {
    run: () => {
      sceneAPI.beatorajaNotesJudged(BENCH_SCORE);
    },
  });
  define('skin-beatoraja.scene.beatorajaChartTotalReadout', {
    run: () => {
      sceneAPI.beatorajaChartTotalReadout(BENCH_GAUGE, 300);
    },
  });
  define('skin-beatoraja.scene.beatorajaUnplayedNumber', {
    run: () => {
      sceneAPI.beatorajaUnplayedNumber(BEATORAJA_NUM.EARLY_GREAT);
    },
  });
  define('skin-beatoraja.scene.beatorajaRankOps', {
    run: () => {
      sceneAPI.beatorajaRankOps(BENCH_SCORE, 1200);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaScoreNumber', {
    run: () => {
      sceneAPI.resolveBeatorajaScoreNumber(BEATORAJA_NUM.EARLY_GREAT, BENCH_PLAY_NUMBERS);
    },
  });
  define('skin-beatoraja.scene.beatorajaGenericRankOps', {
    run: () => {
      sceneAPI.beatorajaGenericRankOps(BENCH_SCORE);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPlayScoreOps', {
    run: () => {
      sceneAPI.resolveBeatorajaPlayScoreOps(BENCH_SCORE, BENCH_GAUGE);
    },
  });

  // Texts
  define('skin-beatoraja.scene.joinBeatorajaText', {
    run: () => {
      sceneAPI.joinBeatorajaText('Bench', '[ANOTHER]');
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaChartText', {
    run: () => {
      sceneAPI.resolveBeatorajaChartText(BEATORAJA_TEXT.FULLTITLE, BENCH_RESULT.chart);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPlayerText', {
    run: () => {
      sceneAPI.resolveBeatorajaPlayerText(BEATORAJA_TEXT.TARGET, { playerName: 'Bench', targetName: 'RANK AAA' });
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaHostText', {
    run: () => {
      sceneAPI.resolveBeatorajaHostText(BEATORAJA_TEXT.VERSION, { version: 'Bench 1.0.0' });
    },
  });
  define('skin-beatoraja.scene.beatorajaRankingTimerStart', {
    run: () => {
      sceneAPI.beatorajaRankingTimerStart(173, { state: 'loaded', sinceMs: 100 }, 'select');
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSkinText', {
    run: () => {
      sceneAPI.resolveBeatorajaSkinText(BEATORAJA_TEXT.SKIN_NAME, BENCH_RESULT.skin);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPlayText', {
    run: () => {
      sceneAPI.resolveBeatorajaPlayText(BEATORAJA_TEXT.TITLE, { chart: BENCH_RESULT.chart, course: BENCH_COURSE_VIEW });
    },
  });

  // Play numbers and ops
  define('skin-beatoraja.scene.beatorajaBPMAt', {
    run: () => {
      sceneAPI.beatorajaBPMAt(BENCH_BPM_SEGMENTS, 77_000, 150);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPlayNumber', {
    run: () => {
      sceneAPI.resolveBeatorajaPlayNumber(BEATORAJA_NUM.NOWBPM, BENCH_PLAY_NUMBERS);
      sceneAPI.resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION_GREEN, BENCH_PLAY_NUMBERS);
      sceneAPI.resolveBeatorajaPlayNumber(BEATORAJA_NUM.PERFECT, BENCH_PLAY_NUMBERS);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaChartTraitOps', {
    run: () => {
      sceneAPI.resolveBeatorajaChartTraitOps(BENCH_SELECT_FACTS.traits);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaChartOps', {
    run: () => {
      sceneAPI.resolveBeatorajaChartOps(BENCH_SELECT_FACTS);
    },
  });
  define('skin-beatoraja.scene.beatorajaKeysongOp', {
    run: () => {
      sceneAPI.beatorajaKeysongOp('14');
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaGaugeTypeOps', {
    run: () => {
      sceneAPI.resolveBeatorajaGaugeTypeOps('EX-HARD');
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPlayStartOps', {
    run: () => {
      sceneAPI.resolveBeatorajaPlayStartOps({ playVariant: '7', autoPlay: false, traits: BENCH_SELECT_FACTS.traits });
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaConstantOps', {
    run: () => {
      sceneAPI.resolveBeatorajaConstantOps(true);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaJudgeDisplayOps', {
    run: () => {
      sceneAPI.resolveBeatorajaJudgeDisplayOps('LR2-SILENT');
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaCoverOps', {
    run: () => {
      sceneAPI.resolveBeatorajaCoverOps(BENCH_COVER, true);
    },
  });
  define('skin-beatoraja.scene.beatorajaFastSlowOp', {
    run: () => {
      sceneAPI.beatorajaFastSlowOp(2, -4);
    },
  });

  // Play timers
  define('skin-beatoraja.scene.resolveBeatorajaLanePlacement', {
    run: () => {
      sceneAPI.resolveBeatorajaLanePlacement('24', '9', 8);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaLaneTimers', {
    run: () => {
      sceneAPI.resolveBeatorajaLaneTimers('release', BENCH_PLACEMENT);
    },
  });
  define('skin-beatoraja.scene.isBeatorajaCleanHit', {
    run: () => {
      sceneAPI.isBeatorajaCleanHit('GREAT');
    },
  });
  define('skin-beatoraja.scene.beatorajaJudgeIndex', {
    run: () => {
      sceneAPI.beatorajaJudgeIndex('POOR');
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaJudgeEffect', {
    run: () => {
      sceneAPI.resolveBeatorajaJudgeEffect({ judge: 'PERFECT', combo: 321, deltaMs: -3 }, BENCH_PLACEMENT, 1200);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSeekTimers', {
    run: () => {
      sceneAPI.resolveBeatorajaSeekTimers({
        started: [0, 41, 46, 446, 51, 101, 140],
        beat: 128.2,
        gauge: BENCH_GAUGE,
        lastNoteBeats: { 1: 300 },
      });
    },
  });
  define('skin-beatoraja.scene.advanceBeatorajaRhythm', {
    run: () => {
      sceneAPI.advanceBeatorajaRhythm(
        { elapsedMs: 1200, bars: 2, seconds: 3 },
        { seconds: 3.016, beat: 6.03, bpm: 120, barBeats: [0, 4, 8] },
      );
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaFrameTimers', {
    run: () => {
      sceneAPI.resolveBeatorajaFrameTimers({
        beat: 128.2,
        gauge: BENCH_GAUGE,
        previousGauge: 81,
        lastNoteBeats: { 1: 300 },
      });
    },
  });

  // Play gauge, graphs and offsets
  define('skin-beatoraja.scene.resolveBeatorajaGaugeState', {
    run: () => {
      sceneAPI.resolveBeatorajaGaugeState(BENCH_GAUGE);
    },
  });
  define('skin-beatoraja.scene.beatorajaGaugePercent', {
    run: () => {
      sceneAPI.beatorajaGaugePercent(BENCH_GAUGE);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPlayGraphValue', {
    run: () => {
      sceneAPI.resolveBeatorajaPlayGraphValue(2, BENCH_PLAY_NUMBERS);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPlaySliderValue', {
    run: () => {
      sceneAPI.resolveBeatorajaPlaySliderValue(6, BENCH_PLAY_NUMBERS);
    },
  });
  define('skin-beatoraja.scene.beatorajaNoteGraphHeight', {
    run: () => {
      sceneAPI.beatorajaNoteGraphHeight([12, 24, 31, 9]);
    },
  });
  define('skin-beatoraja.scene.beatorajaJudgeStateSlot', {
    run: () => {
      sceneAPI.beatorajaJudgeStateSlot('BAD');
    },
  });
  define('skin-beatoraja.scene.BeatorajaJudgeStateTracker', {
    run: () => {
      const tracker = new sceneAPI.BeatorajaJudgeStateTracker(BENCH_JUDGED_NOTES, 128, 128_000);
      tracker.follow([{ judge: 'GREAT', seconds: 64.25, deltaMs: 12, channel: '13' }]);
      tracker.graph(2);
    },
  });
  define('skin-beatoraja.scene.beatorajaLaneJudgeRef', {
    run: () => {
      sceneAPI.beatorajaLaneJudgeRef(513);
    },
  });
  define('skin-beatoraja.scene.initialBeatorajaLaneJudgeValues', {
    run: () => {
      sceneAPI.initialBeatorajaLaneJudgeValues('14', 2);
    },
  });
  define('skin-beatoraja.scene.beatorajaLaneJudgeValue', {
    run: () => {
      sceneAPI.beatorajaLaneJudgeValue({ judge: 'GREAT', deltaMs: -12 });
    },
  });
  define('skin-beatoraja.scene.writeBeatorajaPlayOffset', {
    run: () => {
      sceneAPI.writeBeatorajaPlayOffset(OFFSET_HIDDEN_COVER, BENCH_OFFSET_INPUT, BENCH_OFFSET);
    },
  });

  // Decide
  define('skin-beatoraja.scene.resolveBeatorajaDecideNumber', {
    run: () => {
      sceneAPI.resolveBeatorajaDecideNumber(BEATORAJA_NUM.PLAYLEVEL, BENCH_DECIDE);
      sceneAPI.resolveBeatorajaDecideNumber(BEATORAJA_NUM.MAINBPM, BENCH_DECIDE);
      sceneAPI.resolveBeatorajaDecideNumber(BEATORAJA_NUM.LOADING_PROGRESS, BENCH_DECIDE);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaDecideOps', {
    run: () => {
      sceneAPI.resolveBeatorajaDecideOps(BENCH_DECIDE);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaDecideGraphValue', {
    run: () => {
      sceneAPI.resolveBeatorajaDecideGraphValue(102, BENCH_DECIDE);
    },
  });

  // Result
  define('skin-beatoraja.scene.beatorajaEarlyLateFromTimings', {
    run: () => {
      sceneAPI.beatorajaEarlyLateFromTimings(BENCH_TIMINGS.slice(0, 200));
    },
  });
  define('skin-beatoraja.scene.beatorajaTimingStats', {
    run: () => {
      sceneAPI.beatorajaTimingStats(BENCH_TIMINGS.slice(0, 200));
    },
  });
  define('skin-beatoraja.scene.beatorajaAverageDurationMs', {
    run: () => {
      sceneAPI.beatorajaAverageDurationMs(BENCH_TIMINGS, 1200);
    },
  });
  define('skin-beatoraja.scene.beatorajaResultDurationMs', {
    run: () => {
      sceneAPI.beatorajaResultDurationMs(BENCH_RESULT.result);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaResultNumber', {
    run: () => {
      sceneAPI.resolveBeatorajaResultNumber(BEATORAJA_NUM.STDDEV_TIMING, BENCH_RESULT);
      sceneAPI.resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_GREAT, BENCH_RESULT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaResultOps', {
    run: () => {
      sceneAPI.resolveBeatorajaResultOps(BENCH_RESULT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaResultText', {
    run: () => {
      sceneAPI.resolveBeatorajaResultText(BEATORAJA_TEXT.FULLTITLE, BENCH_RESULT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaResultGaugeState', {
    run: () => {
      sceneAPI.resolveBeatorajaResultGaugeState(BENCH_RESULT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaResultGaugePercent', {
    run: () => {
      sceneAPI.resolveBeatorajaResultGaugePercent(BENCH_RESULT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaResultGraphValue', {
    run: () => {
      sceneAPI.resolveBeatorajaResultGraphValue(7, BENCH_RESULT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPlayFloat', {
    run: () => {
      sceneAPI.resolveBeatorajaPlayFloat(1102, BENCH_PLAY_NUMBERS);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaDecideFloat', {
    run: () => {
      sceneAPI.resolveBeatorajaDecideFloat(BEATORAJA_NUM.LOADING_PROGRESS, BENCH_DECIDE);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSelectFloat', {
    run: () => {
      sceneAPI.resolveBeatorajaSelectFloat(BEATORAJA_NUM.DENSITY_PEAK, BENCH_SELECT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaResultFloat', {
    run: () => {
      sceneAPI.resolveBeatorajaResultFloat(1102, BENCH_RESULT);
    },
  });
  define('skin-beatoraja.scene.countBeatorajaFolderRanks', {
    run: () => {
      sceneAPI.countBeatorajaFolderRanks(BENCH_RANKED_CHARTS);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaFolderDistribution', {
    run: () => {
      sceneAPI.resolveBeatorajaFolderDistribution('rank', BENCH_FOLDER_SELECT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaAssignedLane', {
    run: () => {
      sceneAPI.resolveBeatorajaAssignedLane(450, BENCH_ASSIGNED_LANES);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaComparisonOps', {
    run: () => {
      sceneAPI.resolveBeatorajaComparisonOps(BENCH_SCORE, 1200, { bestEXScore: 1800, targetEXScore: 2000 });
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaResultGaugeGraph', {
    run: () => {
      sceneAPI.resolveBeatorajaResultGaugeGraph(BENCH_RESULT);
    },
  });

  // Select
  define('skin-beatoraja.scene.beatorajaKeysFilterIndex', {
    run: () => {
      sceneAPI.beatorajaKeysFilterIndex('KEYS_48');
    },
  });
  define('skin-beatoraja.scene.beatorajaSortIndex', {
    run: () => {
      sceneAPI.beatorajaSortIndex('NOTES');
    },
  });
  define('skin-beatoraja.scene.beatorajaKeyModeIndex', {
    run: () => {
      sceneAPI.beatorajaKeyModeIndex('9');
    },
  });
  define('skin-beatoraja.scene.beatorajaLNModeIndex', {
    run: () => {
      sceneAPI.beatorajaLNModeIndex(3);
    },
  });
  define('skin-beatoraja.scene.beatorajaDifficultyOps', {
    run: () => {
      sceneAPI.beatorajaDifficultyOps(4);
    },
  });
  define('skin-beatoraja.scene.beatorajaJudgeRankOp', {
    run: () => {
      sceneAPI.beatorajaJudgeRankOp(1);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSelectBarOps', {
    run: () => {
      sceneAPI.resolveBeatorajaSelectBarOps(BENCH_SELECT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSelectText', {
    run: () => {
      sceneAPI.resolveBeatorajaSelectText(BEATORAJA_TEXT.FULLARTIST, BENCH_SELECT);
      sceneAPI.resolveBeatorajaSelectText(BEATORAJA_TEXT.COURSE1_TITLE + 1, BENCH_COURSE_SELECT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSelectNumber', {
    run: () => {
      sceneAPI.resolveBeatorajaSelectNumber(BEATORAJA_NUM.DENSITY_PEAK, BENCH_SELECT);
      sceneAPI.resolveBeatorajaSelectNumber(BEATORAJA_NUM.MAINBPM, BENCH_SELECT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSelectRefValue', {
    run: () => {
      sceneAPI.resolveBeatorajaSelectRefValue(308, BENCH_SELECT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSelectGraphValue', {
    run: () => {
      sceneAPI.resolveBeatorajaSelectGraphValue(110, BENCH_SELECT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaBarValue', {
    run: () => {
      sceneAPI.resolveBeatorajaBarValue(BENCH_SONG_BAR);
    },
  });
  define('skin-beatoraja.scene.isBeatorajaBarNew', {
    run: () => {
      sceneAPI.isBeatorajaBarNew(1_000, 60_000);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaBarTextIndex', {
    run: () => {
      sceneAPI.resolveBeatorajaBarTextIndex(3, []);
    },
  });
  define('skin-beatoraja.scene.beatorajaBarLevel', {
    run: () => {
      sceneAPI.beatorajaBarLevel('12');
    },
  });
  define('skin-beatoraja.scene.beatorajaBarLevelIndex', {
    run: () => {
      sceneAPI.beatorajaBarLevelIndex(4);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaBarLabels', {
    run: () => {
      sceneAPI.resolveBeatorajaBarLabels({ longNote: 2, mine: true, random: true }, []);
    },
  });
  define('skin-beatoraja.scene.beatorajaFolderLampIndex', {
    run: () => {
      sceneAPI.beatorajaFolderLampIndex(BENCH_FOLDER_LAMPS);
    },
  });
  define('skin-beatoraja.scene.beatorajaBarTrophyIndex', {
    run: () => {
      sceneAPI.beatorajaBarTrophyIndex('goldmedal');
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSelectSliderValue', {
    revision: 2,
    run: () => {
      sceneAPI.resolveBeatorajaSelectSliderValue(1, BENCH_SELECT);
    },
  });

  // Course and clear lamp
  define('skin-beatoraja.scene.resolveBeatorajaCourseConstraintOps', {
    run: () => {
      sceneAPI.resolveBeatorajaCourseConstraintOps(BENCH_COURSE.definition.constraints);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaCourseBarOps', {
    run: () => {
      sceneAPI.resolveBeatorajaCourseBarOps(BENCH_COURSE, 106);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaCourseStageOps', {
    run: () => {
      sceneAPI.resolveBeatorajaCourseStageOps(BENCH_COURSE_VIEW);
    },
  });
  define('skin-beatoraja.scene.withBeatorajaCourseStageOps', {
    run: () => {
      sceneAPI.withBeatorajaCourseStageOps(new Set([900, 901]), BENCH_COURSE_VIEW);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaCourseText', {
    run: () => {
      sceneAPI.resolveBeatorajaCourseText(152, BENCH_COURSE_VIEW);
    },
  });
  define('skin-beatoraja.scene.beatorajaMissingCourseStages', {
    run: () => {
      sceneAPI.beatorajaMissingCourseStages(BENCH_COURSE);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaScoreTimers', {
    run: () => {
      sceneAPI.resolveBeatorajaScoreTimers({ exScore: 180, totalNotes: 100, hasJudgment: true, started: new Set() });
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaHCNTimers', {
    run: () => {
      sceneAPI.resolveBeatorajaHCNTimers({ lanes: [{ side: 2, plate: 2, lane: 26, gaining: true }], started: [] });
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaCharacterTimers', {
    run: () => {
      sceneAPI.resolveBeatorajaCharacterTimers({
        nowMs: 100,
        timers: new Map([
          [900, 0],
          [905, 0],
        ]),
        state: { lastNotes: [0, 0] },
        stage: 'playing',
        pastNotes: 1,
        latestJudge: 'GREAT',
        gaugeMax: false,
      });
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaOptionButton', {
    run: () => {
      sceneAPI.resolveBeatorajaOptionButton(54, { battleMode: 'OFF', dpFlip: true }, false);
      sceneAPI.resolveBeatorajaOptionButton(308, { longNoteMode: 'HCN' }, false);
      sceneAPI.resolveBeatorajaOptionButton(42, { random1P: 'H-RANDOM' }, false, { pms: true });
    },
  });
  define('skin-beatoraja.scene.beatorajaNoteVisibilityLabel', {
    run: () => {
      sceneAPI.beatorajaNoteVisibilityLabel({ hiddenSudden1P: 'HID+SUD' }, '1P');
    },
  });
  define('skin-beatoraja.scene.beatorajaPlayStyle', {
    run: () => {
      sceneAPI.beatorajaPlayStyle('14', false);
    },
  });
  define('skin-beatoraja.scene.beatorajaPlannedPlayStyle', {
    run: () => {
      sceneAPI.beatorajaPlannedPlayStyle('7', 'BATTLE-AS');
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPlayStyleOps', {
    run: () => {
      sceneAPI.resolveBeatorajaPlayStyleOps('BATTLE');
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaScreenOps', {
    run: () => {
      sceneAPI.resolveBeatorajaScreenOps({ savesScore: false, playStyle: 'DOUBLE' });
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSelectScreenOps', {
    run: () => {
      sceneAPI.resolveBeatorajaSelectScreenOps(BENCH_SELECT);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPoorBGAOps', {
    run: () => {
      sceneAPI.resolveBeatorajaPoorBGAOps({ p1: true, p2: false });
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaScreenText', {
    run: () => {
      sceneAPI.resolveBeatorajaScreenText(205, { options: { scoreTarget: 'RATE_AAA' } });
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSplitJudge', {
    run: () => {
      sceneAPI.resolveBeatorajaSplitJudge({ judge: 'GREAT', combo: 3, deltaMs: -7 }, { side: 1, plate: 1, lane: 3 });
    },
  });
  define('skin-beatoraja.scene.beatorajaReplayAutoSaveSlot', {
    run: () => {
      sceneAPI.beatorajaReplayAutoSaveSlot(322);
    },
  });
  define('skin-beatoraja.scene.stepBeatorajaReplayAutoSave', {
    run: () => {
      sceneAPI.stepBeatorajaReplayAutoSave('always', 1);
    },
  });
  define('skin-beatoraja.scene.beatorajaReplayAutoSaveIndex', {
    run: () => {
      sceneAPI.beatorajaReplayAutoSaveIndex(322, ['never', 'score-update']);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaPlayOptionIndex', {
    run: () => {
      sceneAPI.resolveBeatorajaPlayOptionIndex(54, { battleMode: 'BATTLE-AS' });
      sceneAPI.resolveBeatorajaPlayOptionIndex(78, { gaugeAutoShift: 'BEST_CLEAR' });
      sceneAPI.resolveBeatorajaPlayOptionIndex(43, { random2P: 'S_RANDOM_PLAYABLE' });
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaOptionIndex', {
    run: () => {
      sceneAPI.resolveBeatorajaOptionIndex(370, { lamp: 'EX_HARD' });
    },
  });
  define('skin-beatoraja.scene.beatorajaClearLampOp', {
    run: () => {
      sceneAPI.beatorajaClearLampOp('EX_HARD');
    },
  });

  // Replay slots
  define('skin-beatoraja.scene.beatorajaReplayButtonSlot', {
    run: () => {
      sceneAPI.beatorajaReplayButtonSlot(316);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaResultReplayOps', {
    run: () => {
      sceneAPI.resolveBeatorajaResultReplayOps(['exists', 'saved', 'none', 'exists']);
    },
  });
  define('skin-beatoraja.scene.resolveBeatorajaSelectReplayOps', {
    run: () => {
      sceneAPI.resolveBeatorajaSelectReplayOps([true, false, true, false], 2);
    },
  });

  // System sounds
  define('skin-beatoraja.scene.discoverBeatorajaSystemSoundPaths', {
    run: () => {
      sceneAPI.discoverBeatorajaSystemSoundPaths(BENCH_FILES);
    },
  });
  define('skin-beatoraja.scene.discoverBeatorajaSelectBGMPath', {
    run: () => {
      sceneAPI.discoverBeatorajaSelectBGMPath(BENCH_FILES);
    },
  });
  define('skin-beatoraja.scene.pickBeatorajaThemeBGMPaths', {
    run: () => {
      sceneAPI.pickBeatorajaThemeBGMPaths(BENCH_FILES.keys());
    },
  });

  // bmz-player's ids
  const bmzBPMChanges = sceneAPI.planBMZBPMChanges(BMZ_BPM_SEGMENTS);
  define('skin-beatoraja.scene.bmzKeyMode', {
    run: () => {
      sceneAPI.bmzKeyMode('generic-6');
    },
  });
  define('skin-beatoraja.scene.planBMZKeyMode', {
    run: () => {
      sceneAPI.planBMZKeyMode('7', 'BATTLE', 0);
    },
  });
  define('skin-beatoraja.scene.planBMZSessionMode', {
    run: () => {
      sceneAPI.planBMZSessionMode({ autoPlay: true, battle: true });
    },
  });
  define('skin-beatoraja.scene.bmzHiSpeedOfOptions', {
    run: () => {
      sceneAPI.bmzHiSpeedOfOptions({ classicHiSpeed: false, floatingHiSpeed: true, normalHiSpeedLevel: 7 });
    },
  });
  define('skin-beatoraja.scene.bmzHiSpeedOfPlay', {
    run: () => {
      sceneAPI.bmzHiSpeedOfPlay({ multiplier: 1, normalLevel: 7 }, 300);
    },
  });
  define('skin-beatoraja.scene.resolveBMZNumber', {
    run: () => {
      sceneAPI.resolveBMZNumber(1980, BMZ_FACTS);
    },
  });
  define('skin-beatoraja.scene.resolveBMZIndex', {
    run: () => {
      sceneAPI.resolveBMZIndex(19_150, BMZ_FACTS);
    },
  });
  define('skin-beatoraja.scene.resolveBMZText', {
    run: () => {
      sceneAPI.resolveBMZText(1976, BMZ_FACTS);
    },
  });
  define('skin-beatoraja.scene.resolveBMZOps', {
    run: () => {
      sceneAPI.resolveBMZOps(BMZ_FACTS);
    },
  });
  define('skin-beatoraja.scene.resolveBMZBPMLeadMs', {
    run: () => {
      sceneAPI.resolveBMZBPMLeadMs({ leadMs: 1500 });
    },
  });
  define('skin-beatoraja.scene.planBMZBPMChanges', {
    run: () => {
      sceneAPI.planBMZBPMChanges(BMZ_BPM_SEGMENTS);
    },
  });
  define('skin-beatoraja.scene.findBMZBPMChanges', {
    run: () => {
      sceneAPI.findBMZBPMChanges(bmzBPMChanges, 100, 1);
    },
  });
  define('skin-beatoraja.scene.resolveBMZSplitJudge', {
    run: () => {
      sceneAPI.resolveBMZSplitJudge({ judge: 'GREAT', combo: 12, deltaMs: -8.4 }, { side: 1, plate: 1, lane: 3 });
    },
  });
}
