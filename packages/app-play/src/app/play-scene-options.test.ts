import { createEmptyJSON } from '@be-music/chart-source';
import type { ChartFileHashes } from '@be-music/player-browser/collection';
import type { PlaySceneSettings } from '@be-music/player-browser/host';
import type { CourseConstraint, CourseDefinition, CourseKind, CourseSource } from '@be-music/player-engine/course';
import { type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import {
  DEFAULT_PLAY_OPTIONS,
  resolveCourseView,
  type LibraryChart,
  type LibraryCourse,
  type PlayOptions,
} from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import { nextCourseStagePlay, startCourseRun, type CourseStagePlay } from '../course-flow.ts';
import { resolvePlay, type Play } from './play-kind.ts';
import {
  resolvePlaySceneOptions,
  type PlaySceneGUIState,
  type PlaySceneOptionsInput,
  resolveBPMGuideKinds,
} from './play-scene-options.ts';
import type { LiveNonstopPlay } from './routes/nonstop.ts';

function chartEntry(id: string): LibraryChart {
  return {
    id,
    sourceId: 'drop1',
    sourceLabel: 'pack',
    sourceKind: 'directory',
    chartPath: `${id}.bms`,
    directoryLabel: 'pack',
    fileLabel: `${id}.bms`,
    title: id,
    artist: 'artist',
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
  };
}

function course(
  kind: CourseKind,
  constraints: CourseConstraint[],
  source: CourseSource = { format: 'beatoraja-json' },
): LibraryCourse {
  const definition: CourseDefinition = {
    name: 'Dan',
    kind,
    stages: [{ md5: '1'.repeat(32) }, { md5: '2'.repeat(32) }],
    constraints,
    trophies: [],
    release: true,
    source,
  };
  return {
    id: 'dan#0',
    definition,
    stages: [
      { title: 'a', chart: chartEntry('a') },
      { title: 'b', chart: chartEntry('b') },
    ],
    playable: true,
  };
}

const LR2CRS: CourseSource = { format: 'lr2crs', type: 0, header: '', hash: '' };

/** The Options dialog as a player left it: RANDOM on 1P, FLIP, auto scratch, the EASY gauge, a slower tempo. */
function gui(changes: Partial<PlaySceneGUIState> = {}): PlaySceneGUIState {
  return {
    autoPlay: false,
    random1P: 'RANDOM',
    random2P: 'MIRROR',
    dpFlip: true,
    gauge: 'EASY',
    autoScratch1P: true,
    autoScratch2P: true,
    laneKeys: {},
    replayView: { tempo: true, hiSpeed: true, covers: true, lift: true },
    tempoEnabled: true,
    tempoPercent: -10,
    tempoPitchMode: 'pitch',
    tempoStretchAlgorithm: 'wsola',
    practiceTempoEnabled: true,
    practiceTempoPercent: -30,
    practiceTempoPitchMode: 'keep-pitch',
    judgeRuleset: 'lr2',
    autoPauseOnBlur: false,
    hiSpeed: 2.5,
    keyVolume: 80,
    bgmVolume: 60,
    loudnessNormalization: false,
    loudnessOffsetDb: 0,
    compressor: true,
    compressorKey: true,
    compressorBGM: false,
    compressorMaster: true,
    bgaResizeMaxEdgePx: 0,
    bgaUseWebCodecs: false,
    showInvisibleNotes: false,
    guideStop: true,
    guideScroll: false,
    guideSpeed: true,
    ...changes,
  } as PlaySceneGUIState;
}

/** The play options in force: SUDDEN on 1P, HS-FIX, a lane cover and the BGA off. */
const PLAY_OPTIONS: PlayOptions = {
  ...DEFAULT_PLAY_OPTIONS,
  hiddenSudden1P: 'SUDDEN',
  hiddenSudden2P: 'OFF',
  hsFix: 'AVERAGE',
  laneCover: true,
  bga: 'OFF',
  lr2RandomScratch1P: true,
};

const HASHES = { sha256: 'f'.repeat(64), md5: 'e'.repeat(32) } as ChartFileHashes;
const COMPRESSOR_PARAMS = {} as PlaySceneSettings['audioCompressorParams'];
const RECORDER = { name: 'be-music-web', version: '0.0.0', platform: 'web' as const };

function input(changes: Partial<PlaySceneOptionsInput> = {}): PlaySceneOptionsInput {
  return {
    guiState: gui(),
    playOptions: PLAY_OPTIONS,
    play: { kind: 'single' },
    audioCompressorParams: COMPRESSOR_PARAMS,
    audioCompressorMode: 'split',
    replayRecorder: RECORDER,
    ...changes,
  };
}

/** A replay of an AUTO play at 1.2× (`null`: one with no tempo recorded), on the HARD gauge with auto scratch. */
function rereplay(tempo: number | null = 1.2): BeMusicReplay {
  return {
    play: {
      mode: 'auto',
      rules: createReplayRules('lr2'),
      end: { reason: 'complete' },
      autoScratch: { p1: true, p2: true },
      gauge: { p1: 'HARD' },
      ...(tempo !== null ? { tempo } : {}),
    },
  } as unknown as BeMusicReplay;
}

/** `replay` played back. */
const played = (replay: BeMusicReplay): Play => ({ kind: 'replay', replay });

/** A course's stage played by hand. */
const stagePlay = (courseStage: CourseStagePlay): Play =>
  resolvePlay({ courseStage }, { autoPlay: false, practice: false });

describe('resolvePlaySceneOptions: a single play', () => {
  test('records device names in the replay only when the player opted in', () => {
    expect(resolvePlaySceneOptions(input()).settings).not.toHaveProperty('replayDeviceNames');
    expect(resolvePlaySceneOptions(input({ guiState: gui({ replayDeviceNames: false }) })).settings).not.toHaveProperty(
      'replayDeviceNames',
    );
    expect(
      resolvePlaySceneOptions(input({ guiState: gui({ replayDeviceNames: true }) })).settings.replayDeviceNames,
    ).toBe(true);
  });

  test('takes the Options dialog’s picks, the play options in force and the slider’s tempo', () => {
    const { tempo, settings, course } = resolvePlaySceneOptions(input({ chartHashes: HASHES }));
    expect(tempo).toBe(0.9);
    expect(course).toBeUndefined();
    expect(settings).toEqual({
      actionKeys: undefined,
      anyKey: undefined,
      builtInControlScheme: undefined,
      controlKeys: undefined,
      autoPlay: false,
      autoPauseOnBlur: false,
      laneKeys: {},
      initialHiSpeed: 2.5,
      bga: 'OFF',
      bgaSize: PLAY_OPTIONS.bgaSize,
      scoreGraph: PLAY_OPTIONS.scoreGraph,
      hsFix: 'AVERAGE',
      bpmGuide: false,
      judgeTimingMs: 0,
      judgeTimingAutoAdjust: 'OFF',
      normalHiSpeedLevel: 0,
      classicHiSpeed: false,
      judgeAlgorithm: 'combo',
      longNoteModifier: 'OFF',
      longNoteOverride: 'AUTO',
      // The play options added by later options, at their defaults.
      battleMode: 'OFF',
      bmsonTotalMode: 'beatoraja',
      openingMeasure: 'lr2',
      bottomShiftableGauge: 'ASSIST-EASY',
      constantFadeMs: 100,
      dBattleScratch: false,
      extraNoteDepth: 0,
      extraNoteScratch: false,
      fixedDisplayArea: false,
      floatingHiSpeed: false,
      gaugeAutoShift: 'NONE',
      hRandomThresholdBPM: 120,
      lift1P: 0.1,
      lift2P: 0.1,
      liftOn1P: false,
      liftOn2P: false,
      longNoteRate: 1,
      lr2ExtraLevel: 0,
      lr2ExtraMode: false,
      mineModifier: 'OFF',
      crazyJudge: 'OFF',
      crazyHellJudge: false,
      crazyAddMine: false,
      crazyNotes: 'OFF',
      noteDurationMs: 500,
      randomFixedLane1P: 0,
      randomFixedLane2P: 0,
      lr2RandomScratch1P: true,
      lr2RandomScratch2P: false,
      randomSeed1P: '-1',
      randomSeed2P: '-1',
      scrollModifier: 'OFF',
      scrollRate: 0.5,
      scrollSection: 4,
      sevenToNinePattern: 0,
      sevenToNineType: 0,
      visualConstant: false,
      hiddenSudden1P: 'SUDDEN',
      hiddenSudden2P: 'OFF',
      shutter: PLAY_OPTIONS.shutter,
      laneCover: true,
      autoScratch1P: true,
      autoScratch2P: true,
      dpFlip: true,
      random1P: 'RANDOM',
      random2P: 'MIRROR',
      gauge: 'EASY',
      tempo: 0.9,
      tempoPitchMode: 'pitch',
      tempoStretchAlgorithm: 'wsola',
      judgeRuleset: 'lr2',
      chartSHA256: HASHES.sha256,
      chartMD5: HASHES.md5,
      replayRecorder: RECORDER,
      replayView: { tempo: true, hiSpeed: true, covers: true, lift: true },
      audioVolumes: { key: 0.8, bgm: 0.6 },
      audioCompressorParams: COMPRESSOR_PARAMS,
      audioCompressor: true,
      audioCompressorMode: 'split',
      audioCompressorStages: { key: true, bgm: false, master: true },
      bgaTranscodeMaxLongEdgePx: undefined,
      bgaTranscodeUseWebCodecs: false,
      showInvisibleNotes: false,
      bpmGuideKinds: { bpm: false, stop: true, scroll: false, speed: true },
    });
  });

  test('passes loudness normalization only when the Options dialog turned it on', () => {
    expect(resolvePlaySceneOptions(input()).settings.loudnessNormalization).toBeUndefined();
    expect(
      resolvePlaySceneOptions(input({ guiState: gui({ loudnessNormalization: true }) })).settings.loudnessNormalization,
    ).toBe(true);
  });

  test('passes the loudness offset only with loudness normalization on and the offset moved', () => {
    const offsetOf = (state: Partial<PlaySceneGUIState>) =>
      resolvePlaySceneOptions(input({ guiState: gui(state) })).settings.loudnessOffsetDb;
    expect(offsetOf({ loudnessNormalization: true, loudnessOffsetDb: 6 })).toBe(6);
    expect(offsetOf({ loudnessNormalization: true, loudnessOffsetDb: 0 })).toBeUndefined();
    expect(offsetOf({ loudnessNormalization: false, loudnessOffsetDb: 6 })).toBeUndefined();
  });

  test('a practice play takes its own tempo and pitch, and no other play takes them', () => {
    const practice = resolvePlaySceneOptions(input({ play: { kind: 'practice', autoPlay: false } }));
    expect(practice.tempo).toBe(0.7);
    expect(practice.settings).toMatchObject({ tempo: 0.7, tempoPitchMode: 'keep-pitch' });
    for (const play of [{ kind: 'single' }, { kind: 'auto' }] as const) {
      const regular = resolvePlaySceneOptions(input({ play }));
      expect(regular.settings).toMatchObject({ tempo: 0.9, tempoPitchMode: 'pitch' });
    }
    // Off, a practice plays at the chart's own tempo whatever the Tempo folder says.
    const guiState = gui({ practiceTempoEnabled: false });
    expect(resolvePlaySceneOptions(input({ guiState, play: { kind: 'practice', autoPlay: false } })).tempo).toBe(1);
  });

  test('bypasses the stored percentage when disabled but preserves replay tempo', () => {
    const guiState = gui({ tempoEnabled: false, tempoPercent: -20 });
    expect(resolvePlaySceneOptions(input({ guiState })).tempo).toBe(1);
    expect(resolvePlaySceneOptions(input({ guiState, play: played(rereplay(1.2)) })).tempo).toBe(1.2);
    guiState.tempoEnabled = true;
    expect(resolvePlaySceneOptions(input({ guiState })).tempo).toBe(0.8);
  });

  test('AUTO plays as the play was made, whatever the Options dialog says now', () => {
    const autoOf = (play: Play, autoPlay: boolean) =>
      resolvePlaySceneOptions(input({ play, guiState: gui({ autoPlay }) })).settings.autoPlay;
    expect(autoOf({ kind: 'auto' }, false)).toBe(true);
    expect(autoOf({ kind: 'single' }, true)).toBe(false);
  });

  test('a play with no chart hashes records none', () => {
    const { settings } = resolvePlaySceneOptions(input());
    expect(settings).not.toHaveProperty('chartSHA256');
    expect(settings).not.toHaveProperty('chartMD5');
  });

  test('a BGA resize cap passes on when set, and the replay view is a copy the play cannot change', () => {
    const guiState = gui({ bgaResizeMaxEdgePx: 720 });
    const { settings } = resolvePlaySceneOptions(input({ guiState }));
    expect(settings.bgaTranscodeMaxLongEdgePx).toBe(720);
    expect(settings.replayView).toEqual(guiState.replayView);
    expect(settings.replayView).not.toBe(guiState.replayView);
  });
});

describe('resolvePlaySceneOptions: ANY KEY', () => {
  test('passes ANY KEY on with the dx judge rules only, and a replay plays with its own recorded switch', () => {
    expect(
      resolvePlaySceneOptions(input({ guiState: gui({ anyKey: true, judgeRuleset: 'dx' }) })).settings.anyKey,
    ).toBe(true);
    expect(
      resolvePlaySceneOptions(input({ guiState: gui({ anyKey: true, judgeRuleset: 'lr2' }) })).settings.anyKey,
    ).toBe(false);
    const recorded = rereplay();
    expect(
      resolvePlaySceneOptions(input({ play: played(recorded), guiState: gui({ anyKey: true }) })).settings.anyKey,
    ).toBe(false);
    recorded.play.anyKey = true;
    expect(resolvePlaySceneOptions(input({ play: played(recorded) })).settings.anyKey).toBe(true);
  });
});

test('resolvePlaySceneOptions passes the player’s own lane keys to the play', () => {
  const laneKeys = { beat: { '11': ['s'] } };
  expect(resolvePlaySceneOptions(input({ guiState: gui({ laneKeys }) })).settings.laneKeys).toEqual(laneKeys);
});

describe('resolvePlaySceneOptions: a replay', () => {
  test('plays the recorded setup: no lane transforms, the log’s auto scratch and gauge, no judge of its own', () => {
    const { settings } = resolvePlaySceneOptions(input({ play: played(rereplay()) }));
    expect(settings).toMatchObject({
      random1P: 'OFF',
      random2P: 'OFF',
      dpFlip: false,
      autoScratch1P: true,
      autoScratch2P: true,
      gauge: 'HARD',
    });
    expect(settings).not.toHaveProperty('judgeRuleset');
  });

  test('runs at the tempo its log recorded, or the viewer’s own when the Replay / ghost options keep it', () => {
    expect(resolvePlaySceneOptions(input({ play: played(rereplay()) })).tempo).toBe(1.2);
    expect(resolvePlaySceneOptions(input({ play: played(rereplay(null)) })).tempo).toBe(1);
    const own = gui({ replayView: { tempo: false, hiSpeed: true, covers: true, lift: true } });
    expect(resolvePlaySceneOptions(input({ play: played(rereplay()), guiState: own })).tempo).toBe(0.9);
  });
});

describe('resolvePlaySceneOptions: a course', () => {
  test('a stage plays with the lane options its course allows, and is handed the stage and the course view', () => {
    const active = startCourseRun(course('grade', ['grade']));
    const courseStage = nextCourseStagePlay(active)!;
    const {
      tempo,
      settings,
      course: stage,
    } = resolvePlaySceneOptions(input({ play: stagePlay(courseStage), activeCourse: active }));
    expect(settings).toMatchObject({ random1P: 'OFF', random2P: 'OFF', dpFlip: false, gauge: 'EASY' });
    expect(settings.hiSpeedLocked).toBe(false);
    expect(tempo).toBe(0.9);
    expect(stage).toEqual({ stage: courseStage.course, view: courseStage.courseInfo });
  });

  test('a stage of a course that locks the hi-speed says so', () => {
    const active = startCourseRun(course('grade', ['grade', 'no_speed']));
    const courseStage = nextCourseStagePlay(active)!;
    expect(
      resolvePlaySceneOptions(input({ play: stagePlay(courseStage), activeCourse: active })).settings.hiSpeedLocked,
    ).toBe(true);
  });

  test('an LR2 GRADE course also turns off what LR2 turns off, the tempo included', () => {
    const active = startCourseRun(course('grade', [], LR2CRS));
    const courseStage = nextCourseStagePlay(active)!;
    const { tempo, settings } = resolvePlaySceneOptions(input({ play: stagePlay(courseStage), activeCourse: active }));
    expect(tempo).toBe(1);
    expect(settings).toMatchObject({
      tempo: 1,
      gauge: 'GROOVE',
      hiddenSudden1P: 'OFF',
      hiddenSudden2P: 'OFF',
      autoScratch1P: false,
      autoScratch2P: false,
      dpFlip: false,
      // A GRADE course with no lane constraint keeps the player's lane options.
      random1P: 'RANDOM',
    });
  });

  test('an LR2 GRADE course turns off every LR2 option but the four LR2 leaves on, and the BATTLE mode', () => {
    // Every `lr2…` play option moved from its default, so an option added later is covered too.
    const moved = Object.fromEntries(
      Object.entries(DEFAULT_PLAY_OPTIONS)
        .filter(([key]) => key.startsWith('lr2'))
        .map(([key, value]) => [key, value === 'OFF' ? 'RANDOM' : value === false ? true : 2]),
    ) as Partial<PlayOptions>;
    const playOptions: PlayOptions = { ...PLAY_OPTIONS, ...moved, battleMode: 'D-BATTLE' };
    const play = (source: CourseSource) => {
      const active = startCourseRun(course('grade', [], source));
      const courseStage = nextCourseStagePlay(active)!;
      return resolvePlaySceneOptions(input({ playOptions, play: stagePlay(courseStage), activeCourse: active }));
    };
    const grade = play(LR2CRS);
    expect(grade.settings).toMatchObject({ battleMode: 'OFF', lr2ExtraMode: false, lr2ExtraLevel: 0 });
    expect(grade.playOptions.battleMode).toBe('OFF');
    const left = Object.keys(moved).filter(
      (key) => grade.playOptions[key as keyof PlayOptions] !== DEFAULT_PLAY_OPTIONS[key as keyof PlayOptions],
    );
    expect(left.sort()).toEqual([
      'lr2AddLongNotes',
      'lr2AddMines',
      // A lane option: the course's lane constraint resets it, which this course has none of.
      'lr2RandomScratch1P',
      'lr2RandomScratch2P',
      'lr2SuperLoop',
    ]);
    // Any other course keeps them.
    expect(play({ format: 'beatoraja-json' }).playOptions).toBe(playOptions);
  });

  test('a course that names a long-note kind turns the Long Note Override off, and no other does', () => {
    const playOptions = { ...PLAY_OPTIONS, longNoteOverride: 'FORCE_HCN' as const };
    const overrideIn = (constraints: CourseConstraint[]) => {
      const active = startCourseRun(course('grade', constraints));
      const courseStage = nextCourseStagePlay(active)!;
      return resolvePlaySceneOptions(input({ playOptions, play: stagePlay(courseStage), activeCourse: active }))
        .settings.longNoteOverride;
    };
    expect(resolvePlaySceneOptions(input({ playOptions })).settings.longNoteOverride).toBe('FORCE_HCN');
    expect(overrideIn(['grade'])).toBe('FORCE_HCN');
    for (const constraint of ['ln', 'cn', 'hcn'] as const) expect(overrideIn(['grade', constraint])).toBe('AUTO');
  });

  test('a stage with no course running keeps the player’s picks', () => {
    const courseStage = nextCourseStagePlay(startCourseRun(course('grade', ['grade'])))!;
    const { settings } = resolvePlaySceneOptions(input({ play: stagePlay(courseStage) }));
    expect(settings).toMatchObject({ random1P: 'RANDOM', random2P: 'MIRROR', dpFlip: true });
  });

  test('a NONSTOP run is limited by its course too, and plays as its one stage with its stitched map', () => {
    const nonstopCourse = course('nonstop', ['grade_mirror']);
    const map = { stages: [] };
    const nonstop = { course: nonstopCourse, prepared: { stitched: { map } } } as unknown as LiveNonstopPlay;
    const { settings, course: stage } = resolvePlaySceneOptions(input({ play: { kind: 'nonstop', nonstop } }));
    // `grade_mirror` keeps MIRROR only: RANDOM is turned off.
    expect(settings).toMatchObject({ random1P: 'OFF', random2P: 'OFF', dpFlip: false, nonstop: map });
    expect(settings).not.toHaveProperty('hiSpeedLocked');
    expect(stage).toEqual({ stage: { kind: 'nonstop' }, view: resolveCourseView(nonstopCourse, 0) });
  });
});

test('replay setup retains an explicitly unassisted DP side', () => {
  const replay = rereplay();
  replay.play.autoScratch = { p1: false, p2: true };
  const { settings } = resolvePlaySceneOptions(input({ play: played(replay) }));
  expect(settings.autoScratch1P).toBe(false);
  expect(settings.autoScratch2P).toBe(true);
});

test('previous arrangement is forwarded without enabling replay input or replacing the live input mode', () => {
  const fixedArrangement = rereplay();
  const options = resolvePlaySceneOptions(input({ fixedArrangement }));
  expect(options.settings.fixedArrangement).toBe(fixedArrangement);
  expect(options.settings.autoPlay).toBe(false);
});

test('passes scroll REMOVE into the scene separately from visual CONSTANT', () => {
  expect(
    resolvePlaySceneOptions(
      input({ playOptions: { ...PLAY_OPTIONS, scrollModifier: 'REMOVE', visualConstant: false } }),
    ).settings,
  ).toMatchObject({ scrollModifier: 'REMOVE', visualConstant: false });
});

describe('resolveBPMGuideKinds', () => {
  test('reads the four guide label switches', () => {
    expect(resolveBPMGuideKinds({ bpmGuide: true, guideStop: false, guideScroll: true, guideSpeed: false })).toEqual({
      bpm: true,
      stop: false,
      scroll: true,
      speed: false,
    });
  });
});
