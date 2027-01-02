import { parseChart } from '@be-music/chart-parser';
import { createReplayRules, type ReplayPlay } from '@be-music/player-engine/replay';
import * as sceneModelAPI from '@be-music/player-scene-model';
import type { DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';

const BENCH_CHART = parseChart(
  ['#BPM 150', '#DIFFICULTY 3', '#WAV01 a.wav', '#00111:01010101', '#00118:00010001', '#00216:01000000'].join('\n'),
  'bms',
);

function benchChart(id: string, directory: string, title: string, playLevel: number): sceneModelAPI.LibraryChart {
  return {
    id,
    sourceId: 'source',
    sourceLabel: 'Bench',
    sourceKind: 'directory',
    chartPath: `${directory}/${id}.bms`,
    directoryLabel: directory,
    fileLabel: `${id}.bms`,
    title,
    artist: 'be-music',
    playLevel,
    bpm: 150,
    totalNotes: 6,
    chart: BENCH_CHART,
  };
}

const BENCH_CHARTS: readonly sceneModelAPI.LibraryChart[] = Array.from({ length: 64 }, (_, index) =>
  benchChart(`chart-${index}`, `Pack${index % 8}/song${index}`, `Title ${(index * 37) % 64}`, (index * 7) % 13),
);
const BENCH_COURSE: sceneModelAPI.LibraryCourse = {
  id: 'Dan#0',
  definition: {
    name: 'Bench Dan',
    kind: 'grade',
    stages: [],
    constraints: [],
    trophies: [],
    release: true,
    keyMode: 7,
    source: { format: 'beatoraja-json' },
  },
  stages: [{ title: 'Title 1', chart: BENCH_CHARTS[1] }],
  playable: true,
};
const BENCH_LIBRARY: sceneModelAPI.Library = {
  charts: BENCH_CHARTS,
  courseFolders: [{ label: 'Dan', charts: [], courses: [BENCH_COURSE] }],
};
const BENCH_CHART_ENTRY: sceneModelAPI.LibraryEntry = { kind: 'chart', chart: BENCH_CHARTS[3]! };
const BENCH_ENTRIES: readonly sceneModelAPI.LibraryEntry[] = BENCH_CHARTS.map((chart) => ({ kind: 'chart', chart }));
const BENCH_CHART_QUERY = sceneModelAPI.parseBrowseSearch("?level >= 3 AND title LIKE '%a%' ORDER BY level DESC");
/** Varies the searched text, so `parseBrowseSearch` parses on every run instead of answering from its last text. */
let benchSearchIndex = 0;
const BENCH_ROOT = sceneModelAPI.createBrowseState();
const BENCH_IN_FOLDER = sceneModelAPI.reduceBrowse(BENCH_LIBRARY, BENCH_ROOT, { type: 'open' }).state;
const BENCH_SNAPSHOT = sceneModelAPI.captureBrowse(BENCH_LIBRARY, BENCH_IN_FOLDER);
const BENCH_LIST = { sort: 'LEVEL', keysFilter: 'KEYS_7', difficultyFilter: 'HYPER' } as const;

export function registerSceneModelExportsCases(define: DefineBenchmarkCase): void {
  // Library
  define('player-scene-model.libraryEntryKey', {
    run: () => {
      sceneModelAPI.libraryEntryKey(BENCH_CHART_ENTRY);
    },
  });
  define('player-scene-model.canStartChart', {
    run: () => {
      sceneModelAPI.canStartChart(BENCH_CHARTS[3]!);
    },
  });
  define('player-scene-model.isPlayableListing', {
    run: () => {
      sceneModelAPI.isPlayableListing(BENCH_CHARTS[3]!);
    },
  });
  define('player-scene-model.countFolderLamps', {
    run: () => {
      sceneModelAPI.countFolderLamps({ charts: BENCH_CHARTS }, () => 'HARD');
    },
  });
  define('player-scene-model.canStartCourse', {
    run: () => {
      sceneModelAPI.canStartCourse(BENCH_COURSE);
    },
  });
  define('player-scene-model.groupChartsByFolder', {
    run: () => {
      sceneModelAPI.groupChartsByFolder(BENCH_CHARTS);
    },
  });
  define('player-scene-model.chartFolderLabel', {
    run: () => {
      sceneModelAPI.chartFolderLabel(BENCH_CHARTS[5]!);
    },
  });
  define('player-scene-model.libraryRootFolders', {
    run: () => {
      sceneModelAPI.libraryRootFolders(BENCH_LIBRARY);
    },
  });
  define('player-scene-model.buildLibraryCategories', {
    revision: 2,
    run: () => {
      sceneModelAPI.buildLibraryCategories({
        charts: BENCH_CHARTS,
        favorites: { music: [BENCH_CHARTS[0]!.id], charts: [BENCH_CHARTS[1]!.id] },
        recentChartIds: [BENCH_CHARTS[2]!.id],
        recordOf: () => ({ lamp: 'HARD' }),
      });
    },
  });
  define('player-scene-model.nearGoalFolder', {
    run: () => {
      sceneModelAPI.nearGoalFolder(BENCH_CHARTS, () => ({ lamp: 'HARD', exScore: 100, missCount: 2 }), {
        almostThere: 'Almost there',
        nearRank: (rank, points) => `${points} to ${rank}`,
        nearFullCombo: (bp) => `${bp} BP`,
        nothingListed: 'Nothing',
      });
    },
  });
  define('player-scene-model.nearGoalOf', {
    run: () => {
      sceneModelAPI.nearGoalOf({ lamp: 'HARD', exScore: 1770, missCount: 2 }, 1000);
    },
  });
  define('player-scene-model.buildLibrarySearchSections', {
    run: () => {
      sceneModelAPI.buildLibrarySearchSections({
        charts: BENCH_CHARTS,
        trialChartIds: new Set([BENCH_CHARTS[0]!.id]),
        recentChartIds: [BENCH_CHARTS[0]!.id, BENCH_CHARTS[2]!.id],
        registrySearch: { query: 'bench', state: 'done', charts: [BENCH_CHARTS[1]!] },
      });
    },
  });
  define('player-scene-model.chartGroupFolders', {
    run: () => {
      sceneModelAPI.chartGroupFolders(BENCH_CHARTS);
    },
  });
  define('player-scene-model.levelFolders', {
    run: () => {
      sceneModelAPI.levelFolders(BENCH_CHARTS);
    },
  });
  define('player-scene-model.recordFolders', {
    run: () => {
      sceneModelAPI.recordFolders(BENCH_CHARTS, () => 'EASY');
    },
  });
  define('player-scene-model.chartMusicKey', {
    run: () => {
      sceneModelAPI.chartMusicKey(BENCH_CHARTS[0]!);
    },
  });
  define('player-scene-model.locateLibraryFolder', {
    run: () => {
      sceneModelAPI.locateLibraryFolder(BENCH_LIBRARY, [sceneModelAPI.chartFolderLabel(BENCH_CHARTS.at(-1)!)]);
    },
  });
  define('player-scene-model.locateLibraryEntry', {
    run: () => {
      sceneModelAPI.locateLibraryEntry(BENCH_LIBRARY, `chart:${BENCH_CHARTS.at(-1)!.id}`);
    },
  });
  define('player-scene-model.resolveLibraryChartPlayVariant', {
    revision: 2,
    run: (fixtures) => {
      // A new chart object each time, which no cache knows; the second call finds it in the cache.
      const chart = { ...fixtures.largeControlFlowJSON };
      sceneModelAPI.resolveLibraryChartPlayVariant(BENCH_CHARTS[0]!, chart);
      sceneModelAPI.resolveLibraryChartPlayVariant(BENCH_CHARTS[0]!, chart);
    },
  });
  define('player-scene-model.resolveListedChart', {
    run: () => {
      sceneModelAPI.resolveListedChart(BENCH_CHART);
    },
  });
  define('player-scene-model.seedLibraryChartPlayVariant', {
    run: () => {
      sceneModelAPI.seedLibraryChartPlayVariant(BENCH_CHARTS[0]!, '7');
    },
  });
  define('player-scene-model.resolveLibraryChartKeyMode', {
    run: () => {
      sceneModelAPI.resolveLibraryChartKeyMode(BENCH_CHARTS[2]!);
    },
  });

  // Browse
  define('player-scene-model.sameBrowseListOptions', {
    run: () => {
      sceneModelAPI.sameBrowseListOptions(BENCH_LIST, sceneModelAPI.DEFAULT_BROWSE_LIST_OPTIONS);
    },
  });
  define('player-scene-model.keysFilterKeyMode', {
    run: () => {
      sceneModelAPI.keysFilterKeyMode('KEYS_14');
    },
  });
  define('player-scene-model.resolveLR2RandomMixKeyMode', {
    run: () => {
      sceneModelAPI.resolveLR2RandomMixKeyMode('ALL');
    },
  });
  define('player-scene-model.chartMatchesDifficultyFilter', {
    run: () => {
      sceneModelAPI.chartMatchesDifficultyFilter(BENCH_CHARTS[0]!, 'HYPER');
    },
  });
  define('player-scene-model.resolveLibraryChartDifficulty', {
    run: () => {
      sceneModelAPI.resolveLibraryChartDifficulty(BENCH_CHARTS[0]!);
    },
  });
  define('player-scene-model.resolveLibraryChartDifficultyValue', {
    run: () => {
      sceneModelAPI.resolveLibraryChartDifficultyValue(BENCH_CHARTS[0]!);
    },
  });
  define('player-scene-model.chartMatchesKeysFilter', {
    run: () => {
      sceneModelAPI.chartMatchesKeysFilter(BENCH_CHARTS[0]!, 'KEYS_7');
    },
  });
  define('player-scene-model.courseMatchesKeysFilter', {
    run: () => {
      sceneModelAPI.courseMatchesKeysFilter(BENCH_COURSE, 'KEYS_5');
    },
  });
  define('player-scene-model.entryMatchesListFilters', {
    run: () => {
      sceneModelAPI.entryMatchesListFilters(BENCH_CHART_ENTRY, BENCH_LIST);
    },
  });
  define('player-scene-model.normalizeSearchQuery', {
    run: () => {
      sceneModelAPI.normalizeSearchQuery('  Bench Title ');
    },
  });
  define('player-scene-model.matchesSearchQuery', {
    run: () => {
      sceneModelAPI.matchesSearchQuery(BENCH_CHART_ENTRY, 'bench');
    },
  });
  define('player-scene-model.textSearchMatcher', {
    run: () => {
      sceneModelAPI.textSearchMatcher('bench chart', [BENCH_CHART_ENTRY])(BENCH_CHART_ENTRY);
    },
  });
  define('player-scene-model.parseBrowseSearch', {
    run: () => {
      sceneModelAPI.parseBrowseSearch(`?level >= ${(benchSearchIndex++ % 12) + 1} AND title LIKE '%bench%'`);
    },
  });
  define('player-scene-model.browseSearchError', {
    run: () => {
      sceneModelAPI.browseSearchError('?mode = 7');
    },
  });
  define('player-scene-model.libraryChartFilterRecord', {
    run: () => {
      sceneModelAPI.libraryChartFilterRecord(BENCH_CHARTS[3]!);
    },
  });
  define('player-scene-model.filterEntriesByChartQuery', {
    run: () => {
      if (BENCH_CHART_QUERY.kind === 'filter')
        sceneModelAPI.filterEntriesByChartQuery(
          BENCH_ENTRIES,
          BENCH_CHART_QUERY.query,
          sceneModelAPI.libraryChartFilterRecord,
        );
    },
  });
  define('player-scene-model.sortLibraryEntries', {
    run: () => {
      sceneModelAPI.sortLibraryEntries(BENCH_ENTRIES, 'LEVEL');
    },
  });
  const benchKeys = new Map(
    BENCH_ENTRIES.flatMap((entry, index) => (entry.kind === 'chart' ? [[entry.chart.id, -index] as const] : [])),
  );
  define('player-scene-model.sortEntriesByKeys', {
    run: () => {
      sceneModelAPI.sortEntriesByKeys(BENCH_ENTRIES, benchKeys);
    },
  });
  define('player-scene-model.isScoreboardSort', {
    run: () => {
      sceneModelAPI.isScoreboardSort('CLEAR_RATE');
    },
  });
  define('player-scene-model.libraryFolderKey', {
    run: () => {
      sceneModelAPI.libraryFolderKey(BENCH_IN_FOLDER.path);
    },
  });
  define('player-scene-model.createBrowseState', {
    run: () => {
      sceneModelAPI.createBrowseState({ list: { sort: 'TITLE' } });
    },
  });
  define('player-scene-model.browseCursor', {
    run: () => {
      sceneModelAPI.browseCursor(BENCH_IN_FOLDER);
    },
  });
  define('player-scene-model.browseFolder', {
    run: () => {
      sceneModelAPI.browseFolder(BENCH_IN_FOLDER);
    },
  });
  define('player-scene-model.browseHiddenOfflineCount', {
    run: () => {
      sceneModelAPI.browseHiddenOfflineCount(BENCH_LIBRARY, {
        ...BENCH_IN_FOLDER,
        folderFilter: { text: '', source: '', playableOnly: true },
      });
    },
  });
  define('player-scene-model.browseEntries', {
    run: () => {
      sceneModelAPI.browseEntries(BENCH_LIBRARY, BENCH_IN_FOLDER);
    },
  });
  define('player-scene-model.listEntriesAt', {
    run: () => {
      sceneModelAPI.listEntriesAt(BENCH_LIBRARY, [], 'title', BENCH_LIST);
    },
  });
  define('player-scene-model.focusedEntry', {
    run: () => {
      sceneModelAPI.focusedEntry(BENCH_LIBRARY, BENCH_IN_FOLDER);
    },
  });
  define('player-scene-model.focusedChart', {
    run: () => {
      sceneModelAPI.focusedChart(BENCH_LIBRARY, BENCH_IN_FOLDER);
    },
  });
  define('player-scene-model.focusedCourse', {
    run: () => {
      sceneModelAPI.focusedCourse(BENCH_LIBRARY, BENCH_IN_FOLDER);
    },
  });
  define('player-scene-model.browseWantsMore', {
    run: () => {
      sceneModelAPI.browseWantsMore(BENCH_LIBRARY, BENCH_IN_FOLDER);
    },
  });
  define('player-scene-model.isFavorite', {
    run: () => {
      sceneModelAPI.isFavorite(BENCH_IN_FOLDER, 'chart-0');
    },
  });
  define('player-scene-model.wrappedCursorDelta', {
    run: () => {
      sceneModelAPI.wrappedCursorDelta(-9, 10);
    },
  });
  define('player-scene-model.reduceBrowse', {
    run: () => {
      const moved = sceneModelAPI.reduceBrowse(BENCH_LIBRARY, BENCH_IN_FOLDER, { type: 'move', delta: 1 });
      sceneModelAPI.reduceBrowse(BENCH_LIBRARY, moved.state, { type: 'list', options: { sort: 'TITLE' } });
    },
  });
  define('player-scene-model.clampIndex', {
    run: () => {
      sceneModelAPI.clampIndex(42.5, 10);
    },
  });
  define('player-scene-model.captureBrowse', {
    run: () => {
      sceneModelAPI.captureBrowse(BENCH_LIBRARY, BENCH_IN_FOLDER);
    },
  });
  define('player-scene-model.restoreBrowse', {
    run: () => {
      sceneModelAPI.restoreBrowse(BENCH_LIBRARY, BENCH_SNAPSHOT);
    },
  });

  define('player-scene-model.formatGaugeLabel', {
    run: () => {
      sceneModelAPI.formatGaugeLabel('P-ATTACK');
      sceneModelAPI.formatGaugeLabel('G-ATTACK');
    },
  });
  define('player-scene-model.resolveRandomModes', {
    run: () => {
      sceneModelAPI.resolveRandomModes('beatoraja');
    },
  });
  define('player-scene-model.isRandomModeChoice', {
    run() {
      sceneModelAPI.isRandomModeChoice('beatoraja:S-RANDOM');
    },
  });
  define('player-scene-model.isDuplicatedBattleChoice', {
    run: () => {
      sceneModelAPI.isDuplicatedBattleChoice('BATTLE-AS');
    },
  });

  // Play options
  define('player-scene-model.clampHiSpeed', {
    run: () => {
      sceneModelAPI.clampHiSpeed(1.3000000000000003);
    },
  });
  define('player-scene-model.clampJudgePosition', {
    run: () => {
      sceneModelAPI.clampJudgePosition(-17.6);
    },
  });
  define('player-scene-model.clampShutter', {
    run: () => {
      sceneModelAPI.clampShutter(0.30000000000000004);
    },
  });
  define('player-scene-model.resolveScoreTarget', {
    run: () => {
      sceneModelAPI.resolveScoreTarget('RATE_AAA', { totalNotes: 1234 });
      sceneModelAPI.resolveScoreTarget('RANK_NEXT', { totalNotes: 1234, bestEXScore: 2000 });
    },
  });
  define('player-scene-model.scoreTargetLabel', {
    run: () => {
      sceneModelAPI.scoreTargetLabel('RATE_AAA');
      sceneModelAPI.scoreTargetLabel('SCORE_RATE', 87.5);
      sceneModelAPI.scoreTargetLabel('IR_NEXT_3');
    },
  });
  define('player-scene-model.clampScoreTargetRate', {
    run: () => {
      sceneModelAPI.clampScoreTargetRate(85.54);
    },
  });
  define('player-scene-model.parseRankingScoreTarget', {
    run: () => {
      sceneModelAPI.parseRankingScoreTarget('IR_RANKRATE_25');
    },
  });
  define('player-scene-model.resolveRivalTargetEXScore', {
    run: () => {
      sceneModelAPI.resolveRivalTargetEXScore({ kind: 'NEXT', value: 2 }, [2400, 2210, 1980, 1500], 2000);
    },
  });
  define('player-scene-model.resolveRivalIndexTargetEXScore', {
    run: () => {
      sceneModelAPI.resolveRivalIndexTargetEXScore(
        { value: 2 },
        ['alice', 'bob', 'carol'],
        new Map([
          ['alice', 2400],
          ['bob', 2210],
        ]),
      );
    },
  });
  define('player-scene-model.resolveRankingTargetIndex', {
    run: () => {
      sceneModelAPI.resolveRankingTargetIndex({ kind: 'NEXT', value: 3 }, 1234, 600);
    },
  });
  define('player-scene-model.pickLiveDisplayPlayOptions', {
    run: () => {
      sceneModelAPI.pickLiveDisplayPlayOptions({ laneBrightness: 40, judgeDisplay: 'OFF', gauge1P: 'HARD' });
    },
  });
  define('player-scene-model.resolvePlayOptionValue', {
    run: () => {
      sceneModelAPI.resolvePlayOptionValue('random1P', 'MIRROR');
      sceneModelAPI.resolvePlayOptionValue('hiSpeed', 99);
    },
  });
  define('player-scene-model.keepGaugePick', {
    run: () => {
      sceneModelAPI.keepGaugePick('lr2:HARD', 'beatoraja');
      sceneModelAPI.keepGaugePick('P-ATTACK', 'beatoraja');
    },
  });
  define('player-scene-model.keepPracticeGauge', {
    run: () => {
      sceneModelAPI.keepPracticeGauge('HAZARD', 'beatoraja');
      sceneModelAPI.keepPracticeGauge('HAZARD', 'lr2');
      sceneModelAPI.keepPracticeGauge('beatoraja:ASSIST-EASY', 'lr2');
    },
  });
  define('player-scene-model.practiceGaugeSource', {
    run: () => {
      sceneModelAPI.practiceGaugeSource('beatoraja:ASSIST-EASY', 'lr2');
      sceneModelAPI.practiceGaugeSource('GROOVE', 'lr2');
    },
  });
  define('player-scene-model.resolvePracticeSelection', {
    run: () => {
      sceneModelAPI.resolvePracticeSelection(sceneModelAPI.DEFAULT_PLAY_OPTIONS, 'lr2');
      sceneModelAPI.resolvePracticeSelection(sceneModelAPI.DEFAULT_PLAY_OPTIONS, 'dx', {
        startMs: 2000,
        endMs: 6000,
      });
    },
  });
  define('player-scene-model.formatPracticeTime', {
    run: () => {
      sceneModelAPI.formatPracticeTime(83_456);
    },
  });
  define('player-scene-model.cyclePlayOptionValue', {
    run: () => {
      sceneModelAPI.cyclePlayOptionValue('gauge1P', 'GROOVE', -1);
    },
  });
  define('player-scene-model.nextChoice', {
    run: () => {
      sceneModelAPI.nextChoice(sceneModelAPI.RANDOM_CYCLE, 'SCATTER');
    },
  });
  define('player-scene-model.isListPlayOption', {
    run: () => {
      sceneModelAPI.isListPlayOption('sort');
    },
  });
  define('player-scene-model.resolvePlayOptions', {
    run: () => {
      sceneModelAPI.resolvePlayOptions({ hiSpeed: 3.25, random1P: 'MIRROR', gauge1P: 'BOGUS' });
    },
  });
  define('player-scene-model.readRecordedPlayOptions', {
    run: () => {
      sceneModelAPI.readRecordedPlayOptions(BENCH_REPLAY_PLAY);
    },
  });
  define('player-scene-model.resolveLiftedLane', {
    run: () => {
      sceneModelAPI.resolveLiftedLane({ top: 0, bottom: 480 }, 0.2);
      sceneModelAPI.resolveLiftedLane({ top: 0, bottom: 723 }, 100 / 723, false);
    },
  });
  define('player-scene-model.resolveConstantVisibility', {
    run: () => {
      sceneModelAPI.resolveConstantVisibility({ enabled: true, durationMs: 500, fadeMs: -100 });
    },
  });
  define('player-scene-model.resolveConstantAlpha', {
    run: () => {
      sceneModelAPI.resolveConstantAlpha(2.55, 2, { enabled: true, durationMs: 500, fadeMs: 100 });
    },
  });
  define('player-scene-model.clampJudgeTimingMs', {
    run: () => {
      sceneModelAPI.clampJudgeTimingMs(125);
    },
  });
  define('player-scene-model.resolveNoteDisplaySeconds', {
    run: () => {
      sceneModelAPI.resolveNoteDisplaySeconds(2, 125);
    },
  });
  define('player-scene-model.normalizeFloatingLaneCover', {
    run() {
      sceneModelAPI.normalizeFloatingLaneCover({
        side: '1P',
        sudden: 0.25,
        suddenOn: true,
        hidden: 0,
        hiddenOn: false,
        lift: 0.1,
        liftOn: true,
      });
    },
  });
  define('player-scene-model.clampFloatingHiSpeed', {
    run() {
      sceneModelAPI.clampFloatingHiSpeed(2.1);
    },
  });
  define('player-scene-model.captureFloatingHiSpeed', {
    run() {
      sceneModelAPI.captureFloatingHiSpeed(2, 120, 0.75);
    },
  });
  define('player-scene-model.resolveFloatingHiSpeed', {
    run() {
      sceneModelAPI.resolveFloatingHiSpeed({ hiSpeed: 2, bpm: 120, visibleFraction: 0.75 }, 240, 0.5);
    },
  });
  define('player-scene-model.stepFloatingHiSpeed', {
    run() {
      sceneModelAPI.stepFloatingHiSpeed(2, 1, true);
    },
  });
  define('player-scene-model.resolveFloatingHiSpeedExit', {
    run() {
      sceneModelAPI.resolveFloatingHiSpeedExit(2.875, 120, true);
    },
  });
  define('player-scene-model.resolveNormalHiSpeed', {
    run: () => {
      sceneModelAPI.resolveNormalHiSpeed(3, 120);
    },
  });
  define('player-scene-model.resolveNormalHiSpeedLevel', {
    run: () => {
      sceneModelAPI.resolveNormalHiSpeedLevel(2, 120);
    },
  });
  define('player-scene-model.snapClassicHiSpeed', {
    run: () => {
      sceneModelAPI.snapClassicHiSpeed(2.3);
    },
  });
  define('player-scene-model.stepClassicHiSpeed', {
    run: () => {
      sceneModelAPI.stepClassicHiSpeed(2, 1);
    },
  });
  define('player-scene-model.snapHiSpeed', {
    run: () => {
      sceneModelAPI.snapHiSpeed(1.3000000000000003);
    },
  });
  define('player-scene-model.stepPlayerHiSpeed', {
    run: () => {
      sceneModelAPI.stepPlayerHiSpeed(2.5, 0.1, 0.8);
    },
  });
  define('player-scene-model.easeHiSpeed', {
    run: () => {
      sceneModelAPI.easeHiSpeed(2, 3, 1_000, 1_100, sceneModelAPI.HISPEED_TRANSITION_MS);
    },
  });
  define('player-scene-model.HiSpeedTransition', {
    run: () => {
      const transition = new sceneModelAPI.HiSpeedTransition(2);
      transition.retarget(3, 1_000);
      transition.valueAt(1_100);
    },
  });

  // Play state
  define('player-scene-model.isJudgmentKind', {
    run: () => {
      sceneModelAPI.isJudgmentKind('GREAT');
    },
  });
  define('player-scene-model.gaugePercent', {
    run: () => {
      sceneModelAPI.gaugePercent({ current: 80, max: 100 });
    },
  });
  define('player-scene-model.resolveHSFixMultiplier', {
    run: () => {
      sceneModelAPI.resolveHSFixMultiplier('MAXBPM', BENCH_HS_FIX_TEMPO);
      sceneModelAPI.resolveHSFixMultiplier('STARTBPM', { ...BENCH_HS_FIX_TEMPO, startBPM: 180 });
    },
  });
  define('player-scene-model.createHiSpeedState', {
    run: () => {
      sceneModelAPI.createHiSpeedState({ hiSpeed: 2.5, multiplier: 0.8 });
    },
  });
  define('player-scene-model.reduceHiSpeed', {
    run: () => {
      sceneModelAPI.reduceHiSpeed(BENCH_HI_SPEED, { type: 'hi-speed-step', delta: 0.1 });
      sceneModelAPI.reduceHiSpeed(BENCH_HI_SPEED, { type: 'chart-hi-speed', value: 100 });
    },
  });
  define('player-scene-model.LaneCoverTransition', {
    run: () => {
      const transition = new sceneModelAPI.LaneCoverTransition();
      const covers = sceneModelAPI.laneCoversFromPlayOptions(BENCH_COVER_OPTIONS, ['1P', '2P']);
      transition.update(covers, 1_000);
      transition.update(
        covers.map((cover) => ({ ...cover, sudden: cover.sudden + 0.05 })),
        1_100,
      );
      transition.update(covers, 1_150);
    },
  });
  define('player-scene-model.laneCoversFromPlayOptions', {
    run: () => {
      sceneModelAPI.laneCoversFromPlayOptions(BENCH_COVER_OPTIONS, ['1P', '2P']);
    },
  });
  define('player-scene-model.resolveLaneCover', {
    run: () => {
      sceneModelAPI.resolveLaneCover(BENCH_COVERS[0]!);
    },
  });
  define('player-scene-model.applyChartLaneCovers', {
    run: () => {
      sceneModelAPI.applyChartLaneCovers(BENCH_COVERS, { manualSudden: true, lineLift: 0.15 });
    },
  });
  define('player-scene-model.reduceLaneCovers', {
    run: () => {
      sceneModelAPI.reduceLaneCovers(BENCH_COVERS, { type: 'cover-adjust', part: 'sudden', delta: 0.05 });
    },
  });
  define('player-scene-model.createPlayState', {
    run: () => {
      sceneModelAPI.createPlayState({ gauge: 20, totalSeconds: 120, courseCarryIn: { combo: 10, maxCombo: 20 } });
    },
  });
  define('player-scene-model.playEventFromUICommand', {
    revision: 2,
    run: () => {
      sceneModelAPI.playEventFromUICommand({ kind: 'note-passed', channel: '11', seconds: 12, deltaMs: -150 });
    },
  });
  define('player-scene-model.playProgress', {
    run: () => {
      sceneModelAPI.playProgress(BENCH_PLAY_STATE, 30);
    },
  });
  define('player-scene-model.reducePlayState', {
    revision: 2,
    run: () => {
      // A play of 2,000 judgments, from its start.
      const state = playBenchJudgments();
      sceneModelAPI.reducePlayState(state, { type: 'hi-speed-step', delta: 0.1 });
      // A seek rebuilding them.
      sceneModelAPI.reducePlayState(BENCH_PLAYED, BENCH_SEEK);
    },
  });
  define('player-scene-model.countJudgmentTotals', {
    run: () => {
      sceneModelAPI.countJudgmentTotals({ ...BENCH_SCORE, emptyPoor: 4, minePoor: 1 });
    },
  });
  define('player-scene-model.recentJudgeTimings', {
    run: () => {
      sceneModelAPI.recentJudgeTimings(BENCH_PLAYED, 16);
    },
  });
  define('player-scene-model.playHistoryArray', {
    revision: 2,
    run: () => {
      // A new list each time, as after every judgment of a play; the second call finds its array in the cache.
      const history: typeof BENCH_PLAYED.gaugeHistory = Object.create(BENCH_PLAYED.gaugeHistory);
      sceneModelAPI.playHistoryArray(history);
      sceneModelAPI.playHistoryArray(history);
    },
  });
  define('player-scene-model.skinPlayState', {
    run: () => {
      // A new state each time, as at every judgment of a play.
      sceneModelAPI.skinPlayState({ ...BENCH_PLAYED });
    },
  });
  define('player-scene-model.resolveWhiteNumber', {
    run: () => {
      sceneModelAPI.resolveWhiteNumber({ laneBeats: 4, hiSpeed: 2.5, sudden: 0.3, bpm: 150 });
    },
  });
  define('player-scene-model.resolveHiSpeedForWhiteNumber', {
    run: () => {
      sceneModelAPI.resolveHiSpeedForWhiteNumber({ laneBeats: 4, sudden: 0.3, bpm: 150, whiteNumberMs: 448 });
    },
  });
  define('player-scene-model.resolveGreenNumber', {
    run: () => {
      sceneModelAPI.resolveGreenNumber(640);
    },
  });
  define('player-scene-model.resolveACCoverLength', {
    run: () => {
      sceneModelAPI.resolveACCoverLength(482 / 723);
    },
  });
  define('player-scene-model.resolveACGreenNumber', {
    run: () => {
      sceneModelAPI.resolveACGreenNumber(873.4);
    },
  });
  define('player-scene-model.captureReplayView', {
    run: () => {
      sceneModelAPI.captureReplayView(
        {
          ...BENCH_PLAYED.view,
          hiSpeed: sceneModelAPI.reduceHiSpeed(BENCH_PLAYED.view.hiSpeed, { type: 'chart-hi-speed', value: 100 }),
        },
        {
          scale: sceneModelAPI.BE_MUSIC_HI_SPEED_SCALE,
          laneBeats: 4,
          mainBPM: 150,
        },
      );
    },
  });
  define('player-scene-model.ReplayViewCursor', {
    run: () => {
      const cursor = new sceneModelAPI.ReplayViewCursor({ hiSpeed: 2 }, [{ timeUs: 1_000_000, hiSpeed: 2.5 }]);
      cursor.next(0);
      cursor.next(2_000_000);
      cursor.seek(0);
      cursor.seek(1_500_000);
    },
  });

  // Play result
  define('player-scene-model.playResultRun', {
    run: () => {
      sceneModelAPI.playResultRun({ run: 'stage' });
    },
  });
  define('player-scene-model.isAutoPlayResult', {
    run: () => {
      sceneModelAPI.isAutoPlayResult({ autoPlay: true });
    },
  });
  define('player-scene-model.resolveResultPresentation', {
    run: () => {
      sceneModelAPI.resolveResultPresentation('nonstop');
    },
  });
  define('player-scene-model.playResultFromPlayState', {
    revision: 2,
    run: () => {
      sceneModelAPI.playResultFromPlayState(BENCH_PLAYED, {
        chart: BENCH_CHARTS[0]!,
        score: { ...BENCH_SCORE, shownPoor: BENCH_SCORE.poor },
        seconds: 100,
        tempo: { tempo: 0.8 },
        judgeRuleset: 'lr2',
      });
    },
  });
  define('player-scene-model.joinCourseStageHistories', {
    revision: 2,
    run: () => {
      sceneModelAPI.joinCourseStageHistories([BENCH_STAGE_HISTORY, BENCH_STAGE_HISTORY], [120, 90, 100]);
    },
  });
  define('player-scene-model.resolveCourseRunScore', {
    run: () => {
      sceneModelAPI.resolveCourseRunScore(BENCH_COURSE_RESULT, 'lr2');
    },
  });
  define('player-scene-model.playResultFromCourseRun', {
    revision: 3,
    run: () => {
      sceneModelAPI.playResultFromCourseRun(BENCH_COURSE, BENCH_COURSE_RESULT, BENCH_COURSE_LOG, BENCH_STAGE_HISTORY);
    },
  });
  const stitchedPlay = sceneModelAPI.playResultFromCourseRun(BENCH_COURSE, BENCH_COURSE_RESULT, BENCH_COURSE_LOG);
  define('player-scene-model.playResultFromNonstopRun', {
    run: () => {
      sceneModelAPI.playResultFromNonstopRun(BENCH_COURSE, stitchedPlay, BENCH_COURSE_RESULT);
    },
  });

  // Course view
  define('player-scene-model.resolveCourseView', {
    run: () => {
      sceneModelAPI.resolveCourseView(BENCH_COURSE, 0);
    },
  });
  define('player-scene-model.scrollCourseStages', {
    run: () => {
      sceneModelAPI.scrollCourseStages(sceneModelAPI.resolveCourseView(BENCH_COURSE), 4000, 1);
    },
  });
  define('player-scene-model.createCourseCombo', {
    run: () => {
      sceneModelAPI.createCourseCombo({ combo: 12, maxCombo: 30 });
    },
  });
  define('player-scene-model.reduceCourseCombo', {
    run: () => {
      sceneModelAPI.reduceCourseCombo({ combo: 12, maxCombo: 30, stageCombo: 4 }, 5);
    },
  });

  // System sounds
  define('player-scene-model.resolveChartSystemSoundPaths', {
    run: () => {
      sceneModelAPI.resolveChartSystemSoundPaths({
        decideFile: 'decide.wav',
        resultClearFile: 'clear.ogg',
        songSoundMode: 'MIX',
      });
    },
  });
  define('player-scene-model.hasChartSystemSounds', {
    run: () => {
      sceneModelAPI.hasChartSystemSounds({ result: 'result.wav', mix: false });
    },
  });
  define('player-scene-model.resolveChartResultSound', {
    run: () => {
      sceneModelAPI.resolveChartResultSound(
        { clear: 'c.wav', result: 'r.wav', first: '1.wav', mix: false },
        true,
        false,
      );
    },
  });
  define('player-scene-model.replacesThemeSystemSound', {
    run: () => {
      sceneModelAPI.replacesThemeSystemSound({ decide: 'decide.wav', mix: false }, 'decide');
    },
  });
  define('player-scene-model.layerChartSystemSound', {
    run: () => {
      sceneModelAPI.layerChartSystemSound('theme.wav', 'chart.wav', true);
    },
  });
  define('player-scene-model.systemSoundSetFromBeatoraja', {
    run: () => {
      sceneModelAPI.systemSoundSetFromBeatoraja({
        paths: { cursor: 'sound/cursor.wav', decide: 'sound/decide.wav' },
        selectBGMPath: 'BGM/select.wav',
        bgm: { clear: BENCH_BYTES },
      });
    },
  });
  define('player-scene-model.hasResultJingle', {
    run: () => {
      sceneModelAPI.hasResultJingle(BENCH_SOUND_SET);
    },
  });
  define('player-scene-model.resolveResultJingles', {
    run: () => {
      sceneModelAPI.resolveResultJingles([undefined, BENCH_SOUND_SET], true);
    },
  });
  define('player-scene-model.resolveResultJingle', {
    run: () => {
      sceneModelAPI.resolveResultJingle({ clear: { bytes: BENCH_BYTES } }, true);
    },
  });
  define('player-scene-model.firstReplaySlot', {
    run: () => {
      sceneModelAPI.firstReplaySlot([false, false, true, true]);
    },
  });
  define('player-scene-model.stepReplaySlot', {
    run: () => {
      sceneModelAPI.stepReplaySlot([true, false, true, false], 2, 1);
    },
  });
  define('player-scene-model.browseSystemSound', {
    run: () => {
      sceneModelAPI.browseSystemSound({ type: 'move', delta: 1 }, { kind: 'cursor', from: 0, to: 1, delta: 1 });
    },
  });
  define('player-scene-model.startSystemSound', {
    run: () => {
      sceneModelAPI.startSystemSound(BENCH_CHART_ENTRY);
    },
  });
}

const BENCH_BYTES = new Uint8Array([1, 2, 3]);
const BENCH_HS_FIX_TEMPO = { referenceBPM: 150, bpms: [150, 300, 75], mainBPM: 150 };
const BENCH_HI_SPEED = sceneModelAPI.createHiSpeedState({ hiSpeed: 2.5, multiplier: 0.8 });
const BENCH_COVER_OPTIONS = {
  ...sceneModelAPI.DEFAULT_PLAY_OPTIONS,
  hiddenSudden1P: 'HID+SUD',
  laneCover: true,
} as const satisfies sceneModelAPI.PlayOptions;
const BENCH_COVERS = sceneModelAPI.laneCoversFromPlayOptions(BENCH_COVER_OPTIONS, ['1P', '2P']);
const BENCH_PLAY_STATE = sceneModelAPI.createPlayState({
  gauge: 20,
  totalSeconds: 120,
  view: { hiSpeed: BENCH_HI_SPEED, covers: BENCH_COVERS },
});
const BENCH_FRAME: sceneModelAPI.PlayEvent = {
  type: 'frame',
  frame: {
    totalSeconds: 120,
    summary: { exScore: 40, gauge: { current: 46, max: 100, cleared: false, type: 'GROOVE' } },
  },
};
const BENCH_JUDGMENTS = Array.from({ length: 2000 }, (_, index) => ({
  judge: index % 3 === 0 ? 'GREAT' : 'PERFECT',
  combo: index + 1,
  channel: '11',
  deltaMs: (index % 21) - 10,
  seconds: index / 20,
}));
const BENCH_JUDGE_EVENTS = BENCH_JUDGMENTS.map(({ seconds, ...judge }): sceneModelAPI.PlayEvent => ({
  type: 'judge',
  judge,
  seconds,
  atMs: seconds * 1000,
}));
/** The state of a play after {@link BENCH_JUDGE_EVENTS}. */
function playBenchJudgments(): sceneModelAPI.PlayState {
  return BENCH_JUDGE_EVENTS.reduce(
    sceneModelAPI.reducePlayState,
    sceneModelAPI.reducePlayState(BENCH_PLAY_STATE, BENCH_FRAME),
  );
}
const BENCH_PLAYED = playBenchJudgments();
const BENCH_SEEK: sceneModelAPI.PlayEvent = {
  type: 'seek',
  seconds: 100,
  atMs: 100_000,
  snapshot: {
    summary: { exScore: 3333, gauge: { current: 80, max: 100, initial: 20, cleared: true, type: 'GROOVE' } },
    combo: 2000,
    maxCombo: 2000,
    judgments: BENCH_JUDGMENTS.map((judgment, index) => ({
      ...judgment,
      gauge: Math.min(100, 20 + index / 20),
      exScore: index * 2,
    })),
  },
};
const BENCH_SCORE = {
  total: 2000,
  perfect: 1333,
  great: 667,
  good: 0,
  bad: 0,
  poor: 0,
  emptyPoor: 0,
  exScore: 3333,
  score: 3333,
};
const BENCH_STAGE_HISTORY: sceneModelAPI.CourseStageHistory = {
  gaugeHistory: sceneModelAPI.playHistoryArray(BENCH_PLAYED.gaugeHistory),
  scoreHistory: sceneModelAPI.playHistoryArray(BENCH_PLAYED.scoreHistory),
  playSeconds: 100,
};
const BENCH_COURSE_RESULT: Parameters<typeof sceneModelAPI.playResultFromCourseRun>[1] = {
  ruleset: 'lr2',
  judge: { pgreat: 1333, great: 667, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
  fast: 300,
  slow: 367,
  exScore: 3333,
  noteCount: 2000,
  missCount: 0,
  maxCombo: 2000,
  djLevel: 'AA',
  gauge: { type: 'GRADE', final: 80, cleared: true },
  stagesPlayed: 1,
  lamp: 'FULL_COMBO',
  stages: [],
};
const BENCH_REPLAY_PLAY: ReplayPlay = {
  inputSources: [],
  mode: 'manual',
  rules: createReplayRules('lr2'),
  autoScratch: { p1: false, p2: true },
  gauge: { p1: 'GROOVE' },
  randomLane: { p1: 'RANDOM', p2: 'MIRROR' },
  mines: { modifier: 'ADD_RANDOM' },
  options: { displayAreaInfo: 'ON' },
  end: { reason: 'complete' },
};
const BENCH_COURSE_LOG = {
  stages: [{ played: true, replay: { chart: { mode: '7KEY', notes: [] }, play: BENCH_REPLAY_PLAY } }],
} as unknown as Parameters<typeof sceneModelAPI.playResultFromCourseRun>[2];
const BENCH_SOUND_SET: sceneModelAPI.SystemSoundSet = {
  selectBGM: { bytes: BENCH_BYTES },
  clear: { bytes: BENCH_BYTES },
  cursor: { bytes: BENCH_BYTES },
};
