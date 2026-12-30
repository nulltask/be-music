import { createEmptyJSON } from '@be-music/chart-source';
import { parseLR2CourseFile } from '@be-music/player-engine/course';
import type { SelectScene } from '@be-music/player-browser/host';
import {
  type BeMusicCourseReplay,
  type BeMusicReplay,
  type ReplayCourseResult,
  createReplayRules,
} from '@be-music/player-engine/replay';
import type { LibraryChart, LibraryCourse, PlayResult } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import { liveTestHookState, type LiveTestHookDeps } from './services/test-hook.ts';
import {
  type BeMusicTestHook,
  describeBar,
  isTestHookEnabled,
  judgedOf,
  nameJingle,
  resultFromCourseLog,
  resultFromData,
  TEST_HOOK_VERSION,
  TestHookRecorder,
  type TestHookLiveState,
} from './test-hook.ts';

function chartEntry(title: string): LibraryChart {
  return {
    id: title,
    sourceId: 'drop1',
    sourceLabel: 'pack',
    sourceKind: 'directory',
    chartPath: `${title}.bms`,
    directoryLabel: 'pack',
    fileLabel: `${title}.bms`,
    title,
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
  };
}

const LIVE: TestHookLiveState = {
  scene: { kind: 'select', family: 'built-in' },
  status: '2 charts loaded',
  loading: false,
  library: { charts: 2, courseFolders: ['courses'] },
};

/** A stage's replay: only the fields the hook reads. */
function stageLog(options: {
  title: string;
  pgreat: number;
  poor: number;
  final: number;
  start?: number;
  givenUp?: boolean;
}): BeMusicReplay {
  return {
    chart: { title: options.title },
    play: {
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      mode: 'auto',
      rules: createReplayRules('lr2'),
      end: options.givenUp === true ? { reason: 'quit', timeUs: 1 } : { reason: 'complete' },
      course: {
        kind: 'grade',
        ...(options.start !== undefined ? { carryIn: { gauge: options.start, combo: 0, maxCombo: 0 } } : {}),
      },
    },
    results: {
      native: {
        judge: { pgreat: options.pgreat, great: 0, good: 0, bad: 0, poor: options.poor, emptyPoor: 0 },
        exScore: options.pgreat * 2,
        gauge: { type: 'GRADE', final: options.final, cleared: options.final > 0 },
      },
    },
  } as unknown as BeMusicReplay;
}

describe('isTestHookEnabled', () => {
  test('is on in a development build and with ?e2e=1 only', () => {
    expect(isTestHookEnabled('https://be-music.app/', true)).toBe(true);
    expect(isTestHookEnabled('https://be-music.app/?e2e=1', false)).toBe(true);
    expect(isTestHookEnabled('https://be-music.app/?e2e=0', false)).toBe(false);
    expect(isTestHookEnabled('https://be-music.app/', false)).toBe(false);
    expect(isTestHookEnabled('not a url', false)).toBe(false);
  });
});

describe('TestHookRecorder', () => {
  test('answers state() with the live state and what the host handed it', () => {
    const recorder = new TestHookRecorder();
    const target: { __beMusicTest?: BeMusicTestHook } = {};
    recorder.install(target, () => LIVE);
    const hook = target.__beMusicTest!;
    expect(hook.version).toBe(TEST_HOOK_VERSION);
    expect(hook.state()).toEqual({
      version: TEST_HOOK_VERSION,
      ...LIVE,
      statusLog: [],
      loads: 0,
      results: [],
      replays: 0,
    });

    const replay = stageLog({ title: 'A', pgreat: 1, poor: 0, final: 100 });
    recorder.recordStatus('Loading');
    recorder.recordStatus('2 charts loaded');
    recorder.recordLoad();
    recorder.recordReplay(undefined);
    recorder.recordReplay(replay);
    recorder.recordResult({
      run: 'single',
      family: 'beatoraja',
      title: 'A',
      cleared: false,
      exScore: 2,
      judged: { pgreat: 1, great: 0, good: 0, bad: 0, poor: 0 },
      gauge: { value: 0 },
    });
    const state = hook.state();
    expect(state).toMatchObject({ statusLog: ['Loading', '2 charts loaded'], loads: 1, replays: 1 });
    expect(state.results).toHaveLength(1);
    expect(hook.lastReplay()).toBe(replay);
    // A state is a copy: changing it changes nothing the hook keeps.
    state.results.pop();
    state.statusLog.pop();
    expect(hook.state()).toMatchObject({ statusLog: ['Loading', '2 charts loaded'], results: [expect.anything()] });
  });
});

describe('contract v0', () => {
  test("state() answers v0's fields, the live ones read from the app's scenes and services", () => {
    const select = {
      identity: { kind: 'select', family: 'built-in' },
      focused: () => ({ kind: 'chart', chart: chartEntry('Fixture A') }),
      snapshot: () => ({ folderPath: ['pack'], cursors: [0, 0], list: { sort: 'TITLE' } }),
    } as unknown as SelectScene;
    const deps: LiveTestHookDeps = {
      router: { current: select, select, play: undefined },
      elements: { loadingOverlay: { classList: { contains: () => false } } } as unknown as LiveTestHookDeps['elements'],
      guiState: { status: '1 chart loaded', nonstopPlacement: 'intended' },
      library: { collection: { sources: [], charts: [chartEntry('Fixture A')], errors: [] } },
      records: { peekChartBestRecord: () => ({ lamp: 'HARD' }), currentRulesetRecords: () => new Map() },
      courses: { active: undefined },
      courseMaker: { maker: { draft: undefined } },
      lastPlay: () => undefined,
    };
    const recorder = new TestHookRecorder();
    const target: { __beMusicTest?: BeMusicTestHook } = {};
    recorder.install(target, () => liveTestHookState(deps));
    recorder.recordLoad();
    recorder.recordStatus('1 chart loaded');
    expect(target.__beMusicTest!.state()).toEqual({
      version: 0,
      scene: { kind: 'select', family: 'built-in' },
      status: '1 chart loaded',
      statusLog: ['1 chart loaded'],
      loading: false,
      loads: 1,
      library: { charts: 1, courseFolders: [] },
      cursor: {
        folderPath: ['pack'],
        bar: { kind: 'chart', title: 'Fixture A', lamp: 'HARD' },
        list: { sort: 'TITLE', keysFilter: 'ALL', difficultyFilter: 'ALL', search: '' },
      },
      results: [],
      replays: 0,
    });
  });
});

describe('describeBar', () => {
  test('names a folder, a chart bar with its lamp, and a course with its stages', () => {
    expect(describeBar({ kind: 'folder', folder: { label: 'pack', charts: [] } })).toEqual({
      kind: 'folder',
      title: 'pack',
    });
    expect(describeBar({ kind: 'chart', chart: chartEntry('Fixture A') }, { lamp: 'HARD' })).toEqual({
      kind: 'chart',
      title: 'Fixture A',
      lamp: 'HARD',
    });
    const [definition] = parseLR2CourseFile(
      `<courselist><course><title>C</title><type>2</type><hash>${'0'.repeat(32)}${'1'.repeat(32)}${'2'.repeat(32)}</hash></course></courselist>`,
    );
    const course: LibraryCourse = {
      id: 'courses:0',
      definition: definition!,
      stages: [{ title: 'Fixture A', chart: chartEntry('Fixture A') }, { title: 'NOT FOUND' }],
      playable: false,
    };
    expect(describeBar({ kind: 'course', course }, { lamp: 'FAILED', trophy: 'bronzemedal' })).toEqual({
      kind: 'course',
      title: 'C',
      course: {
        kind: 'grade',
        stages: ['Fixture A', 'NOT FOUND'],
        missingStages: 1,
        playable: false,
        newCourse: false,
        randomMix: false,
        random: false,
      },
      lamp: 'FAILED',
      trophy: 'bronzemedal',
    });
  });
});

describe('results', () => {
  test('a result from the data a result view shows', () => {
    const data = {
      score: { total: 12, perfect: 10, great: 1, good: 0, bad: 1, poor: 0, emptyPoor: 0, exScore: 21, score: 0 },
      maxCombo: 11,
      gauge: 80,
      missCount: 1,
      finalGauge: { current: 80, max: 100, border: 80 },
      assisted: false,
      savesScore: true,
      battleMode: 'OFF',
      cleared: true,
      playSeconds: 6.5,
      chart: chartEntry('Fixture A'),
      gaugeHistory: [],
      scoreHistory: [],
      lamp: 'NORMAL',
      gaugeType: 'GROOVE',
    } satisfies PlayResult;
    expect(resultFromData({ ...data, practice: true }, 'stage', 'lr2').practice).toBe(true);
    expect(resultFromData(data, 'stage', 'lr2', 'lr2:clear')).toEqual({
      run: 'stage',
      family: 'lr2',
      title: 'Fixture A',
      lamp: 'NORMAL',
      cleared: true,
      exScore: 21,
      judged: { pgreat: 10, great: 1, good: 0, bad: 1, poor: 0 },
      gauge: { type: 'GROOVE', value: 80 },
      playSeconds: 6.5,
      jingle: 'lr2:clear',
    });
  });

  test('a result of a play on the beatoraja play screen, from the result it hands its result screen', () => {
    const data = {
      score: { total: 5, perfect: 3, great: 0, good: 0, bad: 0, poor: 2, emptyPoor: 0, exScore: 6, score: 6 },
      maxCombo: 3,
      gauge: 40,
      missCount: 2,
      finalGauge: { current: 40, max: 100, border: 80 },
      assisted: false,
      savesScore: true,
      battleMode: 'OFF',
      cleared: false,
      playSeconds: 4,
      chart: chartEntry('Fixture B'),
      gaugeHistory: [],
      scoreHistory: [],
      lamp: 'FAILED',
      gaugeType: 'NORMAL',
    } satisfies PlayResult;
    expect(resultFromData(data, 'single', 'beatoraja', 'beatoraja:fail')).toEqual({
      run: 'single',
      family: 'beatoraja',
      title: 'Fixture B',
      lamp: 'FAILED',
      cleared: false,
      exScore: 6,
      judged: { pgreat: 3, great: 0, good: 0, bad: 0, poor: 2 },
      gauge: { type: 'NORMAL', value: 40 },
      playSeconds: 4,
      jingle: 'beatoraja:fail',
    });
  });

  test('a course result with each stage, its carried gauge and whether it was given up', () => {
    const courseLog = {
      course: { name: 'FIX GRADE', kind: 'grade', constraints: [], trophies: [] },
      stages: [
        { played: true, replay: stageLog({ title: 'A', pgreat: 12, poor: 0, final: 100 }) },
        { played: true, replay: stageLog({ title: 'B', pgreat: 3, poor: 1, final: 97, start: 100, givenUp: true }) },
        { played: false, facts: {} },
      ],
    } as unknown as BeMusicCourseReplay;
    const native = {
      judge: { pgreat: 15, great: 0, good: 0, bad: 0, poor: 1, emptyPoor: 0 },
      exScore: 30,
      gauge: { type: 'GRADE', final: 97, cleared: false },
      stagesPlayed: 2,
      lamp: 'FAILED',
    } as unknown as ReplayCourseResult;
    expect(
      resultFromCourseLog(courseLog, native, { family: 'built-in', playSeconds: 9, jingle: 'lr2:courseFail' }),
    ).toEqual({
      run: 'course',
      family: 'built-in',
      title: 'FIX GRADE',
      lamp: 'FAILED',
      cleared: false,
      exScore: 30,
      judged: { pgreat: 15, great: 0, good: 0, bad: 0, poor: 1 },
      gauge: { type: 'GRADE', value: 97 },
      playSeconds: 9,
      jingle: 'lr2:courseFail',
      course: {
        name: 'FIX GRADE',
        kind: 'grade',
        stageCount: 3,
        stagesPlayed: 2,
        aborted: true,
        stages: [
          {
            title: 'A',
            aborted: false,
            judged: { pgreat: 12, great: 0, good: 0, bad: 0, poor: 0 },
            exScore: 24,
            gauge: { type: 'GRADE', final: 100 },
          },
          {
            title: 'B',
            aborted: true,
            judged: { pgreat: 3, great: 0, good: 0, bad: 0, poor: 1 },
            exScore: 6,
            gauge: { type: 'GRADE', start: 100, final: 97 },
          },
        ],
      },
    });
  });

  test('judgments by kind', () => {
    expect(judgedOf({ perfect: 1, great: 2, good: 3, bad: 4, poor: 5 })).toEqual({
      pgreat: 1,
      great: 2,
      good: 3,
      bad: 4,
      poor: 5,
    });
  });
});

describe('nameJingle', () => {
  test('names the slot holding the very bytes', () => {
    const clear = new Uint8Array([1]);
    const courseClear = new Uint8Array([1]);
    const sets = { lr2: { clear, courseClear }, beatoraja: { clear: undefined } };
    expect(nameJingle(courseClear, sets)).toBe('lr2:courseClear');
    expect(nameJingle(clear, sets)).toBe('lr2:clear');
    expect(nameJingle(new Uint8Array([1]), sets)).toBeUndefined();
    expect(nameJingle(undefined, sets)).toBeUndefined();
  });
});
