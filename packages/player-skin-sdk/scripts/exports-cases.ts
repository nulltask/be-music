import { parseChart } from '@be-music/chart-parser';
import * as skinSdkAPI from '@be-music/player-skin-sdk';
import type { DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';

const BAR_CONTEXT = {
  fillStyle: '' as unknown,
  globalAlpha: 1,
  beginPath: () => {},
  arc: () => {},
  closePath: () => {},
  fill: () => {},
};
const MARK_CONTEXT = {
  fillStyle: '' as unknown,
  strokeStyle: '' as unknown,
  lineWidth: 1,
  lineJoin: 'miter',
  beginPath: () => {},
  moveTo: () => {},
  lineTo: () => {},
  closePath: () => {},
  stroke: () => {},
  fill: () => {},
};
const BENCH_CHART = parseChart(
  ['#BPM 150', '#WAV01 a.wav', '#00111:01010101', '#00112:00010001', '#00216:01000000', '#00311:01000000'].join('\n'),
  'bms',
);
const BENCH_SONG = {
  id: 'bench',
  sourceId: 'source',
  sourceLabel: 'Bench',
  sourceKind: 'files',
  chartPath: 'Songs/Bench/main.bms',
  directoryLabel: 'Bench',
  fileLabel: 'main.bms',
  title: 'Bench',
  artist: 'be-music',
  bpm: 150,
  totalNotes: 8,
  chart: BENCH_CHART,
} satisfies skinSdkAPI.LibraryChart;
const BENCH_STATS = skinSdkAPI.resolveChartStats(BENCH_SONG);
const BENCH_COURSE_ENTRY = {
  kind: 'course',
  course: {
    id: 'Bench#0',
    definition: {
      name: 'Bench Dan',
      kind: 'grade',
      stages: [],
      constraints: ['grade_mirror', 'gauge_lr2'],
      trophies: [],
      release: true,
      source: { format: 'beatoraja-json' },
    },
    stages: [{ title: 'Bench', chart: BENCH_SONG }, { title: 'Missing' }],
    playable: false,
  },
} satisfies skinSdkAPI.LibraryEntry;
const BENCH_FOLDER_LAMPS = {
  ...Object.fromEntries(Object.keys(skinSdkAPI.CLEAR_LAMP_LABELS).map((lamp) => [lamp, 0])),
  HARD: 9,
} as skinSdkAPI.BeMusicFolderLamps['lamps'];
const BENCH_BROWSE_ENTRIES: readonly skinSdkAPI.LibraryEntry[] = [
  { kind: 'chart', chart: BENCH_SONG },
  { kind: 'folder', folder: { label: 'Bench', charts: [BENCH_SONG] } },
  BENCH_COURSE_ENTRY,
];
const BENCH_SCORE = {
  total: 100,
  perfect: 60,
  great: 30,
  good: 5,
  bad: 3,
  poor: 2,
  emptyPoor: 0,
  exScore: 150,
  score: 75_000,
};
const BENCH_RESULT = {
  score: BENCH_SCORE,
  maxCombo: 42,
  missCount: 5,
  gauge: 82,
  finalGauge: { current: 82, max: 100, border: 80 },
  lamp: 'NORMAL',
  assisted: false,
  savesScore: true,
  battleMode: 'OFF',
  cleared: true,
  playSeconds: 95,
  chart: BENCH_SONG,
  gaugeHistory: [{ progress: 0, value: 20 }],
  scoreHistory: [{ progress: 0, exScore: 0 }],
} satisfies skinSdkAPI.BeMusicResultData;
const BENCH_COURSE_RESULT = {
  ...BENCH_RESULT,
  run: 'course',
  course: {
    kind: 'grade',
    title: 'Bench Dan',
    stages: [
      { title: 'Bench', artist: 'be-music', level: 12, difficulty: 4 },
      { title: 'Bench 2', artist: 'be-music', level: 12 },
      { title: 'Bench 3', level: 12 },
      { title: 'Bench 4', level: 12 },
    ],
  },
  courseRun: { stagesPlayed: 3 },
} satisfies skinSdkAPI.BeMusicResultData;
const BENCH_CHANNELS_7K = ['16', '11', '12', '13', '14', '15', '18', '19'];
const BENCH_SELECT_ENTRIES: readonly number[] = Array.from({ length: 40 }, (_, index) => index);
const BENCH_LAYOUT_INPUT = { laneChannels: BENCH_CHANNELS_7K, playVariant: '7' } as const;
const BENCH_LANES = skinSdkAPI.resolveGameplayLayout(BENCH_LAYOUT_INPUT, skinSdkAPI.wideStage).lanes;
const BENCH_MOMENT_INPUT = {
  nowMs: 12_000,
  combo: 120,
  gauge: 84,
  clearThreshold: 80,
  survival: false,
  totalNotes: 400,
};
const BENCH_MOMENT_KEY = {};
const BENCH_AUDIO = {
  ...skinSdkAPI.SILENT_AUDIO,
  level: 0.6,
  bass: 0.7,
  bands: Array.from({ length: skinSdkAPI.AUDIO_BAND_COUNT }, (_, index) => index / skinSdkAPI.AUDIO_BAND_COUNT),
};
const BENCH_PALETTE = [0xffffff, 0xffd84a, 0x4ad8ff];
const BENCH_SETTINGS = [
  {
    kind: 'choice',
    id: 'theme',
    label: 'Theme',
    options: [
      { value: 'neon', label: 'Neon' },
      { value: 'mono', label: 'Mono' },
    ],
    default: 'neon',
  },
  {
    kind: 'number',
    id: 'judgeOffset',
    label: 'Judgment offset',
    min: -40,
    max: 40,
    step: 2,
    default: 0,
    unit: 'px',
  },
  { kind: 'toggle', id: 'glow', label: 'Glow', default: true },
] satisfies skinSdkAPI.BeMusicSkinSetting[];
const BENCH_STORED_SETTINGS = { theme: 'mono', judgeOffset: 72, glow: 'yes', removed: 1 };
const BENCH_JUDGE_TIMINGS = Array.from({ length: 1000 }, (_, index) => ({
  atMs: index * 120,
  deltaMs: Math.round(Math.sin(index * 1.7) * 60),
  judge: 'GREAT',
})) satisfies skinSdkAPI.BeMusicJudgmentTiming[];
const BENCH_SKIN = {
  apiVersion: skinSdkAPI.BE_MUSIC_SKIN_API_VERSION,
  id: 'bench',
  label: 'Bench',
  version: '1.0.0',
  author: { name: 'be-music' },
  fontLoads: [],
  context: '2d',
  gameplay: { draw: () => {} },
  select: { layout: { listX: 0, listTop: 0, listBottomInset: 0, rowHeight: 20 }, draw: () => {} },
  result: { draw: () => {} },
} satisfies skinSdkAPI.BeMusicSkin<'2d'>;

export function registerSkinSDKExportsCases(define: DefineBenchmarkCase): void {
  define('player-skin-sdk.audioDrive', {
    run: () => {
      skinSdkAPI.audioDrive(BENCH_AUDIO, 'reduced');
    },
  });
  define('player-skin-sdk.bandAt', {
    run: () => {
      skinSdkAPI.bandAt(BENCH_AUDIO.bands, 5, 24);
    },
  });
  define('player-skin-sdk.bandLevel', {
    run: () => {
      skinSdkAPI.bandLevel(BENCH_AUDIO.bands, 5, 24);
    },
  });
  define('player-skin-sdk.binJudgmentTimings', {
    run: () => {
      skinSdkAPI.binJudgmentTimings(BENCH_JUDGE_TIMINGS, 2, 100);
    },
  });
  define('player-skin-sdk.describeCourseCard', {
    run: () => {
      skinSdkAPI.describeCourseCard(BENCH_COURSE_ENTRY.course);
    },
  });
  define('player-skin-sdk.describeDanRanks', {
    run: () => {
      skinSdkAPI.describeDanRanks([
        { keyMode: 14, rank: 'dan-1', label: '初段' },
        { keyMode: 7, rank: 'dan-7', label: '七段' },
      ]);
    },
  });
  define('player-skin-sdk.folderLampRows', {
    run: () => {
      skinSdkAPI.folderLampRows({ total: 12, playable: 9, lamps: BENCH_FOLDER_LAMPS });
    },
  });
  define('player-skin-sdk.describeBestRecord', {
    run: () => {
      skinSdkAPI.describeBestRecord({ lamp: 'HARD', exScore: 1650, maxCombo: 812, missCount: 14, playCount: 9 }, 1000);
    },
  });
  define('player-skin-sdk.resolveClearLampLight', {
    run: () => {
      skinSdkAPI.resolveClearLampLight('FULL_COMBO', 1234, 0.25);
    },
  });
  define('player-skin-sdk.comboTier', {
    run: () => {
      skinSdkAPI.comboTier(120);
    },
  });
  define('player-skin-sdk.createMomentState', {
    run: () => {
      skinSdkAPI.createMomentState();
    },
  });
  define('player-skin-sdk.defineBeMusicSkin', {
    run: () => {
      skinSdkAPI.defineBeMusicSkin(BENCH_SKIN);
    },
  });
  define('player-skin-sdk.easeOutBack', {
    run: () => {
      skinSdkAPI.easeOutBack(0.6);
    },
  });
  define('player-skin-sdk.easeOutCubic', {
    run: () => {
      skinSdkAPI.easeOutCubic(0.6);
    },
  });
  define('player-skin-sdk.effectProfile', {
    run: () => {
      skinSdkAPI.effectProfile('reduced');
    },
  });
  define('player-skin-sdk.flashingGreatColor', {
    run: () => {
      skinSdkAPI.flashingGreatColor(1234, BENCH_PALETTE);
    },
  });
  define('player-skin-sdk.formatBPMRange', {
    run: () => {
      skinSdkAPI.formatBPMRange(120, 180);
    },
  });
  define('player-skin-sdk.formatGaugeLabel', {
    run: () => {
      skinSdkAPI.formatGaugeLabel('beatoraja:EX-HARD');
    },
  });
  define('player-skin-sdk.formatPlayVariantLabel', {
    run: () => {
      skinSdkAPI.formatPlayVariantLabel(BENCH_SONG);
    },
  });
  define('player-skin-sdk.formatChartLength', {
    run: () => {
      skinSdkAPI.formatChartLength(125.4);
    },
  });
  define('player-skin-sdk.holdSparks', {
    run: () => {
      skinSdkAPI.holdSparks(5_000, 1234, 40, { maxRise: 60 });
    },
  });
  define('player-skin-sdk.clampHoldSparkX', {
    run: () => {
      skinSdkAPI.clampHoldSparkX(98, 10, 100, 40);
    },
  });
  define('player-skin-sdk.longNoteCentreLineAlpha', {
    run: () => {
      skinSdkAPI.longNoteCentreLineAlpha(150);
    },
  });
  define('player-skin-sdk.isBackSpinScratchLongNote', {
    run: () => {
      skinSdkAPI.isBackSpinScratchLongNote('scratch', 'cn');
    },
  });
  define('player-skin-sdk.resolveLongNoteMarks', {
    run: () => {
      skinSdkAPI.resolveLongNoteMarks({ mode: 'hcn', backSpinScratch: true });
    },
  });
  define('player-skin-sdk.resolveHellChargeLook', {
    run: () => {
      skinSdkAPI.resolveHellChargeLook('draining', 12_345);
    },
  });
  define('player-skin-sdk.hellChargeZigzag', {
    run: () => {
      skinSdkAPI.hellChargeZigzag(120, 40, 0, 600, { flow: 1, nowMs: 12_345 });
    },
  });
  define('player-skin-sdk.noteHeightForLane', {
    run: () => {
      skinSdkAPI.noteHeightForLane(41);
    },
  });
  define('player-skin-sdk.findWhiteLaneWidth', {
    run: () => {
      skinSdkAPI.findWhiteLaneWidth([
        { kind: 'scratch', w: 41 },
        { kind: 'white', w: 24 },
      ]);
    },
  });
  define('player-skin-sdk.resolveNoteHeight', {
    run: () => {
      skinSdkAPI.resolveNoteHeight(41, 24);
    },
  });
  define('player-skin-sdk.backSpinChevron', {
    run: () => {
      skinSdkAPI.backSpinChevron(100, 48, 200, 12);
    },
  });
  define('player-skin-sdk.releaseTriangle', {
    run: () => {
      skinSdkAPI.releaseTriangle(100, 48, 200, 12, 48);
    },
  });
  define('player-skin-sdk.fillTailMark', {
    run: () => {
      skinSdkAPI.fillTailMark(MARK_CONTEXT, [108, 180, 120, 190, 132, 180]);
    },
  });
  define('player-skin-sdk.resolveButtonColor', {
    run: () => {
      skinSdkAPI.resolveButtonColor(5, '9');
    },
  });
  define('player-skin-sdk.buttonLaneColor', {
    run: () => {
      skinSdkAPI.buttonLaneColor('red', 0x152031);
    },
  });
  define('player-skin-sdk.buttonKeyCircle', {
    run: () => {
      skinSdkAPI.buttonKeyCircle(100, 24, 200, 40);
    },
  });
  define('player-skin-sdk.resolveButtonNoteHeight', {
    run: () => {
      skinSdkAPI.resolveButtonNoteHeight(19, 24);
    },
  });
  define('player-skin-sdk.buttonNoteBars', {
    run: () => {
      skinSdkAPI.buttonNoteBars('red', 100, 24, 200, 12);
    },
  });
  define('player-skin-sdk.buttonNoteBody', {
    run: () => {
      skinSdkAPI.buttonNoteBody(100, 24, 50, 200, 12);
    },
  });
  define('player-skin-sdk.fillRoundBar', {
    run: () => {
      skinSdkAPI.fillRoundBar(BAR_CONTEXT, 100, 188, 24, 12);
    },
  });
  define('player-skin-sdk.fillButtonNote', {
    run: () => {
      skinSdkAPI.fillButtonNote(BAR_CONTEXT, 'red', 100, 24, 200, 12);
    },
  });
  define('player-skin-sdk.holdSeed', {
    run: () => {
      skinSdkAPI.holdSeed('11', 123_456);
    },
  });
  define('player-skin-sdk.hash01', {
    run: () => {
      skinSdkAPI.hash01(1234);
    },
  });
  define('player-skin-sdk.impulse', {
    run: () => {
      skinSdkAPI.impulse(1000, 1100, 300);
    },
  });
  define('player-skin-sdk.isFlashingGreat', {
    run: () => {
      skinSdkAPI.isFlashingGreat('PERFECT');
    },
  });
  define('player-skin-sdk.isScratchLaneForVariant', {
    run: () => {
      skinSdkAPI.isScratchLaneForVariant('16', '7');
    },
  });
  define('player-skin-sdk.isSupportedBeMusicSkinAPIVersion', {
    run: () => {
      skinSdkAPI.isSupportedBeMusicSkinAPIVersion(skinSdkAPI.BE_MUSIC_SKIN_API_VERSION);
    },
  });
  define('player-skin-sdk.formatJudgeDetail', {
    run: () => {
      skinSdkAPI.formatJudgeDetail('MS', 'GREAT', -12.4);
      skinSdkAPI.formatJudgeDetail('FAST_SLOW', 'GOOD', 30);
    },
  });
  define('player-skin-sdk.formatTargetDiff', {
    run: () => {
      skinSdkAPI.formatTargetDiff(12);
      skinSdkAPI.formatTargetDiff(-3);
    },
  });
  define('player-skin-sdk.resolveJudgeWordY', {
    run: () => {
      skinSdkAPI.resolveJudgeWordY(236, { top: 40, judgementY: 440, judgeOffsetY: 60 });
    },
  });
  define('player-skin-sdk.judgeDisplayWord', {
    run: () => {
      skinSdkAPI.judgeDisplayWord('PERFECT');
    },
  });
  define('player-skin-sdk.layoutTabularRun', {
    run: () => {
      skinSdkAPI.layoutTabularRun('1,234,567', (char) => (char === ',' ? 4 : 8));
    },
  });
  define('player-skin-sdk.loadingDots', {
    run: () => {
      skinSdkAPI.loadingDots(1234);
    },
  });
  define('player-skin-sdk.momentProgress', {
    run: () => {
      skinSdkAPI.momentProgress(1000, 1300, 900);
    },
  });
  define('player-skin-sdk.punchScale', {
    run: () => {
      skinSdkAPI.punchScale(1000, 1050, 180, 0.2);
    },
  });
  define('player-skin-sdk.resolveBeMusicLaneKind', {
    run: () => {
      skinSdkAPI.resolveBeMusicLaneKind('12', 2, '7');
    },
  });
  define('player-skin-sdk.resolveBeMusicSkinSettings', {
    run: () => {
      skinSdkAPI.resolveBeMusicSkinSettings({ settings: BENCH_SETTINGS }, BENCH_STORED_SETTINGS);
    },
  });
  define('player-skin-sdk.resolveFallbackLaneLayout', {
    run: () => {
      skinSdkAPI.resolveFallbackLaneLayout({
        channels: BENCH_CHANNELS_7K,
        playVariant: '7',
        x: 33,
        w: 194,
        fixedWidths: skinSdkAPI.DX_LANE_WIDTHS,
      });
    },
  });
  define('player-skin-sdk.resolveFixedLaneWidths', {
    run: () => {
      skinSdkAPI.resolveFixedLaneWidths('generic-6');
    },
  });
  define('player-skin-sdk.resolveLanePlayVariant', {
    run: () => {
      skinSdkAPI.resolveLanePlayVariant('14', '26');
    },
  });
  define('player-skin-sdk.resolveLaneSide', {
    run: () => {
      skinSdkAPI.resolveLaneSide('21', '14');
    },
  });
  define('player-skin-sdk.isCompactGenericVariant', {
    run: () => {
      skinSdkAPI.isCompactGenericVariant('generic-6');
    },
  });
  define('player-skin-sdk.resolveFallbackPlayfieldSpan', {
    run: () => {
      skinSdkAPI.resolveFallbackPlayfieldSpan('24');
    },
  });
  define('player-skin-sdk.resolveGameplayLayout', {
    run: () => {
      skinSdkAPI.resolveGameplayLayout(BENCH_LAYOUT_INPUT, skinSdkAPI.wideStage);
    },
  });
  define('player-skin-sdk.resolveLaneRuns', {
    run: () => {
      skinSdkAPI.resolveLaneRuns(BENCH_LANES);
    },
  });
  define('player-skin-sdk.resolveMilestoneArea', {
    run: () => {
      skinSdkAPI.resolveMilestoneArea(260);
    },
  });
  define('player-skin-sdk.resolveResultLamp', {
    run: () => {
      skinSdkAPI.resolveResultLamp(BENCH_RESULT);
    },
  });
  define('player-skin-sdk.resolveResultPlayTag', {
    run: () => {
      skinSdkAPI.resolveResultPlayTag({ ...BENCH_RESULT, autoPlay: true });
    },
  });
  define('player-skin-sdk.resolveResultVerdict', {
    run: () => {
      skinSdkAPI.resolveResultVerdict(BENCH_RESULT);
    },
  });
  define('player-skin-sdk.resolveResultTrackRows', {
    run: () => {
      skinSdkAPI.resolveResultTrackRows(BENCH_RESULT);
    },
  });
  define('player-skin-sdk.resolveResultCourseCard', {
    run: () => {
      skinSdkAPI.resolveResultCourseCard(BENCH_COURSE_RESULT);
    },
  });
  define('player-skin-sdk.resolveResultCourseScroll', {
    run: () => {
      skinSdkAPI.resolveResultCourseScroll(120, 4200);
    },
  });
  define('player-skin-sdk.resolveGameplayLaneGeometry', {
    run: () => {
      skinSdkAPI.resolveGameplayLaneGeometry(BENCH_CHANNELS_7K, BENCH_CHANNELS_7K.length, '7', 'touch');
    },
  });
  define('player-skin-sdk.resolveTouchLaneLayout', {
    run: () => {
      skinSdkAPI.resolveTouchLaneLayout(BENCH_CHANNELS_7K, BENCH_CHANNELS_7K.length, '7');
    },
  });
  define('player-skin-sdk.supportsPlaySide', {
    run: () => {
      skinSdkAPI.supportsPlaySide('7');
    },
  });
  define('player-skin-sdk.mirrorRect', {
    run: () => {
      skinSdkAPI.mirrorRect({ x: 16, y: 8, w: 240, h: 400 }, 854);
    },
  });
  const benchLanes1P = skinSdkAPI.resolveGameplayLaneGeometry(BENCH_CHANNELS_7K, BENCH_CHANNELS_7K.length, '7');
  define('player-skin-sdk.placeLanesOn2PSide', {
    run: () => {
      skinSdkAPI.placeLanesOn2PSide(benchLanes1P.lanes, benchLanes1P.left, benchLanes1P.right, 854);
    },
  });
  define('player-skin-sdk.resolvePlaySideBGARect', {
    run: () => {
      skinSdkAPI.resolvePlaySideBGARect(skinSdkAPI.cabinetStage, 598, 838, false, '2P');
    },
  });
  define('player-skin-sdk.supportsTouchLayout', {
    run: () => {
      skinSdkAPI.supportsTouchLayout('7');
    },
  });
  define('player-skin-sdk.resolveStageOrientation', {
    run: () => {
      skinSdkAPI.resolveStageOrientation(skinSdkAPI.tallStage);
    },
  });
  define('player-skin-sdk.supportsPortraitLayout', {
    run: () => {
      skinSdkAPI.supportsPortraitLayout(BENCH_CHANNELS_7K, '7');
    },
  });
  define('player-skin-sdk.supportsNarrowLayout', {
    run: () => {
      skinSdkAPI.supportsNarrowLayout(BENCH_CHANNELS_7K, '7');
    },
  });
  define('player-skin-sdk.resolveBeMusicStage', {
    run: () => {
      skinSdkAPI.resolveBeMusicStage(
        { stage: skinSdkAPI.wideStage, portraitStage: skinSdkAPI.tallStage },
        { width: 390, height: 844 },
        { laneChannels: BENCH_CHANNELS_7K, playVariant: '7' },
      );
    },
  });
  define('player-skin-sdk.resolveFluidStageSize', {
    run: () => {
      skinSdkAPI.resolveFluidStageSize(skinSdkAPI.wideStage, { width: 1024, height: 768 });
    },
  });
  define('player-skin-sdk.resolveFluidStage', {
    run: () => {
      skinSdkAPI.resolveFluidStage(skinSdkAPI.wideStage, { width: 1024, height: 768 });
    },
  });
  define('player-skin-sdk.canStartCourse', {
    run: () => {
      skinSdkAPI.canStartCourse(BENCH_COURSE_ENTRY.course);
    },
  });
  define('player-skin-sdk.selectListRows', {
    run: () => {
      skinSdkAPI.selectListRows(
        { entries: BENCH_SELECT_ENTRIES, firstVisibleIndex: 10, visibleRows: 14, listScroll: 9 },
        28,
      );
    },
  });
  define('player-skin-sdk.resolveBeMusicSelectLayout', {
    run: () => {
      skinSdkAPI.resolveBeMusicSelectLayout(
        { layout: { listX: 322, listTop: 56, listBottomInset: 28, rowHeight: 28 } },
        skinSdkAPI.tallStage,
      );
    },
  });
  define('player-skin-sdk.resolvePortraitLaneLayout', {
    run: () => {
      skinSdkAPI.resolvePortraitLaneLayout(
        BENCH_CHANNELS_7K,
        BENCH_CHANNELS_7K.length,
        '7',
        'touch',
        skinSdkAPI.tallStage,
      );
    },
  });
  define('player-skin-sdk.resolveSkinlessLaneLayout', {
    run: () => {
      skinSdkAPI.resolveSkinlessLaneLayout(BENCH_CHANNELS_7K, BENCH_CHANNELS_7K.length, '7');
    },
  });
  define('player-skin-sdk.resolveChartRowFacts', {
    revision: 2,
    run: (fixtures) => {
      // A new chart object each time, which no cache knows; the second call finds its facts in the cache.
      const song = { ...BENCH_SONG, chart: { ...fixtures.largeControlFlowJSON } };
      skinSdkAPI.resolveChartRowFacts(song);
      skinSdkAPI.resolveChartRowFacts(song);
    },
  });
  define('player-skin-sdk.resolveChartStats', {
    revision: 2,
    run: (fixtures) => {
      const song = { ...BENCH_SONG, chart: { ...fixtures.largeControlFlowJSON } };
      skinSdkAPI.resolveChartStats(song);
      // From the cache.
      skinSdkAPI.resolveChartStats(song);
    },
  });
  define('player-skin-sdk.describeChartAvailability', {
    run: () => {
      skinSdkAPI.describeChartAvailability({ availability: 'online' }, 'ja');
      skinSdkAPI.describeChartAvailability({ availability: 'unavailable', unavailableReason: 'taken-down' }, 'ja');
    },
  });
  define('player-skin-sdk.describeChartUnavailability', {
    run: () => {
      skinSdkAPI.describeChartUnavailability({ availability: 'unavailable', unavailableReason: 'taken-down' }, 'ja');
    },
  });
  define('player-skin-sdk.describeChartScoreboard', {
    run: () => {
      skinSdkAPI.describeChartScoreboard(
        { players: 340, clearedPlayers: 166, myRank: 12, rival: { name: 'Alice', exScore: 712, lamp: 'HARD' } },
        { exScore: 700 },
        'ja',
      );
    },
  });
  define('player-skin-sdk.resolveChartTags', {
    run: () => {
      skinSdkAPI.resolveChartTags(BENCH_STATS);
    },
  });
  define('player-skin-sdk.resolveStageBGARect', {
    run: () => {
      skinSdkAPI.resolveStageBGARect(260);
    },
  });
  const cabinetLayout = skinSdkAPI.resolveGameplayLayout(BENCH_LAYOUT_INPUT, skinSdkAPI.cabinetStage);
  define('player-skin-sdk.resolveCabinetBGARect', {
    run: () => {
      skinSdkAPI.resolveCabinetBGARect(227);
    },
  });
  define('player-skin-sdk.resolveLanePlayLabel', {
    run: () => {
      skinSdkAPI.resolveLanePlayLabel({ autoplay: true }, '1P');
    },
  });
  define('player-skin-sdk.resolveScratchAngle', {
    run: () => {
      skinSdkAPI.resolveScratchAngle(5.25);
    },
  });
  define('player-skin-sdk.resolveNarrowCabinetStage', {
    run: () => {
      skinSdkAPI.resolveNarrowCabinetStage(691);
    },
  });
  define('player-skin-sdk.isSplitPlayfield', {
    run: () => {
      skinSdkAPI.isSplitPlayfield(cabinetLayout.playfield);
    },
  });
  define('player-skin-sdk.resolveCabinetLayout', {
    run: () => {
      skinSdkAPI.resolveCabinetLayout(cabinetLayout);
    },
  });
  const cabinet = skinSdkAPI.resolveCabinetLayout(cabinetLayout);
  define('player-skin-sdk.namesPlayersOnScore', {
    run: () => {
      skinSdkAPI.namesPlayersOnScore(cabinet);
    },
  });
  define('player-skin-sdk.firstScoreCaption', {
    run: () => {
      skinSdkAPI.firstScoreCaption(cabinet, { playerName: 'Player One' });
    },
  });
  define('player-skin-sdk.secondScoreCaption', {
    run: () => {
      skinSdkAPI.secondScoreCaption(cabinet, {});
    },
  });
  define('player-skin-sdk.formatPacemakerLabel', {
    run: () => {
      skinSdkAPI.formatPacemakerLabel('SCORE RATE 90%');
    },
  });
  define('player-skin-sdk.formatRulesetLabel', {
    run: () => {
      skinSdkAPI.formatRulesetLabel('dx');
    },
  });
  define('player-skin-sdk.resolveRuntimeJudgmentTotals', {
    run: () => {
      skinSdkAPI.resolveRuntimeJudgmentTotals({ perfect: 200, great: 50, good: 10, bad: 3, poor: 2 }, 4);
    },
  });
  define('player-skin-sdk.resolveScorePace', {
    run: () => {
      skinSdkAPI.resolveScorePace({
        exScore: 400,
        exScoreMax: 1000,
        totalNotes: 500,
        perfect: 200,
        great: 50,
        bestEXScore: 760,
      });
    },
  });
  define('player-skin-sdk.formatScoreDiff', {
    run: () => {
      skinSdkAPI.formatScoreDiff(-168);
    },
  });
  define('player-skin-sdk.resolveSongInfoLayers', {
    run: () => {
      skinSdkAPI.resolveSongInfoLayers({
        chartTitle: 'Bench B',
        chartArtist: 'be-music',
        songInfoFade: { chartTitle: 'Bench A', chartArtist: 'be-music', progress: 0.5 },
      });
    },
  });
  define('player-skin-sdk.resolveStageLabel', {
    run: () => {
      skinSdkAPI.resolveStageLabel({ kind: 'grade', title: 'Bench Dan', stages: [{ title: 'a' }], stageIndex: 0 });
    },
  });
  define('player-skin-sdk.resolveDifficultyName', {
    run: () => {
      skinSdkAPI.resolveDifficultyName(BENCH_SONG);
    },
  });
  define('player-skin-sdk.resolveDifficulty', {
    run: () => {
      skinSdkAPI.resolveDifficulty(BENCH_SONG);
    },
  });
  define('player-skin-sdk.rollUpValue', {
    run: () => {
      skinSdkAPI.rollUpValue(123_456, 0.4);
    },
  });
  define('player-skin-sdk.shouldPreserveFallbackSideWidth', {
    run: () => {
      skinSdkAPI.shouldPreserveFallbackSideWidth(BENCH_CHANNELS_7K, '14');
    },
  });
  define('player-skin-sdk.stageProgress', {
    run: () => {
      skinSdkAPI.stageProgress(400, 100, 600);
    },
  });
  define('player-skin-sdk.trackMoments', {
    run: () => {
      skinSdkAPI.trackMoments(BENCH_MOMENT_KEY, BENCH_MOMENT_INPUT);
    },
  });
  define('player-skin-sdk.updateMoments', {
    run: () => {
      skinSdkAPI.updateMoments(skinSdkAPI.createMomentState(), BENCH_MOMENT_INPUT);
    },
  });
  define('player-skin-sdk.usesDXLaneWidths', {
    run: () => {
      skinSdkAPI.usesDXLaneWidths('7');
    },
  });
  define('player-skin-sdk.validateBeMusicSkin', {
    run: () => {
      skinSdkAPI.validateBeMusicSkin(BENCH_SKIN);
    },
  });
  define('player-skin-sdk.validateBeMusicSkinSettings', {
    run: () => {
      skinSdkAPI.validateBeMusicSkinSettings(BENCH_SETTINGS);
    },
  });
  define('player-skin-sdk.browseEntryTitle', {
    run: () => {
      for (const entry of BENCH_BROWSE_ENTRIES) skinSdkAPI.browseEntryTitle(entry);
    },
  });
  define('player-skin-sdk.browseEntryCount', {
    run: () => {
      for (const entry of BENCH_BROWSE_ENTRIES) skinSdkAPI.browseEntryCount(entry);
    },
  });
  define('player-skin-sdk.browseEntryBadge', {
    run: () => {
      for (const entry of BENCH_BROWSE_ENTRIES) skinSdkAPI.browseEntryBadge(entry);
    },
  });
  define('player-skin-sdk.clamp', {
    run: () => {
      skinSdkAPI.clamp(1.5, 0, 1);
    },
  });
}
