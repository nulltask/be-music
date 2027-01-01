import { cloneJSON } from '@be-music/chart-source';
import { createPlayFingerprintDocument, resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import * as playerAPI from '@be-music/player-engine';
import * as courseAPI from '@be-music/player-engine/course';
import * as displayAPI from '@be-music/player-engine/display';
import * as lanesAPI from '@be-music/player-engine/lanes';
import * as replayAPI from '@be-music/player-engine/replay';
import * as recordsAPI from '@be-music/player-engine/records';
import * as rulesetAPI from '@be-music/player-engine/ruleset';
import * as signalsAPI from '@be-music/player-engine/signals';
import type { PlayerOptions } from '@be-music/player-engine';
import type { BeMusicReplay } from '@be-music/player-engine/replay';
import type { PlayerUIFramePayload } from '@be-music/player-engine/signals';
import type { BenchFixtures, DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';
import { oncePerFixtures } from '../../../scripts/bench/once-per-fixtures.ts';
import { largeReplay, largeReplayOf } from './large-play.ts';

const BENCH_PLAYER_OPTIONS: PlayerOptions = {
  audio: false,
  tui: false,
  leadInMs: 0,
  speed: 8,
  highSpeed: 1,
  inferBmsLNTypeWhenMissing: true,
};

/** 64 measures of sixteenth notes over four lanes and a long note every other measure, at 150 BPM: 4 128 notes. */
const SEEK_REBUILD_CHART = parseChart(
  [
    '#TITLE seek rebuild',
    '#BPM 150',
    '#WAV01 missing01.wav',
    '#LNTYPE 1',
    ...Array.from({ length: 64 }, (_, measure) => {
      const id = String(measure).padStart(3, '0');
      return [
        `#${id}11:${'01'.repeat(16)}`,
        `#${id}12:${'01'.repeat(16)}`,
        `#${id}13:${'01'.repeat(16)}`,
        `#${id}14:${'01'.repeat(16)}`,
        `#${id}55:0100`,
      ];
    }).flat(),
  ].join('\n'),
  'bms',
);
const SEEK_REBUILD_SECONDS = 64 * 1.6;

const resolvedLargeChart = oncePerFixtures((fixtures) => resolveChart(fixtures.largeBmsJSON));
const preparedLargeChart = oncePerFixtures((fixtures) => playerAPI.preparePlaybackChart(resolvedLargeChart(fixtures)));
const largeReplayText = oncePerFixtures((fixtures) => JSON.stringify(largeReplay(fixtures)));
const largePlayDocument = oncePerFixtures(({ largeBmsJSON }) =>
  createPlayFingerprintDocument(largeBmsJSON, { chartPath: 'bench.bms' }),
);

/** Two large charts, their `#RANDOM` undrawn, as one NONSTOP course. */
function prepareLargeCourse({ largeControlFlowJSON: chart }: BenchFixtures) {
  const stages = ['A', 'B'].map((title) => ({ chart, chartPath: `${title}.bms`, facts: { title } }));
  const options = { constraints: ['cn' as const], connections: ['fade' as const], random: () => 0 };
  const prepared = courseAPI.prepareNonstopCourse(stages, options);
  if (!prepared.ok) throw new Error(`bench NONSTOP course failed to stitch: ${prepared.reason}`);
  return prepared.course;
}
const largeCourse = oncePerFixtures(prepareLargeCourse);
const largeCourseReplay = largeReplayOf(largeCourse);

/** The large replay cut in the middle of the play, as the two stages of a NONSTOP course. */
const largeSplitInput = oncePerFixtures((fixtures) => {
  const replay = largeReplay(fixtures);
  const cutUs = 100_000_000;
  const chartOptions = {
    version: 0 as const,
    initial: { hiSpeed: 0.77 },
    cues: [{ timeUs: 1_000_000, state: { hiSpeed: 100 } }],
  };
  return {
    replay: { ...replay, chart: { ...replay.chart, chartOptions } },
    stages: [
      { chart: { title: 'A' }, offsetUs: 0, windowStartUs: 0, windowEndUs: cutUs, rate: 1 },
      { chart: { title: 'B' }, offsetUs: 500_000, windowStartUs: cutUs, rate: 1 },
    ],
    noteStages: replay.chart.notes.map(({ timeUs }) => (timeUs < cutUs ? 0 : 1)),
  };
});

/** The large chart's notes as the lane options take them. */
const largeLaneNotes = oncePerFixtures((fixtures) =>
  resolvedLargeChart(fixtures).notes.map(({ channel, seconds, endSeconds }) => ({
    channel,
    timeMs: seconds * 1000,
    ...(endSeconds === undefined ? {} : { endTimeMs: endSeconds * 1000 }),
  })),
);
const BENCH_KEY_LANES = ['11', '12', '13', '14', '15', '18', '19'];
const BENCH_PMS_LANES = ['11', '12', '13', '14', '15', '16', '17', '18', '19'];

export function registerPlayerExportsCases(define: DefineBenchmarkCase): void {
  define('player-engine.resolveGuideSound', {
    run: () => {
      playerAPI.resolveGuideSound('GREAT');
      playerAPI.resolveGuideSound('POOR', 'empty');
    },
  });
  define('player-engine.resolveChartRulesetFacts', {
    revision: 2,
    run: (fixtures) => {
      playerAPI.resolveChartRulesetFacts(fixtures.largeBmsJSON);
    },
  });
  define('player-engine.createTempoClock', {
    run: () => {
      const clock = playerAPI.createTempoClock(1);
      clock.setTempoAtClockMs(1000, 1.25);
      clock.setTempoAtClockMs(2000, 0.75);
      clock.chartSecondsAt(2500);
      clock.clockMsAt(2.5);
      clock.initialTempoMsAt(2500);
      clock.rebase(3000, 1.5);
      clock.chartSecondsAt(3500);
    },
  });
  define('player-engine.resolvePlayChart', {
    revision: 2,
    run: (fixtures) => {
      playerAPI.resolvePlayChart(fixtures.largeControlFlowJSON, { random: () => 0.42 });
    },
  });
  define('player-engine.replay.resolveChartRulesetFacts', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.resolveChartRulesetFacts(fixtures.largeBmsJSON);
    },
  });
  define('player-engine.replay.resolvePlayChart', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.resolvePlayChart(fixtures.largeControlFlowJSON, { random: () => 0.42 });
    },
  });
  define('player-engine.lanes.removeSessionMines', {
    run: (fixtures) => {
      const prepared = playerAPI.preparePlaybackChart(resolveChart(fixtures.largeBmsJSON, { playVariant: '7' }), {
        mineModifier: 'REMOVE',
      });
      lanesAPI.removeSessionMines(prepared);
    },
  });
  define('player-engine.lanes.resolveChartModifiers', {
    run: () => {
      lanesAPI.resolveChartModifiers({ battleMode: 'D-BATTLE', lr2Mania: { addNotes: 50 } });
    },
  });
  define('player-engine.lanes.resolvePracticeChartModifiers', {
    run: () => {
      lanesAPI.resolvePracticeChartModifiers(BENCH_CHART_MODIFIERS);
    },
  });
  define('player-engine.lanes.withoutIdleChartSettings', {
    run: () => {
      lanesAPI.withoutIdleChartSettings(BENCH_CHART_MODIFIERS);
    },
  });
  define('player-engine.lanes.readRecordedChartModifiers', {
    run: () => {
      lanesAPI.readRecordedChartModifiers(BENCH_REPLAY.play);
    },
  });
  define('player-engine.lanes.isDuplicatedBattleMode', {
    run() {
      lanesAPI.isDuplicatedBattleMode('D-BATTLE', '7');
    },
  });
  define('player-engine.lanes.isOnePlayerBattleMode', {
    run() {
      lanesAPI.isOnePlayerBattleMode('beatoraja:BATTLE');
    },
  });
  define('player-engine.lanes.isSPToDPBattleMode', {
    run() {
      lanesAPI.isSPToDPBattleMode('SP-TO-DP-CORRECTED');
    },
  });
  define('player-engine.lanes.resolveEffectiveBattleMode', {
    run: () => {
      lanesAPI.resolveEffectiveBattleMode('AUTO', 'lr2', '14', false, 2);
    },
  });
  define('player-engine.lanes.applySevenToNine', {
    revision: 2,
    run: (fixtures) => {
      const prepared = playerAPI.preparePlaybackChart(resolveChart(fixtures.largeBmsJSON, { playVariant: '7' }));
      lanesAPI.applySevenToNine(prepared, { sevenToNinePattern: 3, sevenToNineType: 1 });
    },
  });
  define('player-engine.preparePlaybackChart', {
    revision: 2,
    run: (fixtures) => {
      playerAPI.preparePlaybackChart(
        resolveChart(fixtures.largeBmsJSON, { chartPath: '.bms', inferBmsLNTypeWhenMissing: true }),
        { laneModeExtension: '.bms', longNoteModifier: 'REMOVE', scrollModifier: 'REMOVE' },
      );
      playerAPI.preparePlaybackChart(
        resolveChart(fixtures.largeBmsJSON),
        { scrollModifier: 'ADD', scrollSection: 1 },
        0,
        () => 0.25,
      );
    },
  });
  define('player-engine.autoPlay', {
    run: async (fixtures) => {
      await runSilently(async () => {
        await playerAPI.autoPlay(fixtures.emptyBmsJSON, BENCH_PLAYER_OPTIONS);
        // The seek rebuild: a play started at the end of a dense chart (`startAtSeconds` is its first seek) re-simulates
        // its judge over every note before it, then ends at once.
        await playerAPI.autoPlay(SEEK_REBUILD_CHART, { ...BENCH_PLAYER_OPTIONS, startAtSeconds: SEEK_REBUILD_SECONDS });
      });
    },
    interactive: true,
    timeMs: 8,
    warmupTimeMs: 0,
  });
  define('player-engine.manualPlay', {
    run: async (fixtures) => {
      await runSilently(async () => {
        await playerAPI.manualPlay(fixtures.emptyBmsJSON, {
          ...BENCH_PLAYER_OPTIONS,
          judgeWindowMs: 80,
        });
      });
    },
    interactive: true,
    timeMs: 8,
    warmupTimeMs: 0,
  });
  define('player-engine.PlayerInterruptedError', {
    run: () => {
      new playerAPI.PlayerInterruptedError('escape');
    },
  });
  const benchMD5 = '0123456789abcdef0123456789abcdef';
  const benchSHA256 = 'a'.repeat(64);
  const benchLR2Course = `<courselist><course><title>Dan</title><line>7</line><type>2</type><hash>${'0'.repeat(10)}2${'0'.repeat(21)}${benchMD5.repeat(4)}</hash></course></courselist>`;
  const benchBeatorajaCourse = {
    name: 'Dan',
    hash: [{ md5: benchMD5, title: 'one' }, { sha256: benchSHA256 }],
    constraint: ['MIRROR', 'GAUGE_LR2', 'LN'],
    trophy: [{ name: 'gold', missrate: 2.5, scorerate: 85 }],
  };
  const benchTableHeader = {
    mode: 'beat-7k',
    course: [
      [{ name: 'sl0', constraint: ['grade_mirror', 'gauge_lr2'], md5: [benchMD5, benchMD5, benchMD5, benchMD5] }],
    ],
  };
  const benchCourse = courseAPI.parseBeatorajaCourseData(benchBeatorajaCourse)!;
  define('player-engine.course.courseConstraintGroup', {
    run: () => {
      courseAPI.courseConstraintGroup('gauge_lr2');
    },
  });
  define('player-engine.course.parseCourseConstraint', {
    run: () => {
      courseAPI.parseCourseConstraint('GAUGE_24KEYS');
    },
  });
  define('player-engine.course.normalizeCourseConstraints', {
    run: () => {
      courseAPI.normalizeCourseConstraints(['grade_mirror', 'CLASS', 'no_good', 'gauge_lr2', 'ln']);
    },
  });
  define('player-engine.course.isClassCourseConstraints', {
    run: () => {
      courseAPI.isClassCourseConstraints(['gauge_lr2', 'grade_mirror']);
    },
  });
  define('player-engine.course.normalizeCourseTrophies', {
    run: () => {
      courseAPI.normalizeCourseTrophies(benchBeatorajaCourse.trophy);
    },
  });
  define('player-engine.course.createCourseStageRef', {
    run: () => {
      courseAPI.createCourseStageRef({ md5: benchMD5, title: 'one' });
    },
  });
  define('player-engine.course.decodeCourseText', {
    run: () => {
      courseAPI.decodeCourseText(new TextEncoder().encode(benchLR2Course));
    },
  });
  const benchNonstopHeader = `0125${'0'.repeat(6)}1${'0'.repeat(21)}`;
  const benchNonstopChart = parseChart(
    [
      '#BPM 150',
      '#BPM01 180',
      '#OPTION 774:HI-SPEED_x0.77',
      '#CHANGEOPTION01 774:HI-SPEED_x100.00',
      '#002A6:01',
      '#TEXT00 "MISS"',
      '#TEXT01 "stage text"',
      '#00099:01',
      '#00002:0.75',
      '#0000C:80',
      '#00111:01010101',
      '#00301:01',
      '#00408:01',
      '#00512:0001',
    ].join('\n'),
    'bms',
  );
  const benchNonstopStage = courseAPI.createNonstopStageTiming(benchNonstopChart);
  const benchNonstopStages = [benchNonstopStage, benchNonstopStage, benchNonstopStage, benchNonstopStage];
  define('player-engine.course.parseLR2NonstopConnections', {
    run: () => {
      courseAPI.parseLR2NonstopConnections(benchNonstopHeader);
    },
  });
  define('player-engine.course.resolveNonstopSongInfoState', {
    run: () => {
      const stages = [{ windowStart: 0 }, { windowStart: 30 }, { windowStart: 60 }, { windowStart: 90 }];
      courseAPI.resolveNonstopSongInfoState(stages, 30.2);
      courseAPI.resolveNonstopSongInfoState(stages, 75);
    },
  });
  define('player-engine.course.resolveNonstopLastMeasure', {
    run: () => {
      courseAPI.resolveNonstopLastMeasure(7.25);
      courseAPI.resolveNonstopLastMeasure(7.75);
    },
  });
  define('player-engine.course.createNonstopStageTiming', {
    revision: 2,
    run: (fixtures) => {
      courseAPI.createNonstopStageTiming(fixtures.largeBmsJSON);
    },
  });
  const benchNonstopInputs = [benchNonstopChart, benchNonstopChart, benchNonstopChart].map((chart) => ({ chart }));
  const bmsonNonstopChart = cloneJSON(benchNonstopChart);
  bmsonNonstopChart.sourceFormat = 'bmson';
  bmsonNonstopChart.bmson.info.resolution = 240;
  bmsonNonstopChart.bmson.bga.header = [{ id: 20, name: 'clip.webm' }];
  bmsonNonstopChart.bmson.bga.sequences = [{ id: 10, sequence: [{ time: 0, id: 0 }, { time: 1000 }] }];
  bmsonNonstopChart.bmson.bga.layerEvents = [{ y: 0, id: 10, condition: 'play' }];
  const extendedBGAChart = cloneJSON(benchNonstopChart);
  extendedBGAChart.bms.exBMP['03'] = ',,,,sheet.png';
  extendedBGAChart.bms.bga['04'] = '03 0 0 64 64 32 48';
  extendedBGAChart.events.push({ measure: 1, position: [0, 1], channel: '04', value: '04' });
  extendedBGAChart.bms.swBGA['61'] = '100:0:11:1:255,255,255,255 0004';
  extendedBGAChart.events.push({ measure: 0, position: [0, 1], channel: 'A5', value: '61' });
  define('player-engine.course.stitchNonstopCourse', {
    revision: 2,
    run: (fixtures) => {
      const { largeBmsJSON: chart } = fixtures;
      courseAPI.stitchNonstopCourse([{ chart }, { chart }], { connections: ['cut-fit'] });
      // The BGA extensions, and a bmson stage after a BMS one.
      courseAPI.stitchNonstopCourse([{ chart: extendedBGAChart }, { chart: bmsonNonstopChart }], {
        connections: ['cut'],
      });
    },
  });
  define('player-engine.course.applyCourseLongNoteConstraint', {
    run: () => {
      courseAPI.applyCourseLongNoteConstraint(benchNonstopChart, ['cn']);
    },
  });
  define('player-engine.course.applyUndefinedLongNoteMode', {
    run: () => {
      courseAPI.applyUndefinedLongNoteMode(benchNonstopChart, 3);
    },
  });
  define('player-engine.course.resolveCourseStageSettings', {
    run: () => {
      courseAPI.resolveCourseStageSettings(benchCourse);
    },
  });
  define('player-engine.course.resolveCourseLaneOptions', {
    run: () => {
      courseAPI.resolveCourseLaneOptions(benchCourse.constraints, {
        random1P: 'RANDOM',
        random2P: 'MIRROR',
        dpFlip: true,
      });
      courseAPI.resolveCourseLaneOptions(['grade_mirror'], { random1P: 'MIRROR', random2P: 'OFF', dpFlip: false });
    },
  });
  const benchLR2GradeDefinition = courseAPI.parseLR2CourseFile(benchLR2Course)[0]!;
  define('player-engine.course.isLR2GradeCourse', {
    run: () => {
      courseAPI.isLR2GradeCourse(benchLR2GradeDefinition);
    },
  });
  define('player-engine.course.resolveLR2GradeCoursePlaySettings', {
    run: () => {
      courseAPI.resolveLR2GradeCoursePlaySettings(benchLR2GradeDefinition, {
        gauge: 'EASY',
        hiddenSudden1P: 'SUDDEN',
        hiddenSudden2P: 'OFF',
        autoScratch1P: true,
        autoScratch2P: false,
        dpFlip: true,
        tempo: 1.1,
      });
    },
  });
  define('player-engine.course.resolveCourseStagePlaySettings', {
    run: () => {
      courseAPI.resolveCourseStagePlaySettings(benchLR2GradeDefinition, {
        random1P: 'RANDOM',
        random2P: 'OFF',
        dpFlip: true,
        gauge: 'EASY',
        hiddenSudden1P: 'SUDDEN',
        hiddenSudden2P: 'OFF',
        autoScratch1P: true,
        autoScratch2P: false,
        tempo: 1.1,
      });
    },
  });
  define('player-engine.course.isCourseHiSpeedLocked', {
    run: () => {
      courseAPI.isCourseHiSpeedLocked(['no_speed', 'gauge_lr2']);
    },
  });
  const benchStitched = courseAPI.stitchNonstopCourse(benchNonstopInputs, { connections: ['fade', 'cut-fit'] });
  const benchStitchedMap = benchStitched.ok ? benchStitched.map : { stages: [], tempo: [], stageRanks: [] };
  const benchReadoutPlacements = courseAPI.planNonstopCourse(benchNonstopStages.slice(0, 3), ['fade', 'cut-fit']);
  const benchReadoutStages = [0, 1, 2].map((index) => ({
    tempo: [
      { seconds: 0, bpm: 150 },
      { seconds: 4.8, bpm: 180 },
    ],
    headerBPM: 150,
    rank: index,
    noteHeads: { first: index * 10 + 1, last: index * 10 + 9 },
  }));
  define('player-engine.course.resolveNonstopTempo', {
    run: () => {
      courseAPI.resolveNonstopTempo(benchReadoutStages, benchReadoutPlacements);
      courseAPI.resolveNonstopTempo(benchReadoutStages, benchReadoutPlacements, { placement: 'lr2' });
    },
  });
  define('player-engine.course.nonstopBPMAt', {
    run: () => {
      courseAPI.nonstopBPMAt(benchStitchedMap.tempo, 3);
      courseAPI.nonstopBPMAt(benchStitchedMap.tempo, 30);
    },
  });
  define('player-engine.course.resolveNonstopStageRanks', {
    run: () => {
      courseAPI.resolveNonstopStageRanks(benchReadoutStages, benchReadoutPlacements);
      courseAPI.resolveNonstopStageRanks(benchReadoutStages, benchReadoutPlacements, { placement: 'lr2' });
    },
  });
  define('player-engine.replay.resolveNonstopReplayStages', {
    run: () => {
      replayAPI.resolveNonstopReplayStages(benchStitchedMap);
    },
  });
  define('player-engine.replay.resolveNonstopNoteStages', {
    revision: 2,
    run: (fixtures) => {
      const { chart, map } = largeCourse(fixtures);
      replayAPI.resolveNonstopNoteStages(chart, map, largeCourseReplay(fixtures).chart.notes);
    },
  });
  define('player-engine.replay.splitNonstopReplay', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.splitNonstopReplay(largeSplitInput(fixtures), { ruleset: 'lr2' });
    },
  });
  define('player-engine.course.prepareNonstopCourse', {
    revision: 2,
    run: (fixtures) => {
      prepareLargeCourse(fixtures);
    },
  });
  define('player-engine.course.resolveNonstopRun', {
    revision: 2,
    run: (fixtures) => {
      courseAPI.resolveNonstopRun(largeCourse(fixtures), largeCourseReplay(fixtures));
    },
  });
  define('player-engine.course.buildNonstopCourseReplay', {
    revision: 2,
    run: (fixtures) => {
      courseAPI.buildNonstopCourseReplay(
        { name: 'Nonstop', kind: 'nonstop', constraints: ['cn'], trophies: [], release: true },
        largeCourse(fixtures),
        largeCourseReplay(fixtures),
      );
    },
  });
  define('player-engine.course.planNonstopCourse', {
    run: () => {
      courseAPI.planNonstopCourse(benchNonstopStages, ['fade', 'cut-fit', 'blank1']);
      courseAPI.planNonstopCourse(benchNonstopStages, ['fade', 'cut-fit', 'blank1'], { placement: 'lr2' });
    },
  });
  define('player-engine.course.parseLR2CourseFile', {
    run: () => {
      courseAPI.parseLR2CourseFile(benchLR2Course);
    },
  });
  const benchN2XList = `<bmslist>${Array.from(
    { length: 16 },
    (_, index) =>
      `<bms><file>song${index}\\0${index % 4}_chart.n2s</file><condition><target_ex_score>1</target_ex_score></condition></bms>`,
  ).join('')}</bmslist>`;
  define('player-engine.course.parseN2XCourseFile', {
    run: () => {
      courseAPI.parseN2XCourseFile(benchN2XList, 'bench');
    },
  });
  const benchLR2Parsed = courseAPI.parseLR2CourseFile(benchLR2Course)[0]!;
  define('player-engine.course.countLR2UnplayedStages', {
    run: () => {
      courseAPI.countLR2UnplayedStages(benchLR2Parsed);
    },
  });
  const benchDraftStage = { md5: 'a'.repeat(32), keyMode: 7, title: 'Song' };
  const benchDraft = { kind: 'nonstop' as const, name: 'Bench', stages: [benchDraftStage, benchDraftStage] };
  const benchMadeCourse = courseAPI.finishCourseDraft(benchDraft)!;
  define('player-engine.course.createCourseDraft', {
    run: () => {
      courseAPI.createCourseDraft('nonstop', 'Bench');
    },
  });
  define('player-engine.course.appendCourseDraftStage', {
    run: () => {
      courseAPI.appendCourseDraftStage(benchDraft, benchDraftStage);
    },
  });
  define('player-engine.course.removeLastCourseDraftStage', {
    run: () => {
      courseAPI.removeLastCourseDraftStage(benchDraft);
    },
  });
  define('player-engine.course.buildLR2CourseHash', {
    run: () => {
      courseAPI.buildLR2CourseHash({
        kind: 'nonstop',
        stageMD5s: ['a'.repeat(32), 'b'.repeat(32)],
        connections: ['cut'],
      });
    },
  });
  define('player-engine.course.finishCourseDraft', {
    run: () => {
      courseAPI.finishCourseDraft(benchDraft, { defaultConnection: 'cut' });
    },
  });
  define('player-engine.course.stepLR2NonstopConnection', {
    run: () => {
      courseAPI.stepLR2NonstopConnection('fade', 1);
      courseAPI.stepLR2NonstopConnection('fade', -1);
    },
  });
  define('player-engine.course.withNonstopConnection', {
    run: () => {
      courseAPI.withNonstopConnection(benchMadeCourse, 0, 'blank1');
    },
  });
  define('player-engine.course.defaultCourseMakerConstraints', {
    run: () => {
      courseAPI.defaultCourseMakerConstraints('grade');
    },
  });
  define('player-engine.course.withCourseConstraints', {
    run: () => {
      courseAPI.withCourseConstraints(benchMadeCourse, ['grade', 'gauge_7k', 'no_speed']);
    },
  });
  define('player-engine.course.courseConstraintEnumName', {
    run: () => {
      courseAPI.courseConstraintEnumName('grade_mirror');
    },
  });
  define('player-engine.course.serializeBeatorajaCourseFile', {
    run: () => {
      courseAPI.serializeBeatorajaCourseFile([benchMadeCourse]);
    },
  });
  define('player-engine.course.serializeLR2CourseFile', {
    run: () => {
      courseAPI.serializeLR2CourseFile([benchMadeCourse]);
    },
  });
  define('player-engine.course.parseBeatorajaCourseData', {
    run: () => {
      courseAPI.parseBeatorajaCourseData(benchBeatorajaCourse);
    },
  });
  define('player-engine.course.parseBeatorajaCourseFile', {
    run: () => {
      courseAPI.parseBeatorajaCourseFile(JSON.stringify([benchBeatorajaCourse]));
    },
  });
  define('player-engine.course.parseBeatorajaRandomCourseData', {
    run: () => {
      courseAPI.parseBeatorajaRandomCourseData({
        name: 'R',
        stage: [{ sql: 'level = 12' }, {}],
        rconstraint: ['distinct'],
      });
    },
  });
  define('player-engine.course.parseBeatorajaCommandFolderFile', {
    run: () => {
      courseAPI.parseBeatorajaCommandFolderFile(
        JSON.stringify([{ name: 'Random', rcourse: [{ name: 'R', stage: [{ sql: 'level = 12' }, {}] }] }]),
      );
    },
  });
  const benchFilterSQL =
    "song.level BETWEEN 11 AND 12 AND song.mode IN (7, 14) AND title NOT LIKE '%HYPER%' ORDER BY level DESC LIMIT 50";
  const benchFilter = courseAPI.parseCourseChartFilter(benchFilterSQL);
  const benchCharts = Array.from({ length: 200 }, (_, index) => ({
    md5: index.toString(16).padStart(32, '0'),
    sha256: index.toString(16).padStart(64, '0'),
    title: `song ${index}`,
    level: index % 13,
    mode: index % 2 === 0 ? 7 : 14,
  }));
  define('player-engine.course.parseCourseChartFilter', {
    run: () => {
      courseAPI.parseCourseChartFilter(benchFilterSQL);
    },
  });
  define('player-engine.course.evaluateCourseChartFilter', {
    run: () => {
      if (benchFilter.ok)
        for (const chartEntry of benchCharts) courseAPI.evaluateCourseChartFilter(benchFilter.filter, chartEntry);
    },
  });
  define('player-engine.course.beatorajaClearType', {
    run: () => {
      courseAPI.beatorajaClearType('HARD');
    },
  });
  define('player-engine.course.createCourseChartScore', {
    run: () => {
      courseAPI.createCourseChartScore(
        { lamp: 'HARD', exScore: 2000, maxCombo: 800, missCount: 4, playCount: 3 },
        1200,
      );
    },
  });
  define('player-engine.course.selectCourseCharts', {
    run: () => {
      if (benchFilter.ok) courseAPI.selectCourseCharts(benchFilter.query, benchCharts, (chartEntry) => chartEntry);
    },
  });
  let benchSeed = 1;
  define('player-engine.course.drawRandomCourse', {
    run: () => {
      courseAPI.drawRandomCourse(
        {
          name: 'R',
          stages: [{ filter: 'level = 12' }, {}, { filter: 'level >= 10' }, {}],
          constraints: ['grade_mirror'],
          trophies: [],
          distinct: true,
        },
        benchCharts,
        () => {
          benchSeed = (benchSeed * 16807) % 2147483647;
          return (benchSeed - 1) / 2147483646;
        },
      );
    },
  });
  const benchMixSettings = { ...courseAPI.DEFAULT_LR2_RANDOM_MIX_SETTINGS, minLevel: 9, maxLevel: 3 };
  const benchMixCharts = Array.from({ length: 200 }, (_, index) => ({
    md5: index.toString(16).padStart(32, '0'),
    folder: `f${index % 80}`,
    keyMode: index % 10 === 0 ? 5 : 7,
    level: (index % 12) + 1,
    minBPM: 140 + (index % 7) * 5,
    maxBPM: 150 + (index % 7) * 5,
  }));
  define('player-engine.course.normalizeLR2RandomMixSettings', {
    run: () => {
      courseAPI.normalizeLR2RandomMixSettings({ maxBPM: 1234, minBPM: 155, stageCount: 'x' });
    },
  });
  define('player-engine.course.stepLR2RandomMixSetting', {
    run: () => {
      courseAPI.stepLR2RandomMixSetting(benchMixSettings, 'maxBPM', -1);
      courseAPI.stepLR2RandomMixSetting(benchMixSettings, 'stageCount', 1);
    },
  });
  define('player-engine.course.resolveLR2RandomMixSettings', {
    run: () => {
      courseAPI.resolveLR2RandomMixSettings(benchMixSettings);
    },
  });
  define('player-engine.course.drawLR2RandomMix', {
    run: () => {
      courseAPI.drawLR2RandomMix(
        { kind: 'nonstop', keyMode: 7, settings: { ...benchMixSettings, preferredLevel: 6, bpmRange: 20 } },
        benchMixCharts,
        () => {
          benchSeed = (benchSeed * 16807) % 2147483647;
          return (benchSeed - 1) / 2147483646;
        },
      );
    },
  });
  const benchConditions = {
    ...courseAPI.DEFAULT_RANDOM_MIX_CONDITIONS,
    keyModes: [5, 7],
    minLevel: 4,
    maxLevel: 10,
  };
  const benchMixPool = courseAPI.filterRandomMixCandidates(benchMixCharts, benchConditions);
  define('player-engine.course.normalizeRandomMixConditions', {
    run: () => {
      courseAPI.normalizeRandomMixConditions({
        keyModes: [14, 7, 'x'],
        by: 'difficulty',
        count: 'infinity',
      });
    },
  });
  define('player-engine.course.resolveRandomMixCount', {
    run: () => {
      courseAPI.resolveRandomMixCount('nonstop', 'infinity');
      courseAPI.resolveRandomMixCount('expert', 40);
    },
  });
  define('player-engine.course.isRandomMixKept', {
    run: () => {
      courseAPI.isRandomMixKept(5);
      courseAPI.isRandomMixKept('infinity');
    },
  });
  define('player-engine.course.matchesRandomMixConditions', {
    run: () => {
      for (const chart of benchMixCharts) courseAPI.matchesRandomMixConditions(chart, benchConditions);
    },
  });
  define('player-engine.course.filterRandomMixCandidates', {
    run: () => {
      courseAPI.filterRandomMixCandidates(benchMixCharts, benchConditions);
    },
  });
  define('player-engine.course.listRandomMixKeyModes', {
    run: () => {
      courseAPI.listRandomMixKeyModes(benchMixCharts);
    },
  });
  define('player-engine.course.drawRandomMixStage', {
    run: () => {
      courseAPI.drawRandomMixStage(
        benchMixPool,
        {
          settings: { ...benchMixSettings, preferredLevel: 6, bpmRange: 20 },
          bpmOf: (chart) => ({ min: chart.minBPM, max: chart.maxBPM }),
          first: benchMixPool[0]!,
          usedFolders: new Set(['f1', 'f2']),
        },
        () => {
          benchSeed = (benchSeed * 16807) % 2147483647;
          return (benchSeed - 1) / 2147483646;
        },
      );
    },
  });
  define('player-engine.course.hasRandomMixFirstStage', {
    run: () => {
      courseAPI.hasRandomMixFirstStage(benchMixPool, {
        settings: { ...benchMixSettings, bpmRange: 20, maxBPM: 160 },
        bpmOf: (chart) => ({ min: chart.minBPM, max: chart.maxBPM }),
      });
    },
  });
  define('player-engine.course.createRandomMixCourse', {
    run: () => {
      courseAPI.createRandomMixCourse(
        'nonstop',
        benchMixCharts.slice(0, 5).map((chart) => ({ md5: chart.md5, keyMode: chart.keyMode })),
      );
    },
  });
  define('player-engine.course.resolveTableModeKeys', {
    run: () => {
      courseAPI.resolveTableModeKeys('beat-7k');
    },
  });
  define('player-engine.course.parseTableHeaderCourses', {
    run: () => {
      courseAPI.parseTableHeaderCourses(benchTableHeader);
    },
  });
  const benchTablePageURL = 'https://example.com/table/table.html';
  const benchTablePage = `<html><head><meta charset="utf-8"><meta content="header.json" name="bmstable"></head></html>`;
  const benchTableHeaderText = JSON.stringify({ name: 'Bench table', ...benchTableHeader });
  // A stub instead of the network: benchmarks must not fetch.
  const benchTableFetch = async (url: string): Promise<string> =>
    url === benchTablePageURL ? benchTablePage : benchTableHeaderText;
  define('player-engine.course.resolveTableHeaderURL', {
    run: () => {
      courseAPI.resolveTableHeaderURL(benchTablePageURL, benchTablePage);
    },
  });
  define('player-engine.course.fetchTableHeaderCourses', {
    run: async () => {
      await courseAPI.fetchTableHeaderCourses(benchTablePageURL, benchTableFetch);
    },
  });
  define('player-engine.course.resolveCourseStages', {
    run: () => {
      courseAPI.resolveCourseStages(benchCourse, { bySHA256: () => 'chart', byMD5: () => 'chart' });
    },
  });
  define('player-engine.replay.checkReplayEligibility', {
    run: () => {
      replayAPI.checkReplayEligibility(BENCH_REPLAY);
      replayAPI.checkReplayEligibility(BENCH_COUPLE_REPLAY);
    },
  });
  define('player-engine.replay.verifyReplayChart', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.verifyReplayChart(largeReplay(fixtures), largePlayDocument(fixtures));
    },
  });
  define('player-engine.replay.resolveReplaySourceChannel', {
    run() {
      replayAPI.resolveReplaySourceChannel({ channel: '15', event: { channel: 'D1' } });
    },
  });
  define('player-engine.replay.serializeReplay', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.serializeReplay(largeReplay(fixtures));
    },
  });
  define('player-engine.replay.createReplayRecorder', {
    revision: 2,
    run: (fixtures) => {
      const recorder = replayAPI.createReplayRecorder({
        json: fixtures.largeBmsJSON,
        chart: preparedLargeChart(fixtures),
        play: { mode: 'manual', autoScratch: { p1: false, p2: false } },
      });
      recorder.recordInput('down', 0.5, { kind: 'key', device: 'keyboard', label: 'z' }, ['11']);
      recorder.discard();
    },
  });
  define('player-engine.replay.ReplayParseError', {
    run: () => {
      new replayAPI.ReplayParseError('bench');
    },
  });
  define('player-engine.replay.resolveReplayFilename', {
    run: () => {
      replayAPI.resolveReplayFilename(BENCH_REPLAY, new Date(0));
    },
  });
  define('player-engine.replay.resolveRulesetConfig', {
    revision: 2,
    run: (fixtures) => {
      const replay = largeReplay(fixtures);
      replayAPI.resolveRulesetConfig(replay, 'beatoraja');
      replayAPI.resolveRulesetConfig(replay, 'lr2', { selectedGauge: 'P-ATTACK' });
      replayAPI.resolveRulesetConfig(replay, 'lr2', { selectedGauge: 'G-ATTACK' });
      replayAPI.resolveRulesetConfig(replay, 'beatoraja', {
        gaugeAutoShift: 'BEST_CLEAR',
        bottomShiftableGauge: 'EASY',
      });
      replayAPI.resolveRulesetConfig(replay, 'beatoraja', {
        selectedGauge: 'DEATH',
        gaugeAutoShift: 'SURVIVAL_TO_GROOVE',
      });
    },
  });
  define('player-engine.replay.resolveLR2DefaultTotal', {
    run: () => {
      replayAPI.resolveLR2DefaultTotal(1200);
    },
  });
  define('player-engine.replay.resolveBeatorajaDefaultTotal', {
    run: () => {
      replayAPI.resolveBeatorajaDefaultTotal(1200);
    },
  });
  define('player-engine.replay.resolveDXGaugeUnit', {
    run: () => {
      replayAPI.resolveDXGaugeUnit(1200);
    },
  });
  define('player-engine.replay.resolveLR2HardDamageMultiplier', {
    run: () => {
      replayAPI.resolveLR2HardDamageMultiplier(300, 1200);
    },
  });
  define('player-engine.replay.resolveBeatorajaHardRecoverMultiplier', {
    run: () => {
      replayAPI.resolveBeatorajaHardRecoverMultiplier(300, 1200);
    },
  });
  define('player-engine.replay.parseReplay', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.parseReplay(largeReplayText(fixtures));
    },
  });
  define('player-engine.replay.simulateReplay', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.simulateReplay(largeReplay(fixtures), { ruleset: 'lr2' });
      replayAPI.simulateReplay(BENCH_COUPLE_REPLAY, { ruleset: 'lr2', player: 2 });
    },
  });
  define('player-engine.replay.resolveReplayJudgmentTimeline', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.resolveReplayJudgmentTimeline(largeReplay(fixtures), { ruleset: 'lr2' });
    },
  });
  define('player-engine.replay.resolveReplayGaugeHistories', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.resolveReplayGaugeHistories(largeReplay(fixtures), { ruleset: 'lr2' });
    },
  });
  define('player-engine.replay.simulateReplayRulesets', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.simulateReplayRulesets(largeReplay(fixtures));
    },
  });
  define('player-engine.replay.definesGauge', {
    run: () => {
      replayAPI.definesGauge('lr2', 'EX-HARD', false);
      replayAPI.definesGauge('dx', 'beatoraja:DEATH', false);
    },
  });
  define('player-engine.replay.findReplayNotSimulatedReason', {
    run: () => {
      replayAPI.findReplayNotSimulatedReason(BENCH_REPLAY, 'beatoraja');
      replayAPI.findReplayNotSimulatedReason(BENCH_COUPLE_REPLAY, 'dx', 2);
    },
  });
  define('player-engine.replay.rejudgeReplay', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.rejudgeReplay(largeReplay(fixtures), { ruleset: 'beatoraja' });
    },
  });
  define('player-engine.replay.rejudgeReplayRulesets', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.rejudgeReplayRulesets(largeReplay(fixtures), ['lr2', 'beatoraja', 'dx']);
    },
  });
  const benchCourseInfo: replayAPI.ReplayCourseInfo = {
    name: 'Dan',
    kind: 'grade',
    constraints: ['grade_mirror', 'gauge_lr2'],
    trophies: [{ name: 'gold', missRate: 5, scoreRate: 80 }],
  };
  const benchCourseLog = replayAPI.createCourseReplay({
    course: benchCourseInfo,
    stages: [
      { played: true, replay: BENCH_REPLAY },
      { played: true, replay: BENCH_REPLAY },
    ],
  });
  const gradeReplayOf = (replay: BeMusicReplay) => {
    const stage = { played: true as const, replay };
    return replayAPI.createCourseReplay({ course: benchCourseInfo, stages: [stage, stage] });
  };
  const largeGradeReplay = oncePerFixtures((fixtures) => gradeReplayOf(largeReplay(fixtures)));
  const createLargeNonstopReplay = (fixtures: BenchFixtures) =>
    replayAPI.createNonstopCourseReplay({
      course: { ...benchCourseInfo, kind: 'nonstop' },
      nonstop: { ...largeSplitInput(fixtures), connections: ['cut'], placement: 'intended', stitch: 0 },
    });
  const largeNonstopReplay = oncePerFixtures(createLargeNonstopReplay);
  const largeGradeReplayText = oncePerFixtures((fixtures) =>
    replayAPI.serializeCourseReplay(largeGradeReplay(fixtures)),
  );
  const benchStageResult = replayAPI.simulateReplay(BENCH_REPLAY, { ruleset: 'lr2' });
  const largeRunStageLog = oncePerFixtures((fixtures): BeMusicReplay => {
    const replay = largeReplay(fixtures);
    return { ...replay, results: { native: replayAPI.simulateReplay(replay, { ruleset: 'lr2' }) } };
  });
  const largeRunStages = ({ largeBmsJSON: chart }: BenchFixtures) => [
    { chart, chartPath: 'a.bms' },
    { chart, chartPath: 'b.bms' },
  ];
  define('player-engine.course.CourseRun', {
    revision: 2,
    run: (fixtures) => {
      const run = new courseAPI.CourseRun(benchCourse, largeRunStages(fixtures));
      run.nextStage();
      run.recordStage(largeRunStageLog(fixtures), { playSeconds: 200 });
      run.nextStage();
      run.buildReplay();
      run.recordStage(undefined, { practice: true, stageOutcome: benchStageResult });
      run.buildPracticeResult();
    },
  });
  define('player-engine.course.resolveGivenUpPlaySeconds', {
    revision: 2,
    run: (fixtures) => {
      courseAPI.resolveGivenUpPlaySeconds(largeReplay(fixtures));
      courseAPI.resolveGivenUpPlaySeconds({
        play: { ...BENCH_REPLAY.play, end: { reason: 'quit', timeUs: 4_000_000 } },
      });
    },
  });
  define('player-engine.replay.aggregateCourseResult', {
    run: () => {
      replayAPI.aggregateCourseResult(
        'lr2/0',
        benchCourseInfo,
        [benchStageResult, benchStageResult],
        [10, 10],
        'GROOVE',
      );
    },
  });
  define('player-engine.replay.createCourseReplay', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.createCourseReplay({
        course: benchCourseInfo,
        stages: [{ played: true, replay: largeReplay(fixtures) }],
      });
    },
  });
  define('player-engine.replay.createNonstopCourseReplay', {
    run: (fixtures) => {
      createLargeNonstopReplay(fixtures);
    },
  });
  define('player-engine.replay.listCourseStageReplays', {
    run: (fixtures) => {
      replayAPI.listCourseStageReplays(largeNonstopReplay(fixtures));
    },
  });
  define('player-engine.replay.listCoursePlays', {
    run: (fixtures) => {
      replayAPI.listCoursePlays(largeGradeReplay(fixtures));
      replayAPI.listCoursePlays(largeNonstopReplay(fixtures));
    },
  });
  define('player-engine.replay.countCourseStages', {
    run: (fixtures) => {
      replayAPI.countCourseStages(largeGradeReplay(fixtures));
      replayAPI.countCourseStages(largeNonstopReplay(fixtures));
    },
  });
  define('player-engine.replay.countNonstopStagesReached', {
    run: (fixtures) => {
      replayAPI.countNonstopStagesReached(largeSplitInput(fixtures));
    },
  });
  define('player-engine.replay.isReplayGivenUp', {
    run: () => {
      replayAPI.isReplayGivenUp(BENCH_REPLAY.play);
    },
  });
  define('player-engine.replay.extractCourseStage', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.extractCourseStage(largeGradeReplay(fixtures), 1);
    },
  });
  define('player-engine.replay.parseCourseReplay', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.parseCourseReplay(largeGradeReplayText(fixtures));
    },
  });
  define('player-engine.replay.listCourseReplayStageCharts', {
    run: () => {
      replayAPI.listCourseReplayStageCharts(benchCourseLog);
    },
  });
  const benchCourseReplayStage = replayAPI.listCourseReplayStageCharts(benchCourseLog)[0]!;
  define('player-engine.replay.matchesCourseReplayStageChart', {
    run: () => {
      replayAPI.matchesCourseReplayStageChart(benchCourseReplayStage, { sha256: 'a'.repeat(64), md5: 'b'.repeat(32) });
    },
  });
  define('player-engine.replay.resolveCourseReplayNativeResult', {
    run: () => {
      replayAPI.resolveCourseReplayNativeResult({ ...benchCourseLog, results: undefined });
    },
  });
  define('player-engine.replay.planCourseReplayPlayback', {
    run: () => {
      replayAPI.planCourseReplayPlayback(benchCourseLog);
    },
  });
  const benchLampScore = { total: 100, perfect: 90, great: 8, good: 2 };
  const benchRecordPlay = { lamp: 'HARD' as const, exScore: 1500, maxCombo: 400, missCount: 12 };
  const benchRecord = { lamp: 'EASY' as const, exScore: 1400, maxCombo: 500, missCount: 20, playCount: 3 };
  const benchRecordResult = {
    lamp: 'HARD' as const,
    cleared: true,
    maxCombo: 400,
    score: { total: 1000, perfect: 600, great: 300, good: 60, bad: 20, poor: 10, emptyPoor: 5, exScore: 1500 },
  };
  const benchRecordSummary = {
    ...benchRecordResult.score,
    gauge: {
      type: 'HARD' as const,
      current: 40,
      max: 100,
      clearThreshold: 0,
      initial: 100,
      effectiveTotal: 300,
      cleared: true,
    },
  };
  const benchRecordKind = { autoPlay: false, replay: false, course: false, tempo: 1 };
  define('player-engine.records.mergeBestRecord', {
    run: () => {
      recordsAPI.mergeBestRecord(benchRecord, benchRecordPlay);
    },
  });
  define('player-engine.records.mergeCourseStageRecord', {
    run: () => {
      recordsAPI.mergeCourseStageRecord(benchRecord, benchRecordPlay);
    },
  });
  define('player-engine.records.recordPlayFromResult', {
    run: () => {
      recordsAPI.recordPlayFromResult(benchRecordResult);
    },
  });
  define('player-engine.records.abortedRecordPlayFromResult', {
    run: () => {
      recordsAPI.abortedRecordPlayFromResult(benchRecordResult);
    },
  });
  define('player-engine.records.recordPlayFromSummary', {
    run: () => {
      recordsAPI.recordPlayFromSummary(benchRecordSummary, 400, 'lr2');
    },
  });
  define('player-engine.records.courseStageRecordPlayFromResult', {
    run: () => {
      recordsAPI.courseStageRecordPlayFromResult(benchRecordResult);
    },
  });
  define('player-engine.records.courseStageRecordPlayFromSummary', {
    run: () => {
      recordsAPI.courseStageRecordPlayFromSummary(benchRecordSummary, 400, 'lr2');
    },
  });
  define('player-engine.records.courseRunRecordPlay', {
    run: () => {
      recordsAPI.courseRunRecordPlay(benchRecordPlay);
    },
  });
  define('player-engine.records.resolveLR2ClearOptions', {
    run: () => {
      recordsAPI.resolveLR2ClearOptions(
        { play: { gauge: { p1: 'HARD' }, autoScratch: { p1: false, p2: false } } },
        'HARD',
      );
    },
  });
  const benchJudgments = Array.from({ length: 1000 }, (_, i) =>
    i % 100 === 99 ? ('POOR' as const) : ('PERFECT' as const),
  );
  define('player-engine.records.resolvePlayComboRuns', {
    run: () => {
      recordsAPI.resolvePlayComboRuns(benchJudgments);
    },
  });
  define('player-engine.records.addPlayToTotals', {
    run: () => {
      recordsAPI.addPlayToTotals(recordsAPI.EMPTY_PLAYER_TOTALS, { cleared: true, playSeconds: 120 });
    },
  });
  define('player-engine.records.playKeepsRecord', {
    run: () => {
      recordsAPI.playKeepsRecord(benchRecordKind);
    },
  });
  define('player-engine.records.courseStageKeepsRecord', {
    run: () => {
      recordsAPI.courseStageKeepsRecord(benchRecordKind);
    },
  });
  define('player-engine.records.chartProgramCopiesChart', {
    run: () => {
      recordsAPI.chartProgramCopiesChart({ version: 0, options: { notes: 'DBLCOPY' } }, '7');
    },
  });
  define('player-engine.records.isCourseRunAtAnotherTempo', {
    run: () => {
      recordsAPI.isCourseRunAtAnotherTempo(benchCourseLog);
    },
  });
  define('player-engine.records.isCourseRunAutoPlayed', {
    run: () => {
      recordsAPI.isCourseRunAutoPlayed(benchCourseLog);
    },
  });
  define('player-engine.records.courseRunKeepsRecord', {
    run: () => {
      recordsAPI.courseRunKeepsRecord(benchCourseLog);
    },
  });
  define('player-engine.records.resolveCourseRunAssistClass', {
    run: () => {
      recordsAPI.resolveCourseRunAssistClass(benchCourseLog);
    },
  });
  const benchAssistedReplay: BeMusicReplay = {
    ...BENCH_REPLAY,
    play: { ...BENCH_REPLAY.play, randomLane: { p1: 'H-RANDOM' }, autoScratch: { p1: true, p2: false } },
  };
  const benchAssistFindings = recordsAPI.classifyReplayAssists(benchAssistedReplay);
  const benchRecordPolicy = recordsAPI.resolveRecordPolicy(benchAssistFindings, 'beatoraja');
  define('player-engine.records.classifyReplayAssists', {
    run: () => {
      recordsAPI.classifyReplayAssists(benchAssistedReplay);
    },
  });
  define('player-engine.records.resolveAssistClass', {
    run: () => {
      recordsAPI.resolveAssistClass(benchAssistFindings);
    },
  });
  define('player-engine.records.resolveRecordPolicy', {
    run: () => {
      recordsAPI.resolveRecordPolicy(benchAssistFindings, 'lr2');
      recordsAPI.resolveRecordPolicy(benchAssistFindings, 'beatoraja');
    },
  });
  define('player-engine.records.resolveReplayRecordPolicy', {
    run: () => {
      recordsAPI.resolveReplayRecordPolicy(benchAssistedReplay);
    },
  });
  const benchPlannedPlay = {
    judgeRuleset: 'beatoraja' as const,
    randomLane: { p1: 'H-RANDOM' as const },
    autoScratch1P: true,
    options: { bpmGuide: true },
  };
  define('player-engine.records.classifyPlannedAssists', {
    run: () => {
      recordsAPI.classifyPlannedAssists(benchPlannedPlay);
    },
  });
  define('player-engine.records.resolvePlannedRecordPolicy', {
    run: () => {
      recordsAPI.resolvePlannedRecordPolicy(benchPlannedPlay);
    },
  });
  define('player-engine.records.applyRecordPolicyLamp', {
    run: () => {
      recordsAPI.applyRecordPolicyLamp('HARD', benchRecordPolicy);
    },
  });
  define('player-engine.records.isDanRank', {
    run: () => {
      recordsAPI.isDanRank('dan-7');
    },
  });
  define('player-engine.records.danRankOrder', {
    run: () => {
      recordsAPI.danRankOrder('insane-3');
    },
  });
  define('player-engine.records.higherDanRank', {
    run: () => {
      recordsAPI.higherDanRank('dan-7', 'insane-1');
    },
  });
  define('player-engine.records.resolveCourseDanRank', {
    run: () => {
      recordsAPI.resolveCourseDanRank('GENOCIDE 2018 発狂八段');
    },
  });
  define('player-engine.records.formatDanRank', {
    run: () => {
      recordsAPI.formatDanRank('insane-8');
    },
  });
  define('player-engine.records.resolveDanCourseKeyMode', {
    run: () => {
      recordsAPI.resolveDanCourseKeyMode(undefined, [7, 7, 7, 7]);
    },
  });
  define('player-engine.records.resolveCourseRunDanRank', {
    run: () => {
      recordsAPI.resolveCourseRunDanRank({ kind: 'grade', name: '七段', lamp: 'NORMAL' });
    },
  });
  define('player-engine.ruleset.resolveChartGaugeType', {
    run() {
      rulesetAPI.resolveChartGaugeType({ gameLevel: 'DANGER', extra: 'HARD' }, 'dx');
    },
  });
  define('player-engine.ruleset.gaugePercent', {
    run() {
      rulesetAPI.gaugePercent({ current: 100, max: 120 });
    },
  });
  define('player-engine.ruleset.gaugeBorderPercent', {
    run() {
      rulesetAPI.gaugeBorderPercent({ clearThreshold: 85, max: 120 });
    },
  });
  define('player-engine.ruleset.resolveGaugeClearPercent', {
    run() {
      rulesetAPI.resolveGaugeClearPercent('beatoraja', 'NORMAL', '7K');
    },
  });
  define('player-engine.ruleset.resolveGaugeBorders', {
    run() {
      rulesetAPI.resolveGaugeBorders('beatoraja', '9');
    },
  });
  define('player-engine.ruleset.isQualifiedOptionName', {
    run() {
      rulesetAPI.isQualifiedOptionName('S-RANDOM');
    },
  });
  define('player-engine.ruleset.splitOptionSource', {
    run() {
      rulesetAPI.splitOptionSource('beatoraja:S-RANDOM');
    },
  });
  define('player-engine.ruleset.optionValueName', {
    run() {
      rulesetAPI.optionValueName('lr2:S-RANDOM');
    },
  });
  define('player-engine.ruleset.resolveOptionSource', {
    run() {
      rulesetAPI.resolveOptionSource('S-RANDOM', 'beatoraja');
    },
  });
  define('player-engine.ruleset.qualifyOptionValue', {
    run() {
      rulesetAPI.qualifyOptionValue('lr2', 'CONVERGE');
    },
  });
  define('player-engine.ruleset.optionValueSources', {
    run() {
      rulesetAPI.optionValueSources('lr2:S-RANDOM');
    },
  });
  define('player-engine.ruleset.isKnownOptionSource', {
    run() {
      rulesetAPI.isKnownOptionSource('dx:CONVERGE');
    },
  });
  define('player-engine.applyChartPlayOptions', {
    run() {
      playerAPI.applyChartPlayOptions(
        { random1P: 'S-RANDOM', random2P: 'OFF', mineModifier: 'OFF' },
        { version: 0, options: { random: 'ALL+', addMine: true } },
        { doublePlay: true, hasScratch: true },
      );
    },
  });
  define('player-engine.arrangeChartPlayLanes', {
    run() {
      const notes = ['11', '12', '13', '14', '15', '16', '21', '22', '23', '24', '25', '26'].map((channel) => ({
        channel,
      }));
      playerAPI.arrangeChartPlayLanes([notes], 'ALL+', '10', () => 0.5);
    },
  });
  define('player-engine.resolveEffectiveChartPlayOptions', {
    run() {
      playerAPI.resolveEffectiveChartPlayOptions(
        { version: 0, options: { random: 'MIRROR', notes: 'DBLCOPY' } },
        { playVariant: '7', course: true },
      );
    },
  });
  define('player-engine.replay.resolveChartPlayProgram', {
    run() {
      replayAPI.resolveChartPlayProgram(
        { version: 0, options: { random: 'MIRROR' } },
        { notes: 'DBLCOPY' },
        { playVariant: '7', course: true },
      );
    },
  });
  define('player-engine.resolveChartNotesPlayVariant', {
    run() {
      playerAPI.resolveChartNotesPlayVariant('7', 'COPY');
    },
  });
  define('player-engine.resolveOpeningMeasureSeconds', {
    run() {
      playerAPI.resolveOpeningMeasureSeconds(SEEK_REBUILD_CHART, 'lr2');
    },
  });
  define('player-engine.ruleset.clampCustomJudgeRate', {
    run() {
      rulesetAPI.clampCustomJudgeRate('keyPerfectGreat', 10);
    },
  });
  define('player-engine.ruleset.isBmsonRecoveryDisabled', {
    run() {
      rulesetAPI.isBmsonRecoveryDisabled({ total: { value: 0, unit: 'percent' } }, 'spec');
    },
  });
  define('player-engine.ruleset.isCustomJudgeAssist', {
    run() {
      rulesetAPI.isCustomJudgeAssist(rulesetAPI.DEFAULT_BEATORAJA_CUSTOM_JUDGE);
    },
  });
  define('player-engine.ruleset.isClearLamp', {
    run: () => {
      rulesetAPI.isClearLamp('EX_HARD');
    },
  });
  define('player-engine.ruleset.clearLampRank', {
    run: () => {
      rulesetAPI.clearLampRank('FULL_COMBO');
    },
  });
  define('player-engine.ruleset.clearLampAtRank', {
    run: () => {
      rulesetAPI.clearLampAtRank(7);
    },
  });
  define('player-engine.ruleset.clearLampOrder', {
    run: () => {
      rulesetAPI.clearLampOrder('LIGHT_ASSIST_EASY');
    },
  });
  define('player-engine.ruleset.compareClearLamps', {
    run: () => {
      rulesetAPI.compareClearLamps('LIGHT_ASSIST_EASY', 'EASY');
    },
  });
  define('player-engine.ruleset.compareClearLampRanks', {
    run: () => {
      rulesetAPI.compareClearLampRanks(10, 3);
    },
  });
  define('player-engine.ruleset.betterClearLamp', {
    run: () => {
      rulesetAPI.betterClearLamp('HARD', 'FULL_COMBO');
    },
  });
  define('player-engine.ruleset.topClearLamp', {
    run: () => {
      rulesetAPI.topClearLamp('lr2');
    },
  });
  define('player-engine.ruleset.isFullCombo', {
    run: () => {
      rulesetAPI.isFullCombo(benchLampScore);
    },
  });
  define('player-engine.ruleset.reachesFullCombo', {
    run: () => {
      rulesetAPI.reachesFullCombo({ total: 1000, combo: 1000 });
    },
  });
  define('player-engine.ruleset.resolveClearLamp', {
    run: () => {
      rulesetAPI.resolveClearLamp({ ruleset: 'beatoraja', cleared: true, gauge: 'HARD', score: benchLampScore });
    },
  });
  define('player-engine.course.isCourseStageFailed', {
    run: () => {
      courseAPI.isCourseStageFailed('lr2', { final: 2 });
      courseAPI.isCourseStageFailed('beatoraja', { final: 1 });
    },
  });
  define('player-engine.course.courseGoesOnAfterGivingUp', {
    run: () => {
      const judge = { pgreat: 10, great: 2, good: 1 };
      courseAPI.courseGoesOnAfterGivingUp('lr2', { gauge: { final: 40 }, judge });
      courseAPI.courseGoesOnAfterGivingUp('beatoraja', { gauge: { final: 40 }, judge });
    },
  });
  define('player-engine.course.givenUpCourseStageShowsResult', {
    run: () => {
      const judge = { pgreat: 10, great: 2, good: 1 };
      courseAPI.givenUpCourseStageShowsResult('lr2', { gauge: {}, judge });
      courseAPI.givenUpCourseStageShowsResult('beatoraja', { gauge: {}, judge });
    },
  });
  define('player-engine.ruleset.resolveCourseClearLamp', {
    run: () => {
      rulesetAPI.resolveCourseClearLamp({
        ruleset: 'lr2',
        cleared: true,
        gauge: 'GRADE-HARD',
        gaugeType: 'HARD',
        noteCount: 1000,
        maxCombo: 400,
        judge: { great: 120, good: 12 },
      });
    },
  });
  define('player-engine.ruleset.resolveMissCount', {
    run: () => {
      rulesetAPI.resolveMissCount({ bad: 3, poor: 5, emptyPoor: 2 }, 10);
    },
  });
  define('player-engine.ruleset.resolvePlugoutScore', {
    run() {
      rulesetAPI.resolvePlugoutScore({ pgreat: 900, great: 80, good: 20 }, 1000);
    },
  });
  define('player-engine.ruleset.resolveGaugeEndOnFailure', {
    run() {
      rulesetAPI.resolveGaugeEndOnFailure('CONTINUE');
      rulesetAPI.resolveGaugeEndOnFailure('SURVIVAL_TO_GROOVE');
      rulesetAPI.resolveGaugeEndOnFailure('BEST_CLEAR');
      rulesetAPI.resolveGaugeEndOnFailure('SELECT_TO_UNDER');
    },
  });
  define('player-engine.ruleset.resolveGaugeShiftLadder', {
    run() {
      rulesetAPI.resolveGaugeShiftLadder('lr2');
      rulesetAPI.resolveGaugeShiftLadder('beatoraja', 'grade');
      rulesetAPI.resolveGaugeShiftLadder('lr2', 'expert');
    },
  });
  define('player-engine.ruleset.resolvePracticeGaugeTypes', {
    run() {
      rulesetAPI.resolvePracticeGaugeTypes('lr2');
      rulesetAPI.resolvePracticeGaugeTypes('beatoraja');
      rulesetAPI.resolvePracticeGaugeTypes('dx');
    },
  });
  define('player-engine.ruleset.resolveDefaultPracticeGauge', {
    run() {
      rulesetAPI.resolveDefaultPracticeGauge('lr2');
      rulesetAPI.resolveDefaultPracticeGauge('dx');
    },
  });
  define('player-engine.ruleset.isPracticeGaugeType', {
    run() {
      rulesetAPI.isPracticeGaugeType('HAZARD');
      rulesetAPI.isPracticeGaugeType('GROOVE', 'lr2');
      rulesetAPI.isPracticeGaugeType('HAZARD', 'dx');
    },
  });
  define('player-engine.ruleset.splitPracticeGaugePick', {
    run() {
      rulesetAPI.splitPracticeGaugePick('GROOVE');
      rulesetAPI.splitPracticeGaugePick('beatoraja:ASSIST-EASY');
      rulesetAPI.splitPracticeGaugePick('lr2:ASSIST-EASY');
    },
  });
  define('player-engine.ruleset.isPracticeGaugePick', {
    run() {
      rulesetAPI.isPracticeGaugePick('beatoraja:ASSIST-EASY', 'lr2');
      rulesetAPI.isPracticeGaugePick('ASSIST-EASY', 'lr2');
      rulesetAPI.isPracticeGaugePick('HARD');
    },
  });
  define('player-engine.ruleset.qualifyPracticeGaugePick', {
    run() {
      rulesetAPI.qualifyPracticeGaugePick('beatoraja', 'ASSIST-EASY');
      rulesetAPI.qualifyPracticeGaugePick('lr2', 'G-ATTACK');
    },
  });
  define('player-engine.ruleset.practiceReadsJudgeRank', {
    run() {
      rulesetAPI.practiceReadsJudgeRank('lr2');
      rulesetAPI.practiceReadsJudgeRank('dx');
    },
  });
  define('player-engine.ruleset.practiceReadsTotal', {
    run() {
      rulesetAPI.practiceReadsTotal('lr2');
      rulesetAPI.practiceReadsTotal('dx');
    },
  });
  define('player-engine.ruleset.resolveGaugeTypes', {
    run: () => {
      rulesetAPI.resolveGaugeTypes('beatoraja');
    },
  });
  define('player-engine.ruleset.splitGaugePick', {
    run() {
      rulesetAPI.splitGaugePick('lr2:HARD');
    },
  });
  define('player-engine.ruleset.isGaugePick', {
    run() {
      rulesetAPI.isGaugePick('beatoraja:EX-HARD');
    },
  });
  define('player-engine.ruleset.describeGauge', {
    run() {
      rulesetAPI.describeGauge('COURSE-HARD');
    },
  });
  define('player-engine.ruleset.gaugePickType', {
    run() {
      rulesetAPI.gaugePickType('lr2:HARD');
    },
  });
  define('player-engine.ruleset.resolveGaugePickSource', {
    run() {
      rulesetAPI.resolveGaugePickSource('HARD', 'beatoraja');
    },
  });
  define('player-engine.ruleset.qualifyGaugePick', {
    run() {
      rulesetAPI.qualifyGaugePick('lr2', 'HARD');
    },
  });
  define('player-engine.ruleset.isGaugeType', {
    run: () => {
      rulesetAPI.isGaugeType('DEATH');
    },
  });
  define('player-engine.ruleset.createEmptyScore', {
    run: () => {
      rulesetAPI.createEmptyScore(1000);
    },
  });
  define('player-engine.ruleset.computeScoreRate', {
    run: () => {
      rulesetAPI.computeScoreRate({ total: 1000, exScore: 1650 });
    },
  });
  define('player-engine.ruleset.resolveDXRankIndexFromScore', {
    run: () => {
      rulesetAPI.resolveDXRankIndexFromScore({ total: 1000, exScore: 1650 });
    },
  });
  define('player-engine.ruleset.resolveNextDXRank', {
    run: () => {
      rulesetAPI.resolveNextDXRank(1650, 1000);
    },
  });
  define('player-engine.ruleset.resolveDXRankLabel', {
    run: () => {
      rulesetAPI.resolveDXRankLabel(1650, 1000);
    },
  });
  define('player-engine.ruleset.resolveLR2MoneyScore', {
    run: () => {
      rulesetAPI.resolveLR2MoneyScore({ total: 1000, perfect: 700, great: 250, good: 30 });
    },
  });
  define('player-engine.ruleset.countJudgedNotes', {
    run: () => {
      rulesetAPI.countJudgedNotes({ perfect: 900, great: 80, good: 10, bad: 3, poor: 5, minePoor: 1 });
    },
  });
  define('player-engine.ruleset.countJudgmentTotals', {
    run: () => {
      rulesetAPI.countJudgmentTotals({ perfect: 900, great: 80, good: 10, bad: 3, poor: 5, emptyPoor: 4, minePoor: 1 });
    },
  });
  define('player-engine.ruleset.resolveResultJudgments', {
    run: () => {
      rulesetAPI.resolveResultJudgments({ score: { poor: 9, emptyPoor: 4 }, judgedPoor: 5 });
    },
  });
  define('player-engine.ruleset.poorCountsEmptyPoors', {
    run: () => {
      rulesetAPI.poorCountsEmptyPoors('lr2');
    },
  });
  define('player-engine.ruleset.resolveDisplayedPoor', {
    run: () => {
      rulesetAPI.resolveDisplayedPoor({ poor: 5, emptyPoor: 2 }, true);
    },
  });
  define('player-engine.replay.resolveCourseLamp', {
    run: () => {
      replayAPI.resolveCourseLamp('beatoraja', benchStageResult, 'GROOVE');
    },
  });
  define('player-engine.replay.resolveCoursePlayedRuleset', {
    run: () => {
      replayAPI.resolveCoursePlayedRuleset(benchCourseLog);
    },
  });
  define('player-engine.replay.resolveRulesetResultLamp', {
    run: () => {
      replayAPI.resolveRulesetResultLamp(benchStageResult, 'lr2');
    },
  });
  define('player-engine.replay.countResultJudgedNotes', {
    run: () => {
      replayAPI.countResultJudgedNotes(benchStageResult);
    },
  });
  define('player-engine.replay.resolveRulesetResultMissCount', {
    run: () => {
      replayAPI.resolveRulesetResultMissCount(benchStageResult);
    },
  });
  define('player-engine.replay.resolveCourseReplayFilename', {
    run: () => {
      replayAPI.resolveCourseReplayFilename(benchCourseLog);
    },
  });
  define('player-engine.replay.resolveCourseStageStartGauge', {
    run: () => {
      replayAPI.resolveCourseStageStartGauge(
        'lr2',
        { kind: 'grade', carryIn: { gauge: 64, combo: 0, maxCombo: 0 } },
        'GROOVE',
      );
    },
  });
  define('player-engine.replay.resolveCourseTrophy', {
    run: () => {
      replayAPI.resolveCourseTrophy(benchCourseInfo.trophies, { missCount: 4, exScore: 170, noteCount: 100 });
    },
  });
  define('player-engine.replay.serializeCourseReplay', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.serializeCourseReplay(largeGradeReplay(fixtures));
    },
  });
  define('player-engine.replay.simulateCourseReplay', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.simulateCourseReplay(largeGradeReplay(fixtures), { ruleset: 'lr2' });
    },
  });
  define('player-engine.replay.findCourseReplayNotSimulatedReason', {
    run: () => {
      replayAPI.findCourseReplayNotSimulatedReason(benchCourseLog, 'beatoraja');
    },
  });
  define('player-engine.replay.rejudgeCourseReplay', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.rejudgeCourseReplay(largeGradeReplay(fixtures), { ruleset: 'beatoraja' });
    },
  });
  const benchKeyedCourseLog = replayAPI.createCourseReplay({
    course: benchCourseInfo,
    stages: [
      {
        played: true,
        replay: {
          ...BENCH_REPLAY,
          chart: {
            ...BENCH_REPLAY.chart,
            chartFingerprint: 'bmfp0:bench-stage-1',
            playFingerprint: 'bmfp0:bench-stage-1',
          },
          play: { ...BENCH_REPLAY.play, course: { kind: 'grade' } },
        },
      },
      {
        played: false,
        facts: {
          sourceFormat: 'bms',
          laneMode: '7 KEY SP',
          lnMode: 1,
          judgeRank: {},
          notes: { normal: 64, long: { 1: 0, 2: 0, 3: 0, 4: 0 } },
        },
        chartFingerprint: 'bmfp0:bench-stage-2',
      },
    ],
  });
  define('player-engine.course.resolveCourseLongNoteOverride', {
    run: () => {
      courseAPI.resolveCourseLongNoteOverride(['grade_mirror', 'ln'], 'FORCE_CN');
    },
  });
  define('player-engine.lanes.isLongNoteOverride', {
    run: () => {
      lanesAPI.isLongNoteOverride('FORCE_HCN');
    },
  });
  define('player-engine.lanes.resolveOverriddenLongNoteMode', {
    run: () => {
      lanesAPI.resolveOverriddenLongNoteMode('FORCE_CN', 4);
    },
  });
  define('player-engine.lanes.resolvePlayedLongNoteOverride', {
    run: () => {
      lanesAPI.resolvePlayedLongNoteOverride({ longNoteOverride: 'FORCE_CN', replay: BENCH_REPLAY });
    },
  });
  define('player-engine.replay.resolveReplayNoteStatistics', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.resolveReplayNoteStatistics(largeReplay(fixtures));
    },
  });
  define('player-engine.replay.createCourseFingerprintDocument', {
    run: () => {
      replayAPI.createCourseFingerprintDocument({
        kind: 'nonstop',
        constraints: [],
        stageChartFingerprints: ['bmfp0:a', 'bmfp0:b', 'bmfp0:c'],
        nonstop: { connections: ['cut'], placement: 'intended' },
      });
    },
  });
  const optionState = { judgeTimingMs: 2, judgeTimingAutoAdjust: 'BEATORAJA', displayAreaInfo: 'ON' };
  const optionChanges = [{ timeUs: 1_000_000, values: { judgeTimingMs: 3 } }];
  define('player-engine.replay.parseReplayOptionState', {
    run: () => {
      replayAPI.parseReplayOptionState(optionState);
    },
  });
  define('player-engine.replay.parseReplayOptionChanges', {
    run: () => {
      replayAPI.parseReplayOptionChanges(optionChanges);
    },
  });
  define('player-engine.replay.resolveReplayOptionsAt', {
    run: () => {
      replayAPI.resolveReplayOptionsAt(optionState, optionChanges, 2_000_000);
    },
  });
  define('player-engine.replay.selectReplayOptions', {
    run: () => {
      replayAPI.selectReplayOptions({ ...optionState, gauge1P: 'HARD', random1P: 'MIRROR' });
    },
  });
  define('player-engine.replay.diffReplayOptions', {
    run: () => {
      replayAPI.diffReplayOptions(optionState, { ...optionState, judgeTimingMs: 3 });
    },
  });
  const benchView = {
    hiSpeed: 2,
    hsFix: 'MAXBPM' as const,
    covers: [{ side: '1P' as const, sudden: 0.2, hidden: 0, lift: 0.1 }],
  };
  const benchViewChanges = [
    { timeUs: 1_000_000, hiSpeed: 2.5 },
    { timeUs: 2_000_000, covers: [{ side: '1P' as const, sudden: 0.3, hidden: 0, lift: 0.1 }] },
  ];
  const benchTempoChanges = [
    { timeUs: 1_000_000, tempo: 1.25 },
    { timeUs: 2_000_000, tempo: 1 },
  ];
  define('player-engine.replay.resolveReplayViewAt', {
    run: () => {
      replayAPI.resolveReplayViewAt(benchView, benchViewChanges, 1_500_000);
    },
  });
  define('player-engine.replay.resolveReplayTempoAt', {
    run: () => {
      replayAPI.resolveReplayTempoAt(1, benchTempoChanges, 1_500_000);
    },
  });
  define('player-engine.replay.resolvePlayedTempo', {
    run: () => {
      replayAPI.resolvePlayedTempo(BENCH_REPLAY);
    },
  });
  define('player-engine.replay.chartToPlaySeconds', {
    run: () => {
      replayAPI.chartToPlaySeconds(90, { tempo: 0.8, changes: benchTempoChanges });
    },
  });
  define('player-engine.replay.resolvePlayTime', {
    run: () => {
      replayAPI.resolvePlayTime(30, 90, { tempo: 0.8, changes: benchTempoChanges });
    },
  });
  define('player-engine.replay.playedAtAnotherTempo', {
    run: () => {
      replayAPI.playedAtAnotherTempo({ tempoChanges: benchTempoChanges });
    },
  });
  define('player-engine.replay.resolveReplayView', {
    run: () => {
      replayAPI.resolveReplayView(benchView, { hiSpeed: 1 }, replayAPI.DEFAULT_REPLAY_PLAYBACK_OPTIONS);
    },
  });
  define('player-engine.replay.resolveReplayHiSpeed', {
    run: () => {
      replayAPI.resolveReplayHiSpeed(
        { ...benchView, hiSpeedScale: 'beatoraja', visibleMs: 400 },
        'be-music',
        (ms) => 1000 / ms,
      );
    },
  });
  define('player-engine.replay.roundReplayView', {
    run: () => {
      replayAPI.roundReplayView({ ...benchView, hiSpeed: 2.5000000000000004 });
    },
  });
  define('player-engine.replay.diffReplayView', {
    run: () => {
      replayAPI.diffReplayView(benchView, { ...benchView, hiSpeed: 2.5 });
    },
  });
  define('player-engine.replay.createReplayViewCoalescer', {
    run: () => {
      const coalescer = replayAPI.createReplayViewCoalescer(benchView);
      coalescer.observe({ ...benchView, hiSpeed: 2.5 }, 0);
    },
  });
  define('player-engine.replay.parseReplayInputSources', {
    run: () => {
      replayAPI.parseReplayInputSources([
        { id: 0, kind: 'key', device: 'keyboard', label: 'shift-left' },
        { id: 1, kind: 'turntable', device: 'controller', label: 'tt', direction: 'up' },
      ]);
    },
  });
  define('player-engine.replay.parseReplayAnalogScratch', {
    run: () => {
      replayAPI.parseReplayAnalogScratch({ algorithm: 'be-music/1', thresholdTicks: 2, stopMs: 100 });
    },
  });
  const benchConditionalBlocks = [{ timeUs: 2_000_000, defaultBranch: 1, branch: 0 }];
  const benchConditionalNote = { channel: '11', timeUs: 2_500_000, conditional: { block: 0, branch: 0 } };
  define('player-engine.replay.resolveReplayConditionalBranch', {
    run: () => {
      replayAPI.resolveReplayConditionalBranch(benchConditionalBlocks[0]!, '21');
    },
  });
  define('player-engine.replay.isReplayNotePlayed', {
    run: () => {
      replayAPI.isReplayNotePlayed(benchConditionalNote, benchConditionalBlocks);
    },
  });
  define('player-engine.replay.resolveReplayNotesEndUs', {
    revision: 2,
    run: (fixtures) => {
      replayAPI.resolveReplayNotesEndUs(largeReplay(fixtures).chart);
    },
  });
  define('player-engine.replay.resolveReplayArrangedNotes', {
    run: () => {
      replayAPI.resolveReplayArrangedNotes({ notes: [] });
    },
  });
  define('player-engine.replay.resolveReplayNativeResult', {
    run: () => {
      replayAPI.resolveReplayNativeResult({ ...BENCH_REPLAY, results: undefined });
    },
  });
  define('player-engine.replay.countReplayNotes', {
    run: () => {
      replayAPI.countReplayNotes(BENCH_REPLAY.chart);
    },
  });
  define('player-engine.replay.createReplayRules', {
    run: () => {
      replayAPI.createReplayRules('beatoraja');
    },
  });
  define('player-engine.replay.resolveReplayGaugePick', {
    run: () => {
      replayAPI.resolveReplayGaugePick(BENCH_REPLAY.play, 2);
    },
  });
  define('player-engine.replay.isReplayDefaultNote', {
    run: () => {
      replayAPI.isReplayDefaultNote(benchConditionalNote, benchConditionalBlocks);
    },
  });
  define('player-engine.replay.parseReplayViewState', {
    run: () => {
      replayAPI.parseReplayViewState(benchView, 'worker-play.view');
    },
  });
  define('player-engine.replay.parseReplayViewChanges', {
    run: () => {
      replayAPI.parseReplayViewChanges(benchViewChanges, 'worker-play.viewChanges');
    },
  });
  define('player-engine.replay.parseReplayTempoChanges', {
    run: () => {
      replayAPI.parseReplayTempoChanges(benchTempoChanges, 'worker-play.tempoChanges');
    },
  });
  define('player-engine.replay.computeCourseFingerprint', {
    run: () => {
      replayAPI.computeCourseFingerprint({
        kind: 'grade',
        constraints: ['grade_mirror', 'gauge_lr2'],
        stageChartFingerprints: ['bmfp0:a', 'bmfp0:b', 'bmfp0:c', 'bmfp0:d'],
      });
    },
  });
  define('player-engine.replay.resolveCourseStageChartFingerprints', {
    run: () => {
      replayAPI.resolveCourseStageChartFingerprints(benchKeyedCourseLog);
    },
  });
  define('player-engine.replay.computeCourseReplayFingerprint', {
    run: () => {
      replayAPI.computeCourseReplayFingerprint(benchKeyedCourseLog);
    },
  });
  define('player-engine.replay.checkCourseReplayEligibility', {
    run: () => {
      replayAPI.checkCourseReplayEligibility(benchKeyedCourseLog);
    },
  });
  define('player-engine.ruleset.resolveJudgeWindowsMs', {
    run: (fixtures) => {
      rulesetAPI.resolveJudgeWindowsMs(fixtures.sampleBmsJSON, 250);
    },
  });
  define('player-engine.ruleset.resolveJudgeRankPercent', {
    run: () => {
      rulesetAPI.resolveJudgeRankPercent({ rank: { value: 1, unit: 'index' }, defExRank: 120 });
    },
  });
  define('player-engine.ruleset.isRulesetId', {
    run: () => {
      rulesetAPI.isRulesetId('beatoraja');
      rulesetAPI.isRulesetId('popn');
    },
  });
  registerSignalsCases(define);
  registerLanesCases(define);
  registerDisplayCases(define);
}

/** `@be-music/player-engine/signals`: the buses and state signals a host's runtimes exchange with a play. */
function registerSignalsCases(define: DefineBenchmarkCase): void {
  define('player-engine.signals.createPlayerInputSignalBus', {
    run: () => {
      const bus = signalsAPI.createPlayerInputSignalBus();
      bus.pushCommand({ kind: 'lane-input', tokens: ['KeyZ'] });
      bus.pushCommand({ kind: 'high-speed', action: 'increase' });
      bus.drainCommands();
    },
  });
  define('player-engine.signals.createPlayerUISignalBus', {
    run: () => {
      const bus = signalsAPI.createPlayerUISignalBus(BENCH_UI_FRAME);
      bus.publishFrame({ ...BENCH_UI_FRAME, currentBeat: 4, currentSeconds: 2 });
      bus.pushCommand({ kind: 'flash-lane', channel: '11' });
      bus.drainCommands();
    },
  });
  define('player-engine.signals.createPlayerStateSignals', {
    run: () => {
      const signals = signalsAPI.createPlayerStateSignals(2);
      signals.publishJudgeCombo('PERFECT', 1, '11', 0, 3);
      signals.publishJudgeCombo('GREAT', 2, '12', 1, -8);
      signals.drainPendingJudgeCombos();
    },
  });
  define('player-engine.signals.resolveHighSpeedControlActionFromLaneChannels', {
    run: () => {
      signalsAPI.resolveHighSpeedControlActionFromLaneChannels(['12', '14']);
    },
  });
  define('player-engine.signals.resolveHighSpeedMultiplier', {
    run: () => {
      signalsAPI.resolveHighSpeedMultiplier(3.25);
    },
  });
  define('player-engine.signals.applyHighSpeedControlAction', {
    run: () => {
      signalsAPI.applyHighSpeedControlAction(2, 'increase');
    },
  });
}

/** `@be-music/player-engine/lanes`: lane layout, key bindings and FREE ZONE input. */
function registerLanesCases(define: DefineBenchmarkCase): void {
  define('player-engine.lanes.resolveKeyChannel', {
    run: () => {
      lanesAPI.resolveKeyChannel({ code: 'KeyS' }, BENCH_7KEY_CHANNELS);
    },
  });
  define('player-engine.lanes.resolveSideKeySlot', {
    run: () => {
      lanesAPI.resolveSideKeySlot('25', '14');
    },
  });
  define('player-engine.lanes.resolveLR2LaneIndex', {
    run: () => {
      lanesAPI.resolveLR2LaneIndex('26', '14');
    },
  });
  define('player-engine.lanes.resolveSideRelativeLaneIndex', {
    run: () => {
      lanesAPI.resolveSideRelativeLaneIndex('23', '14');
    },
  });
  define('player-engine.lanes.isScratch', {
    run: () => {
      lanesAPI.isScratch('16');
      lanesAPI.isScratch('11');
    },
  });
  define('player-engine.lanes.resolveWheelLaneDirection', {
    run: () => {
      lanesAPI.resolveWheelLaneDirection('1P', '24');
    },
  });
  define('player-engine.lanes.laneKeyLabel', {
    run: () => {
      lanesAPI.laneKeyLabel('shift-left');
    },
  });
  const benchScratchBindings = lanesAPI.createLaneBindings(['11', '16', '21', '26'], {
    platform: 'linux',
    playVariant: '14',
  });
  const benchScratchSpins = lanesAPI.createScratchSpinByToken(benchScratchBindings);
  define('player-engine.lanes.createScratchSpinByToken', {
    run: () => {
      lanesAPI.createScratchSpinByToken(benchScratchBindings);
    },
  });
  define('player-engine.lanes.resolveScratchSpin', {
    run: () => {
      lanesAPI.resolveScratchSpin(['ctrl-left', 'ctrl'], benchScratchSpins);
      lanesAPI.resolveScratchSpin(['z'], benchScratchSpins);
    },
  });
  const benchShiftSource = { kind: 'key', device: 'keyboard', label: 'shift-left' } as const;
  const benchCtrlSource = { kind: 'key', device: 'keyboard', label: 'ctrl-left' } as const;
  const benchTouchSource = { kind: 'button', device: 'touch', label: 'shift-left' } as const;
  define('player-engine.lanes.createInputSourceTable', {
    run: () => {
      const table = lanesAPI.createInputSourceTable();
      table.idOf(benchShiftSource);
      table.idOf(benchCtrlSource);
      table.idOf(benchShiftSource);
      table.list();
    },
  });
  define('player-engine.lanes.endsBackSpinScratch', {
    run: () => {
      lanesAPI.endsBackSpinScratch(benchShiftSource, benchCtrlSource);
      lanesAPI.endsBackSpinScratch(benchTouchSource, benchTouchSource);
    },
  });
  define('player-engine.lanes.hasScratchCounterpart', {
    run: () => {
      lanesAPI.hasScratchCounterpart(benchShiftSource);
      lanesAPI.hasScratchCounterpart(benchTouchSource);
    },
  });
  define('player-engine.lanes.inputSourceKey', {
    run: () => {
      lanesAPI.inputSourceKey(benchShiftSource);
    },
  });
  define('player-engine.lanes.isSameInputSource', {
    run: () => {
      lanesAPI.isSameInputSource(benchShiftSource, benchCtrlSource);
      lanesAPI.isSameInputSource(undefined, benchShiftSource);
    },
  });
  define('player-engine.lanes.keyboardInputSource', {
    run: () => {
      lanesAPI.keyboardInputSource(['shift-left', 'shift']);
      lanesAPI.keyboardInputSource([]);
    },
  });
  define('player-engine.lanes.releasesScratchHold', {
    run: () => {
      lanesAPI.releasesScratchHold(benchShiftSource, benchCtrlSource);
      lanesAPI.releasesScratchHold(benchShiftSource, undefined);
    },
  });
  define('player-engine.lanes.isScratchSpin', {
    run: () => {
      lanesAPI.isScratchSpin('ccw');
      lanesAPI.isScratchSpin('left');
    },
  });
  define('player-engine.lanes.clampHRandomThresholdBPM', {
    run: () => {
      lanesAPI.clampHRandomThresholdBPM(120);
    },
  });
  define('player-engine.lanes.randomizeHRandomNotes', {
    revision: 2,
    run: (fixtures) => {
      lanesAPI.randomizeHRandomNotes(largeLaneNotes(fixtures), BENCH_KEY_LANES, { random: () => 0.5 });
    },
  });
  define('player-engine.lanes.randomizeLR2ScatterNotes', {
    revision: 2,
    run(fixtures) {
      lanesAPI.randomizeLR2ScatterNotes(largeLaneNotes(fixtures), BENCH_KEY_LANES, { random: () => 0.5 });
      // The nine-key destination outside the playfield.
      for (const correctedNineKey of [false, true]) {
        lanesAPI.randomizeLR2ScatterNotes(
          [
            { channel: '22', timeMs: 100 },
            { channel: '25', timeMs: 200 },
          ],
          ['11', '12', '13', '14', '15', '22', '23', '24', '25'],
          { random: () => 0.999, correctedNineKey },
        );
      }
    },
  });
  define('player-engine.lanes.randomizeLR2ConvergeNotes', {
    revision: 2,
    run: (fixtures) => {
      lanesAPI.randomizeLR2ConvergeNotes(largeLaneNotes(fixtures), BENCH_KEY_LANES, {
        target: '16',
        scratch: '16',
        random: () => 0.5,
      });
    },
  });
  define('player-engine.lanes.randomizeAllScratchNotes', {
    revision: 2,
    run: (fixtures) => {
      lanesAPI.randomizeAllScratchNotes(largeLaneNotes(fixtures), [...BENCH_KEY_LANES, '16'], {
        scratchLanes: ['16'],
        random: () => 0.5,
      });
    },
  });
  define('player-engine.lanes.randomizePMSConvergeNotes', {
    revision: 2,
    run: (fixtures) => {
      lanesAPI.randomizePMSConvergeNotes(largeLaneNotes(fixtures), BENCH_PMS_LANES, { random: () => 0.5 });
    },
  });
  define('player-engine.lanes.randomizePMSPlayableLanes', {
    revision: 2,
    run: (fixtures) => {
      lanesAPI.randomizePMSPlayableLanes(largeLaneNotes(fixtures), BENCH_PMS_LANES, () => 0.5);
    },
  });
  define('player-engine.lanes.randomizePMSPlayableNotes', {
    revision: 2,
    run: (fixtures) => {
      lanesAPI.randomizePMSPlayableNotes(largeLaneNotes(fixtures), BENCH_PMS_LANES, { random: () => 0.5 });
    },
  });
  define('player-engine.lanes.createBeatorajaLaneRandom', {
    run: () => {
      lanesAPI.createBeatorajaLaneRandom('9223372036854775807').nextInt!(26);
    },
  });
  define('player-engine.lanes.parseLaneRandomSeed', {
    run: () => {
      lanesAPI.parseLaneRandomSeed('9223372036854775807');
    },
  });
  define('player-engine.lanes.drawLaneRandomIndex', {
    run: () => {
      lanesAPI.drawLaneRandomIndex(9, () => 0.5);
    },
  });
  const judgeTimingCorrection = displayAPI.createBeatorajaJudgeTimingCorrection();
  define('player-engine.display.adjustBeatorajaJudgeTiming', {
    revision: 2,
    run() {
      displayAPI.adjustBeatorajaJudgeTiming(0, judgeTimingCorrection, 'GREAT', 45);
    },
  });
  define('player-engine.display.createBeatorajaJudgeTimingCorrection', {
    run() {
      displayAPI.createBeatorajaJudgeTimingCorrection();
    },
  });
  define('player-engine.display.resolveJudgeTimingAutoAdjust', {
    run() {
      displayAPI.resolveJudgeTimingAutoAdjust('BEATORAJA');
    },
  });
  define('player-engine.display.isLR2JudgeTimingAutoAdjust', {
    run() {
      displayAPI.isLR2JudgeTimingAutoAdjust('LR2-SILENT');
    },
  });
  define('player-engine.lanes.clampScrollSection', {
    run: () => {
      lanesAPI.clampScrollSection(4);
    },
  });
  define('player-engine.lanes.clampScrollRate', {
    run: () => {
      lanesAPI.clampScrollRate(0.5);
    },
  });
  define('player-engine.lanes.clampExtraNoteDepth', {
    run() {
      lanesAPI.clampExtraNoteDepth(4);
    },
  });
  define('player-engine.lanes.clampLongNoteRate', {
    run() {
      lanesAPI.clampLongNoteRate(0.5);
    },
  });
  define('player-engine.lanes.addLongNotes', {
    revision: 2,
    run(fixtures) {
      const resolved = resolveChart(fixtures.largeBmsJSON);
      const prepared = playerAPI.preparePlaybackChart(resolved);
      lanesAPI.addLongNotes(resolved, prepared.notes, 'ADD_LN', { random: () => 0 });
    },
  });
  define('player-engine.lanes.prepareMineModifier', {
    revision: 2,
    run: (fixtures) => {
      lanesAPI.prepareMineModifier(resolveChart(fixtures.largeBmsJSON), 'ADD_RANDOM', { random: () => 0.95 });
    },
  });
  // The arrangements move the notes among the lanes given, so a call can start from the last one's result.
  const arrangedNotes = Array.from({ length: 2000 }, (_, index) => ({
    channel: BENCH_KEY_LANES[index % 7]!,
    seconds: index / 8,
  }));
  define('player-engine.lanes.applyRandomMode', {
    revision: 2,
    run: () => {
      const options = { ruleset: 'lr2', playVariant: '7' } as const;
      lanesAPI.applyRandomMode(arrangedNotes, BENCH_KEY_LANES, 'S-RANDOM', () => 0.5, options);
    },
  });
  const battleLanes2P = BENCH_KEY_LANES.map((channel) => `2${channel[1]}`);
  const battleNotes = Array.from({ length: 2000 }, (_, index) => ({
    channel: [...BENCH_KEY_LANES, ...battleLanes2P][index % 14]!,
  }));
  define('player-engine.lanes.applyBattleRandomMode', {
    revision: 2,
    run: () => {
      lanesAPI.applyBattleRandomMode('SYMMETRY-RANDOM', BENCH_KEY_LANES, battleLanes2P, () => 0.5, battleNotes);
    },
  });
  define('player-engine.lanes.arrangeChartLanes', {
    revision: 2,
    run: (fixtures) => {
      const prepared = playerAPI.preparePlaybackChart(resolveChart(fixtures.largeBmsJSON, { playVariant: '7' }));
      lanesAPI.arrangeChartLanes(prepared, {
        selection: { random1P: 'RANDOM' },
        randomSeed1P: '1234',
        random: () => 0.5,
      });
    },
  });
  define('player-engine.lanes.collectLR2SortObjects', {
    revision: 2,
    run: (fixtures) => {
      lanesAPI.collectLR2SortObjects(resolveChart(fixtures.largeBmsJSON, { playVariant: '7' }));
    },
  });
  define('player-engine.lanes.flipDPChannel', {
    run: () => {
      for (const channel of ['11', '16', '21', '26', '01', 'D1']) lanesAPI.flipDPChannel(channel);
    },
  });
  const twinNotes = Array.from({ length: 2000 }, (_, index) => ({
    channel: `${index % 2 === 0 ? 1 : 2}${((index >> 1) % 5) + 1}`,
    seconds: Math.floor(index / 10),
  }));
  define('player-engine.lanes.pairTwoPlayerTwins', {
    revision: 2,
    run: () => {
      lanesAPI.pairTwoPlayerTwins([twinNotes]);
    },
  });
  define('player-engine.lanes.randomizeSpiralNotes', {
    revision: 2,
    run: (fixtures) => {
      lanesAPI.randomizeSpiralNotes(largeLaneNotes(fixtures), BENCH_KEY_LANES, () => 0.5);
    },
  });
  define('player-engine.lanes.randomizeSRandomNotes', {
    revision: 2,
    run: (fixtures) => {
      for (const ruleset of ['lr2', 'beatoraja'] as const) {
        lanesAPI.randomizeSRandomNotes(largeLaneNotes(fixtures), BENCH_KEY_LANES, { ruleset, random: () => 0.5 });
      }
    },
  });
  define('player-engine.lanes.resolveLaneOptionChannels', {
    run: () => {
      lanesAPI.resolveLaneOptionChannels('1P', '7');
      lanesAPI.resolveLaneOptionChannels('1P', '5');
      lanesAPI.resolveLaneOptionChannels('1P', '9', [{ channel: '22' }]);
      lanesAPI.resolveLaneOptionChannels('2P', '48');
    },
  });
  define('player-engine.lanes.isPlayableInputChannel', {
    run: () => {
      lanesAPI.isPlayableInputChannel('17');
      lanesAPI.isPlayableInputChannel('01');
    },
  });
  define('player-engine.lanes.resolveAutoScratchSides', {
    run: () => {
      lanesAPI.resolveAutoScratchSides({ autoScratch1P: true, autoScratch2P: false });
    },
  });
  define('player-engine.lanes.resolveAutoScratchChannels', {
    run: () => {
      lanesAPI.resolveAutoScratchChannels({ p1: true, p2: false }, ['16', '26']);
    },
  });
  define('player-engine.lanes.resolveLaneChannels', {
    revision: 2,
    run: () => {
      lanesAPI.resolveLaneChannels(BENCH_LANE_NOTES, '7');
    },
  });
  define('player-engine.lanes.resolvePlayVariantLaneChannels', {
    revision: 2,
    run: () => {
      lanesAPI.resolvePlayVariantLaneChannels(BENCH_LANE_NOTES, '7');
    },
  });
  define('player-engine.lanes.createLaneBindings', {
    run: () => {
      lanesAPI.createLaneBindings(BENCH_7KEY_CHANNELS, { playVariant: '7', platform: 'linux' });
      lanesAPI.createLaneBindings(['11', '2Z'], { playVariant: 'generic-70', platform: 'linux' });
    },
  });
  define('player-engine.lanes.appendFreeZoneInputChannels', {
    run: () => {
      const channels = [...BENCH_7KEY_CHANNELS, '17'];
      const bindings = lanesAPI.createLaneBindings(BENCH_7KEY_CHANNELS, { playVariant: '7', platform: 'linux' });
      lanesAPI.appendFreeZoneInputChannels(lanesAPI.createInputTokenToChannelsMap(bindings), bindings, channels);
    },
  });
  define('player-engine.lanes.resolveLaneDisplayMode', {
    run: () => {
      lanesAPI.resolveLaneDisplayMode(BENCH_7KEY_CHANNELS, { playVariant: '7' });
    },
  });
  define('player-engine.lanes.createInputTokenToChannelsMap', {
    run: () => {
      lanesAPI.createInputTokenToChannelsMap(BENCH_7KEY_BINDINGS);
    },
  });
}

/** `@be-music/player-engine/display`: play notes, scrolling, the BGA cue and the chart facts a host shows. */
function registerDisplayCases(define: DefineBenchmarkCase): void {
  define('player-engine.display.BmsonBGAController', {
    run: () => {
      const state = new displayAPI.BmsonBGAController([
        {
          seconds: 0,
          stage: 1,
          endSeconds: 2,
          playbackRate: 2,
          plane: 'layer',
          condition: 'play',
          interval: 100,
          sequences: [
            {
              id: 1,
              frames: [
                { elapsedSeconds: 0, key: 'a.png' },
                { elapsedSeconds: 0.1, key: 'b.png' },
                { elapsedSeconds: 0.5, end: true },
              ],
            },
          ],
        },
      ]);
      state.addInput({ seconds: 1, condition: 'play' });
      state.read(1.2);
      state.read(2);
      state.read(1.1);
      state.reset([{ seconds: 1, condition: 'play' }]);
      state.read(1.2);
    },
  });
  define('player-engine.display.KeyBoundBGAController', {
    run: () => {
      const state = new displayAPI.KeyBoundBGAController([
        {
          seconds: 0,
          definitionId: '61',
          endSeconds: 1.3,
          definition: {
            frameIntervalMs: 100,
            durationMs: 400,
            channel: '16',
            loop: false,
            argb: { a: 255, r: 255, g: 255, b: 255 },
            frames: ['00', '01', '02', '03'],
          },
        },
      ]);
      state.addInput({ seconds: 1, action: 'down', channels: ['16'] });
      state.read(1.25);
      state.read(1.3);
      state.read(1.1);
      state.reset();
    },
  });
  define('player-engine.display.extractTimedNotes', {
    revision: 2,
    run: (fixtures) => {
      displayAPI.extractTimedNotes(fixtures.largeBmsJSON, {
        includeLandmine: true,
        includeInvisible: true,
        inferBmsLNTypeWhenMissing: true,
      });
    },
  });
  define('player-engine.display.extractPlayableNotes', {
    revision: 2,
    run: (fixtures) => {
      displayAPI.extractPlayableNotes(fixtures.largeBmsJSON, { inferBmsLNTypeWhenMissing: true });
    },
  });
  define('player-engine.display.extractLandmineNotes', {
    revision: 2,
    run: (fixtures) => {
      displayAPI.extractLandmineNotes(fixtures.largeBmsJSON);
    },
  });
  define('player-engine.display.extractInvisiblePlayableNotes', {
    revision: 2,
    run: (fixtures) => {
      displayAPI.extractInvisiblePlayableNotes(fixtures.largeBmsJSON);
    },
  });
  define('player-engine.display.toTimedPlayableNote', {
    revision: 2,
    run: (fixtures) => {
      resolvedLargeChart(fixtures).notes.map(displayAPI.toTimedPlayableNote);
    },
  });
  define('player-engine.display.toTimedInvisibleNote', {
    revision: 2,
    run: (fixtures) => {
      resolvedLargeChart(fixtures).invisibleNotes.map(displayAPI.toTimedInvisibleNote);
    },
  });
  define('player-engine.display.toTimedLandmineNote', {
    revision: 2,
    run: (fixtures) => {
      resolvedLargeChart(fixtures).mines.map(displayAPI.toTimedLandmineNote);
    },
  });
  define('player-engine.display.ScrollDistanceMapper', {
    run: () => {
      const mapper = new displayAPI.ScrollDistanceMapper(BENCH_SCROLL_TIMELINE, BENCH_SPEED_TIMELINE);
      mapper.distanceBetween(1, 9);
      mapper.maxBeatWithinDistance(1, 6);
    },
  });
  define('player-engine.display.createLR2ConstantScrollMapper', {
    run() {
      const mapper = displayAPI.createLR2ConstantScrollMapper([
        { beat: 0, bpm: 120 },
        { beat: 4, bpm: 240 },
      ]);
      mapper.distanceBetween(2, 8);
      mapper.firstBeatBeyondDistance(0, 4);
      mapper.mirrorBeatAt(4, 8);
    },
  });
  define('player-engine.display.createScrollDistanceMapper', {
    run: () => {
      const mapper = displayAPI.createScrollDistanceMapper(BENCH_SCROLL_TIMELINE, BENCH_SPEED_TIMELINE);
      mapper.firstBeatBeyondDistance(2, 6);
      mapper.hasBidirectionalScrollWithinLookahead(2);
    },
  });
  define('player-engine.display.resolveConditionalBranches', {
    run: () => {
      displayAPI.resolveConditionalBranches(BENCH_CONDITIONAL_BLOCKS, [undefined, 0]);
    },
  });
  define('player-engine.display.listNotesInPlay', {
    run: (fixtures) => {
      displayAPI.listNotesInPlay(preparedLargeChart(fixtures));
    },
  });
  define('player-engine.display.isNoteInPlay', {
    run: (fixtures) => {
      for (const note of preparedLargeChart(fixtures).notes) displayAPI.isNoteInPlay(note);
    },
  });
  define('player-engine.display.pickActiveBGACue', {
    run: () => {
      displayAPI.pickActiveBGACue(BENCH_BGA_CUES, 37.3);
    },
  });
  define('player-engine.display.pickActiveBGAKey', {
    run: () => {
      displayAPI.pickActiveBGAKey(BENCH_BGA_CUES, 37.3);
    },
  });
  define('player-engine.display.resolveDisplayedJudgeRankValue', {
    revision: 2,
    run: (fixtures) => {
      displayAPI.resolveDisplayedJudgeRankValue(fixtures.largeBmsJSON);
    },
  });
  define('player-engine.display.resolveDisplayedJudgeRankLabel', {
    revision: 2,
    run: (fixtures) => {
      displayAPI.resolveDisplayedJudgeRankLabel(fixtures.largeBmsonJSON);
    },
  });
  define('player-engine.display.resolveDisplayedPlayLevelValue', {
    run: (fixtures) => {
      displayAPI.resolveDisplayedPlayLevelValue(fixtures.sampleBmsJSON);
    },
  });
  define('player-engine.display.resolveDisplayedDifficultyValue', {
    run: (fixtures) => {
      displayAPI.resolveDisplayedDifficultyValue(fixtures.sampleBmsJSON);
    },
  });
  define('player-engine.display.resolveDisplayedDifficulty', {
    run: (fixtures) => {
      displayAPI.resolveDisplayedDifficulty(fixtures.sampleBmsJSON, { fileName: 'sample_7a.bms', noteCount: 777 });
    },
  });
  define('player-engine.display.estimateDifficultyFromNames', {
    run: () => {
      displayAPI.estimateDifficultyFromNames({
        title: 'Bench Song [7KEYS]',
        subtitle: '-remix-',
        fileName: 'bench_song_SPA.bms',
      });
    },
  });
  define('player-engine.display.estimateDifficultyFromNoteCount', {
    run: () => {
      displayAPI.estimateDifficultyFromNoteCount(1234);
    },
  });
  define('player-engine.display.formatSeconds', {
    run: () => {
      displayAPI.formatSeconds(3725.37);
    },
  });
  define('player-engine.display.resolveAltModifierLabel', {
    run: () => {
      displayAPI.resolveAltModifierLabel('darwin');
      displayAPI.resolveAltModifierLabel('linux');
    },
  });
  define('player-engine.display.isImageResizeAlgorithm', {
    run: () => {
      displayAPI.isImageResizeAlgorithm('lanczos');
      displayAPI.isImageResizeAlgorithm('bicubic');
    },
  });
}

const BENCH_UI_FRAME: PlayerUIFramePayload = {
  currentBeat: 0,
  currentSeconds: 0,
  totalSeconds: 120,
  summary: {
    total: 64,
    perfect: 0,
    fast: 0,
    slow: 0,
    great: 0,
    good: 0,
    bad: 0,
    poor: 0,
    emptyPoor: 0,
    exScore: 0,
    score: 0,
  },
  notes: Array.from({ length: 32 }, (_, index) => ({
    channel: `1${(index % 7) + 1}`,
    beat: index * 0.5,
    seconds: index * 0.25,
    judged: false,
  })),
};
const BENCH_7KEY_CHANNELS = ['16', '11', '12', '13', '14', '15', '18', '19'];
const BENCH_7KEY_BINDINGS = lanesAPI.createLaneBindings(BENCH_7KEY_CHANNELS, { playVariant: '7', platform: 'linux' });
const BENCH_LANE_NOTES = Array.from({ length: 2000 }, (_, index) => ({
  channel: BENCH_7KEY_CHANNELS[index % BENCH_7KEY_CHANNELS.length]!,
}));
const BENCH_SCROLL_TIMELINE = [
  { beat: 0, speed: 1 },
  { beat: 8, speed: 0.5 },
  { beat: 16, speed: -1 },
  { beat: 24, speed: 1 },
];
const BENCH_SPEED_TIMELINE = [
  { beat: 0, speed: 1 },
  { beat: 12, speed: 2 },
];
const BENCH_CONDITIONAL_BLOCKS = Array.from({ length: 16 }, (_, measure) => ({
  measure,
  branches: [{ when: 'COMBO>=10' }, { default: true as const }],
}));
const BENCH_BGA_CUES = Array.from({ length: 512 }, (_, index) => ({ seconds: index * 0.125, key: `${index}` }));

const BENCH_CHART_MODIFIERS = lanesAPI.resolveChartModifiers({
  battleMode: 'D-BATTLE',
  longNoteModifier: 'ADD_CN',
  lr2Mania: { addNotes: 50 },
});

const BENCH_REPLAY: BeMusicReplay = {
  format: 'be-music-replay',
  version: '0.0.0',
  clock: { unit: 'us', origin: 'chart-zero' },
  chart: {
    title: 'bench',
    sourceFormat: 'bms',
    laneMode: '7 KEY SP',
    total: { value: 300, unit: 'absolute' },
    lnMode: 1,
    judgeRank: { rank: { value: 2, unit: 'index' } },
    notes: Array.from({ length: 64 }, (_, index) => ({
      channel: `1${(index % 7) + 1}`,
      type: 'normal' as const,
      timeUs: 250_000 * (index + 1),
    })),
  },
  inputs: Array.from({ length: 128 }, (_, index) => ({
    timeUs: 125_000 * (index + 1) + (index % 2 === 0 ? 5_000 : 0),
    action: index % 2 === 0 ? ('down' as const) : ('up' as const),
    channels: [`1${((index >> 1) % 7) + 1}`],
    source: (index >> 1) % 7,
  })),
  play: {
    inputSources: ['z', 's', 'x', 'd', 'c', 'f', 'v'].map((label, id) => ({
      id,
      kind: 'key' as const,
      device: 'keyboard' as const,
      label,
    })),
    mode: 'manual',
    rules: replayAPI.createReplayRules('lr2'),
    autoScratch: { p1: false, p2: false },
    end: { reason: 'complete' },
    gauge: { p1: 'GROOVE' },
  },
};
const BENCH_COUPLE_REPLAY: BeMusicReplay = {
  ...BENCH_REPLAY,
  play: {
    ...BENCH_REPLAY.play,
    battle: { mode: 'COUPLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
    gauge: { p1: 'GROOVE', p2: 'HARD' },
  },
};
async function runSilently<T>(task: () => Promise<T>): Promise<T> {
  const stdout = process.stdout as NodeJS.WriteStream & { write: typeof process.stdout.write };
  const stderr = process.stderr as NodeJS.WriteStream & { write: typeof process.stderr.write };
  const originalStdoutWrite = stdout.write;
  const originalStderrWrite = stderr.write;

  stdout.write = ((..._args: unknown[]) => true) as typeof stdout.write;
  stderr.write = ((..._args: unknown[]) => true) as typeof stderr.write;

  try {
    return await task();
  } finally {
    stdout.write = originalStdoutWrite;
    stderr.write = originalStderrWrite;
  }
}
