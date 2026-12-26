import { describe, expect, test } from 'vite-plus/test';
import { LEGACY_DX_RULESET_ID } from '@be-music/player-engine/ruleset';
import {
  OPTION_SETTINGS_STORAGE_KEY,
  captureOptionSettings,
  readStoredOptionSettings,
  type OptionSettings,
  optionSettingsFromLegacy,
  overlayOptionSettings,
  parseOptionSettingsDocument,
  writeOptionSettings,
} from './option-settings.ts';
import { defaultCompressorTunings } from './compressor-tuning.ts';
import { BEMUSE_SERVER_URLS_STORAGE_KEY, DEFAULT_BEMUSE_SERVER_URLS } from './bemuse-server.ts';
import { createPlayerGUIState, VOLUME_STORAGE_KEY } from './services/settings.ts';
import type { PlayerGUIState } from './types.ts';

function memory(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    key: (index) => [...values.keys()][index] ?? null,
  };
}

describe('parseOptionSettingsDocument', () => {
  test.each([
    [0, 0],
    [8, 8],
    [30, 30],
    [-1, undefined],
    [31, undefined],
    [1.5, undefined],
    ['3', undefined],
  ])('reads a recorded result duration of %j as %j', (saved, expected) => {
    const document = parseOptionSettingsDocument(
      JSON.stringify({ version: 0, updatedAt: 10, settings: { recordingResultSeconds: saved } }),
    );
    expect(document?.settings.recordingResultSeconds).toBe(expected);
  });

  test('ignores an invalid Bemuse server list and preserves an explicitly empty one', () => {
    const parse = (bemuseServerURLs: unknown[]) =>
      parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 10, settings: { bemuseServerURLs } }))
        ?.settings.bemuseServerURLs;
    expect(parse(['bad-url'])).toBeUndefined();
    expect(parse([])).toEqual([]);
  });

  test('uses the default Bemuse servers when migrating an invalid saved list', () => {
    const storage = memory();
    storage.setItem(BEMUSE_SERVER_URLS_STORAGE_KEY, '{');
    expect(optionSettingsFromLegacy(storage, 10).settings.bemuseServerURLs).toEqual(DEFAULT_BEMUSE_SERVER_URLS);
    storage.setItem(BEMUSE_SERVER_URLS_STORAGE_KEY, '[]');
    expect(optionSettingsFromLegacy(storage, 10).settings.bemuseServerURLs).toEqual([]);
  });

  test('keeps a known setting and drops an unknown one', () => {
    const document = parseOptionSettingsDocument(
      JSON.stringify({
        version: 0,
        updatedAt: 10,
        settings: { gauge: 'HARD', autoPlay: true, judgedNoteDisplay: 'NOPE', peakGain: true },
      }),
    );
    expect(document?.settings).toMatchObject({ gauge: 'HARD', autoPlay: true });
    // A setting the player no longer has (peak gain) is dropped as an unknown one is.
    expect((document?.settings as Record<string, unknown> | undefined)?.judgedNoteDisplay).toBeUndefined();
    expect((document?.settings as Record<string, unknown> | undefined)?.peakGain).toBeUndefined();
  });

  test('reads the settings that name DX Mode by its earlier id (ADR 0067)', () => {
    const settings = {
      judgeRuleset: LEGACY_DX_RULESET_ID,
      gauge: `${LEGACY_DX_RULESET_ID}:HARD`,
      gauge2P: `${LEGACY_DX_RULESET_ID}:EX-HARD`,
      random1P: `${LEGACY_DX_RULESET_ID}:SYNCHRONIZE-RANDOM`,
      battleMode: `${LEGACY_DX_RULESET_ID}:BATTLE`,
    };
    const document = parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 10, settings }));
    const today = parseOptionSettingsDocument(
      JSON.stringify({ version: 0, updatedAt: 10, settings }).replaceAll(LEGACY_DX_RULESET_ID, 'dx'),
    );
    expect(document).toEqual(today);
    expect(document?.settings).toMatchObject({ judgeRuleset: 'dx', gauge: 'dx:HARD', battleMode: 'dx:BATTLE' });
  });

  test('keeps a loudness offset within ±12 dB and drops one outside it', () => {
    const offsetOf = (loudnessOffsetDb: unknown) =>
      parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 10, settings: { loudnessOffsetDb } }))
        ?.settings.loudnessOffsetDb;
    expect(offsetOf(6)).toBe(6);
    expect(offsetOf(-12)).toBe(-12);
    expect(offsetOf(13)).toBeUndefined();
    expect(offsetOf('6')).toBeUndefined();
  });

  test('keeps an output buffer of standard or small and drops anything else', () => {
    const bufferOf = (outputBuffer: unknown) =>
      parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 10, settings: { outputBuffer } }))?.settings
        .outputBuffer;
    expect(bufferOf('standard')).toBe('standard');
    expect(bufferOf('small')).toBe('small');
    expect(bufferOf('tiny')).toBeUndefined();
    expect(bufferOf(0)).toBeUndefined();
  });

  test('keeps a latency compensation of auto or off and drops anything else', () => {
    const compensationOf = (outputLatencyCompensation: unknown) =>
      parseOptionSettingsDocument(
        JSON.stringify({ version: 0, updatedAt: 10, settings: { outputLatencyCompensation } }),
      )?.settings.outputLatencyCompensation;
    expect(compensationOf('auto')).toBe('auto');
    expect(compensationOf('off')).toBe('off');
    expect(compensationOf('manual')).toBeUndefined();
    expect(compensationOf(true)).toBeUndefined();
  });

  test('keeps STOP labels for a player who had BPM GUIDE on before Guide: STOP had its own switch', () => {
    const parse = (settings: Record<string, unknown>) =>
      parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 10, settings }))?.settings.guideStop;
    expect(parse({ bpmGuide: true })).toBe(true);
    expect(parse({ bpmGuide: false })).toBe(false);
    expect(parse({ bpmGuide: true, guideStop: false })).toBe(false);
    expect(parse({})).toBeUndefined();
  });

  test('reads the Scoreboard settings a browser saved under their Leaderboard names', () => {
    const parse = (settings: Record<string, unknown>) =>
      parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 10, settings }))?.settings;
    expect(parse({ submitToLeaderboard: true, leaderboardSubmitRule: 'always', ghost: 'LEADERBOARD_TOP' })).toEqual({
      submitToScoreboard: true,
      scoreboardSubmitRule: 'always',
      ghost: 'SCOREBOARD_TOP',
    });
    expect(parse({ submitToScoreboard: false, submitToLeaderboard: true })).toEqual({ submitToScoreboard: false });
  });

  test('drops the removed Judged notes setting a browser saved before', () => {
    const document = parseOptionSettingsDocument(
      JSON.stringify({ version: 0, updatedAt: 10, settings: { judgedNoteDisplay: 'HIDE', autoPlay: true } }),
    );
    expect(document?.settings).toEqual({ autoPlay: true });
  });

  test('ignores an older or foreign version', () => {
    expect(
      parseOptionSettingsDocument(JSON.stringify({ version: 1, updatedAt: 1, settings: { gauge: 'HARD' } })),
    ).toBeUndefined();
    expect(parseOptionSettingsDocument(JSON.stringify({ version: 2, updatedAt: 1, settings: {} }))).toBeUndefined();
  });
});

describe('optionSettingsFromLegacy', () => {
  test('reads the volumes key this app used to write on its own', () => {
    const storage = memory();
    storage.setItem(
      VOLUME_STORAGE_KEY,
      JSON.stringify({ masterVolume: 40, keyVolume: 100, bgmVolume: 100, muted: true }),
    );
    const document = optionSettingsFromLegacy(storage, 5);
    expect(document.settings).toMatchObject({ masterVolume: 40, muted: true });
    expect(document.updatedAt).toBe(5);
  });
});

describe('writeOptionSettings', () => {
  test('writes the document and the volume key a boot still reads', () => {
    const storage = memory();
    writeOptionSettings(
      {
        version: 0,
        updatedAt: 8,
        settings: { masterVolume: 12, muted: false, keyVolume: 100, bgmVolume: 80, gauge: 'EASY' },
      },
      storage,
    );
    expect(parseOptionSettingsDocument(storage.getItem(OPTION_SETTINGS_STORAGE_KEY))?.settings.gauge).toBe('EASY');
    expect(JSON.parse(storage.getItem(VOLUME_STORAGE_KEY)!)).toMatchObject({ masterVolume: 12, bgmVolume: 80 });
  });
});

describe('source-qualified gauge (ADR 0019, #1171)', () => {
  test('saves and restores a qualified gauge, and drops one its source does not define', () => {
    const document = parseOptionSettingsDocument(
      JSON.stringify({
        version: 0,
        updatedAt: 1,
        settings: { gauge: 'lr2:HARD', gauge2P: 'beatoraja:EX-HARD' },
      }),
    );
    expect(document?.settings).toMatchObject({ gauge: 'lr2:HARD', gauge2P: 'beatoraja:EX-HARD' });
    const state = { gauge: 'GROOVE', gauge2P: 'GROOVE' } as PlayerGUIState;
    overlayOptionSettings(state, document!.settings);
    expect(state).toMatchObject({ gauge: 'lr2:HARD', gauge2P: 'beatoraja:EX-HARD' });

    const refused = parseOptionSettingsDocument(
      JSON.stringify({ version: 0, updatedAt: 1, settings: { gauge: 'lr2:EX-HARD', gauge2P: 'dx:DEATH' } }),
    );
    expect(refused?.settings.gauge).toBeUndefined();
    expect(refused?.settings.gauge2P).toBeUndefined();
  });
});

describe('overlayOptionSettings', () => {
  test('replaces only the fields the document has', () => {
    const state = { gauge: 'GROOVE', autoPlay: false, loudnessNormalization: false } as PlayerGUIState;
    overlayOptionSettings(state, { gauge: 'DEATH', loudnessNormalization: true });
    expect(state.gauge).toBe('DEATH');
    expect(state.loudnessNormalization).toBe(true);
    expect(state.autoPlay).toBe(false);
  });
});

describe('captureOptionSettings', () => {
  test('round-trips every setting through the document and boot-time legacy keys', () => {
    const storage = memory();
    const create = () =>
      createPlayerGUIState({
        storage,
        signals: {
          coarsePointer: false,
          anyCoarsePointer: false,
          prefersReducedMotion: false,
          screenWidth: 1920,
          screenHeight: 1080,
        },
        devicePixelRatio: 2,
        builtInSkinId: (stored) => stored ?? 'native',
        actions: { openFolder() {}, openFiles() {}, screenshot() {} },
      });
    const expected = {
      autoPlay: true,
      autoPauseOnBlur: true,
      showFPS: true,
      loudnessNormalization: true,
      loudnessOffsetDb: 6,
      outputBuffer: 'small',
      outputLatencyCompensation: 'off',
      compressor: false,
      compressorEngine: 'native',
      compressorKey: false,
      compressorBGM: false,
      compressorMaster: false,
      bgaResizeMaxEdgePx: 720,
      bgaUseWebCodecs: false,
      bgaTranscodeQuality: 'high',
      showInvisibleNotes: true,
      guideStop: true,
      guideScroll: true,
      guideSpeed: false,
      ghost: 'SCOREBOARD_TOP',
      ghostMode: 'LANE_OVERLAY',
      autoSaveReplay: true,
      replayDeviceNames: true,
      bemuseReplayGain: false,
      courseAutoAdvance: true,
      nonstopPlacement: 'lr2',
      submitToScoreboard: true,
      scoreboardSubmitRule: 'always',
      judgeRuleset: 'beatoraja',
      gauge: 'HARD',
      random1P: 'SCATTER',
      hRandomThresholdBPM: 120,
      randomSeed1P: '-1',
      randomSeed2P: '-1',
      randomFixedLane1P: 0,
      randomFixedLane2P: 0,
      lr2RandomScratch1P: false,
      lr2RandomScratch2P: false,
      random2P: 'MIRROR',
      dpFlip: true,
      bpmGuide: true,
      bpmChangeWarning: true,
      guideSE: true,
      windowHold: true,
      judgeCounts: false,
      judgeDetailSplit: true,
      judgeDetail: 'MS',
      judgeTargetDiff: true,
      scoreTargetRate: 85.5,
      judgePosition: 15,
      judgeDisplay: 'OFF',
      laneBrightness: 40,
      scoreTarget: 'MAX',
      markProcessedNotes: true,
      showJudgeArea: true,
      lr2AddMines: 40,
      lr2AddLongNotes: 40,
      lr2Loudness: 40,
      lr2AddNotes: 40,
      lr2Gambol: 2,
      lr2SideJump: 40,
      lr2SpiralEffect: 40,
      lr2Wave: 40,
      lr2SinCurve: 40,
      lr2Nabeatsu: 40,
      lr2Heartbeat: 40,
      lr2Char: 40,
      lr2SuperLoop: 40,
      lr2Tornado: 40,
      lr2Earthquake: 40,
      lr2Acceleration: 'RANDOM',
      autoScratchNotes: 'HIDE',
      playSide: '2P',
      judgeTimingMs: 0,
      judgeTimingAutoAdjust: 'OFF',
      visualConstant: false,
      noteDurationMs: 500,
      lift1P: 0.1,
      lift2P: 0.1,
      liftOn1P: false,
      liftOn2P: false,

      constantFadeMs: 100,
      normalHiSpeedLevel: 0,
      classicHiSpeed: true,
      floatingHiSpeed: false,
      fixedDisplayArea: false,
      judgeAlgorithm: 'duration',
      longNoteModifier: 'REMOVE',
      longNoteRate: 1,
      extraNoteDepth: 0,
      extraNoteScratch: false,
      sevenToNinePattern: 0,
      sevenToNineType: 0,
      battleMode: 'OFF',
      dBattleScratch: false,
      gauge2P: 'GROOVE',
      mRan1P: false,
      mRan2P: false,
      longNoteMode: 'LN',
      longNoteOverride: 'AUTO',
      customJudge: false,
      practice: false,
      practiceGauge: 'NORMAL',
      practiceGaugeCategory: 'MODE',
      practiceStartGauge: 20,
      practiceJudgeRank: 0,
      practiceTotal: 0,
      practiceRestBefore: 1,
      practiceRestAfter: 1,
      practiceCarriedLongNotes: true,
      customJudgeKeyPerfectGreat: 400,
      customJudgeKeyGreat: 400,
      customJudgeKeyGood: 100,
      customJudgeScratchPerfectGreat: 400,
      customJudgeScratchGreat: 400,
      customJudgeScratchGood: 100,
      customJudgeLongNoteMargin: 100,
      lr2ExtraMode: false,
      lr2ExtraLevel: 0,
      mineModifier: 'OFF',
      crazyJudge: 'OFF',
      crazyHellJudge: false,
      crazyAddMine: false,
      crazyNotes: 'OFF',
      scrollModifier: 'REMOVE',
      scrollSection: 8,
      scrollRate: 0.25,
      gaugeAutoShift: 'NONE',
      bmsonTotalMode: 'beatoraja',
      bottomShiftableGauge: 'ASSIST-EASY',
      autoScratch1P: true,
      autoScratch2P: true,
      anyKey: true,
      laneKeys: { beat: { '11': ['a'] } },
      controlKeys: { '1P-start': ['tab'] },
      builtInControlScheme: 'beatoraja',
      actionKeys: { 'select.activate': ['KeyE'] },
      sort: 'OFF',
      keysFilter: 'ALL',
      difficultyFilter: 'ALL',
      skinFamilyOverride: 'lr2',
      masterVolume: 21,
      muted: true,
      keyVolume: 32,
      bgmVolume: 43,
      playInSilentMode: false,
      tempoEnabled: true,
      tempoPercent: 15,
      tempoPitchMode: 'keep-pitch',
      tempoStretchAlgorithm: 'signalsmith',
      replayView: { tempo: false, hiSpeed: false, covers: false, lift: false },
      hiSpeed: 2.5,
      hsFix: 'STARTBPM',
      displayAreaInfo: 'ON',
      bga: 'AUTOPLAY_ONLY',
      bgaSize: 'NORMAL',
      scoreGraph: false,
      hiddenSudden1P: 'SUDDEN',
      hiddenSudden2P: 'HID+SUD',
      laneCover: true,
      shutter: 0.4,
      builtInSkin: 'plain',
      confirmDroppedSkin: false,
      skipDroppedSkin: true,
      skinEffects: 'off',
      renderResolution: 1,
      playLayout: 'touch',
      renderer: 'webgpu',
      recordingFormat: 'mp4/avc',
      recordGameplay: true,
      recordingResultSeconds: 8,
      recordingQuality: 'very-high',
      workerCount: 3,
      compressorTuning: defaultCompressorTunings(),
      skinSettings: { test: { glow: false, offset: 5, theme: 'light' } },
      courseTableURLs: ['https://example.com/courses.json'],
      removedDefaultCourseTableURLs: ['https://stellabms.xyz/st/table.html'],
      bemuseServerURLs: ['https://example.com/server/index.json'],
      folderOnlySourceURLs: ['https://example.com/catalog.json'],
      externalSources: [{ url: 'https://example.com/catalog.json', kind: 'catalog' }],
      favorites: { music: ['registry:https://registry.example:r:c'], charts: ['local-a'] },
      replaySlotAutoSave1: 'always',
      replaySlotAutoSave2: 'never',
      replaySlotAutoSave3: 'score-update',
      replaySlotAutoSave4: 'clear-update-or-equal',
    } satisfies OptionSettings;
    expected.compressorTuning.master.thresholdDb = -12;
    const state = Object.assign(create(), expected);
    const captured = captureOptionSettings(state, {
      ...expected,
      skinSettings: new Map(Object.entries(expected.skinSettings)),
      updatedAt: 42,
    });
    expect(captured).toEqual({ version: 0, updatedAt: 42, settings: expected });
    writeOptionSettings(captured, storage);
    expect(readStoredOptionSettings(storage)).toEqual(captured);
    const restored = create();
    for (const key of Object.keys(expected) as (keyof OptionSettings)[]) {
      if (key in restored) expect(restored[key as keyof PlayerGUIState], key).toEqual(expected[key]);
    }
    const legacy = optionSettingsFromLegacy(storage, 43).settings;
    for (const key of [
      'workerCount',
      'compressorTuning',
      'skinSettings',
      'courseTableURLs',
      'removedDefaultCourseTableURLs',
      'bemuseServerURLs',
      'externalSources',
      'favorites',
    ] as const) {
      expect(legacy[key], key).toEqual(expected[key]);
    }
  });

  test('normalizes a reset to metadata only and rejects negative revisions', () => {
    expect(
      parseOptionSettingsDocument(
        JSON.stringify({ version: 0, updatedAt: 42, settings: { gauge: 'HARD' }, deleted: true }),
      ),
    ).toEqual({ version: 0, updatedAt: 42, settings: {}, deleted: true });
    expect(parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: -1, settings: {} }))).toBeUndefined();
  });
});

test('persists both sides of R-RANDOM in Options dialog settings', () => {
  const settings = { random1P: 'R-RANDOM', random2P: 'R-RANDOM' };
  expect(parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(
    settings,
  );
});

test('persists and validates the H-RANDOM source configuration', () => {
  expect(
    parseOptionSettingsDocument(
      JSON.stringify({ version: 0, updatedAt: 1, settings: { random1P: 'H-RANDOM', hRandomThresholdBPM: 300 } }),
    )?.settings,
  ).toMatchObject({ random1P: 'H-RANDOM', hRandomThresholdBPM: 300 });
});

test('persists per-side LR2 CONVERGE targets and scratch inclusion', () => {
  const settings = {
    random1P: 'lr2:CONVERGE',
    randomFixedLane1P: 3,
    randomFixedLane2P: 7,
    lr2RandomScratch1P: true,
    lr2RandomScratch2P: false,
  };
  expect(parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(
    settings,
  );
});

test('migrates bare S-RANDOM, CONVERGE and BATTLE to the stored ruleset source (ADR 0019)', () => {
  const read = (settings: Record<string, unknown>) =>
    parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings;
  expect(
    read({ judgeRuleset: 'beatoraja', random1P: 'RANDOM', random2P: 'S-RANDOM', battleMode: 'BATTLE' }),
  ).toMatchObject({ random1P: 'RANDOM', random2P: 'beatoraja:S-RANDOM', battleMode: 'beatoraja:BATTLE' });
  // AC's S-RANDOM is LR2's.
  expect(read({ judgeRuleset: 'dx', random1P: 'S-RANDOM', battleMode: 'BATTLE' })).toMatchObject({
    random1P: 'lr2:S-RANDOM',
    battleMode: 'dx:BATTLE',
  });
  // Without a stored ruleset the document was saved under LR2 rules, the default.
  expect(read({ random1P: 'CONVERGE', random2P: 'RANDOM' })).toMatchObject({
    random1P: 'lr2:CONVERGE',
    random2P: 'RANDOM',
  });
  // Values since merged read as the option they were merged into.
  expect(read({ random1P: 'beatoraja:RANDOM', random2P: 'dx:S-RANDOM' })).toMatchObject({
    random1P: 'RANDOM',
    random2P: 'lr2:S-RANDOM',
  });
  // A qualified value is kept, and a source that does not define the name is dropped.
  expect(read({ judgeRuleset: 'lr2', random1P: 'beatoraja:S-RANDOM', random2P: 'dx:CONVERGE' })).toEqual({
    judgeRuleset: 'lr2',
    random1P: 'beatoraja:S-RANDOM',
  });
});

test('persists large seed values as decimal strings', () => {
  const settings = { randomSeed1P: '9223372036854775807', randomSeed2P: '-1' };
  expect(parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(
    settings,
  );
});

test('persists mine REMOVE independently of note drawing preferences', () => {
  expect(
    parseOptionSettingsDocument(
      JSON.stringify({ version: 0, updatedAt: 1, settings: { mineModifier: 'REMOVE', showInvisibleNotes: true } }),
    )?.settings,
  ).toMatchObject({ mineModifier: 'REMOVE', showInvisibleNotes: true });
});

test('gauge auto-shift CONTINUE is retained in saved settings', () => {
  expect(
    parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 1, settings: { gaugeAutoShift: 'CONTINUE' } }))
      ?.settings,
  ).toMatchObject({ gaugeAutoShift: 'CONTINUE' });
});

test('floating speed persistence keeps source precision and values above the generic speed cap', () => {
  const settings = { floatingHiSpeed: true, hiSpeed: 8 + 1 / 300 };
  expect(parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(
    settings,
  );
});

test('fixed display area persists independently from floating mode', () => {
  const settings = { fixedDisplayArea: true, floatingHiSpeed: false };
  expect(parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(
    settings,
  );
});

test('ADD LN and its generation probability persist independently of the original modifier choices', () => {
  const settings = { longNoteModifier: 'ADD_LN', longNoteRate: 0.375 };
  expect(parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(
    settings,
  );
});

test('persists the automatic judge-timing mode, migrating the earlier beatoraja switch, without coercing invalid values', () => {
  const read = (value: unknown) =>
    parseOptionSettingsDocument(
      JSON.stringify({ version: 0, updatedAt: 1, settings: { judgeTimingAutoAdjust: value } }),
    )?.settings;
  for (const mode of ['OFF', 'BEATORAJA', 'LR2-ON', 'LR2-SILENT'])
    expect(read(mode)).toMatchObject({ judgeTimingAutoAdjust: mode });
  // A document saved before the modes holds beatoraja's on / off switch.
  expect(read(true)).toMatchObject({ judgeTimingAutoAdjust: 'BEATORAJA' });
  expect(read(false)).toMatchObject({ judgeTimingAutoAdjust: 'OFF' });
  expect(read('true')).not.toHaveProperty('judgeTimingAutoAdjust');
  expect(read('SILENT')).not.toHaveProperty('judgeTimingAutoAdjust');
});

test('drops the START TIME and END TIME a PRACTICE range used to store, keeping the other PRACTICE settings', () => {
  const settings = parseOptionSettingsDocument(
    JSON.stringify({
      version: 0,
      updatedAt: 1,
      settings: { practice: true, practiceStartMs: 3000, practiceEndMs: 9000, practiceStartGauge: 40 },
    }),
  )?.settings;
  expect(settings).toMatchObject({ practice: true, practiceStartGauge: 40 });
  expect(settings).not.toHaveProperty('practiceStartMs');
  expect(settings).not.toHaveProperty('practiceEndMs');
});

test('persists the source SURVIVAL TO GROOVE policy', () => {
  expect(
    parseOptionSettingsDocument(
      JSON.stringify({ version: 0, updatedAt: 1, settings: { gaugeAutoShift: 'SURVIVAL_TO_GROOVE' } }),
    )?.settings,
  ).toMatchObject({ gaugeAutoShift: 'SURVIVAL_TO_GROOVE' });
});

test('persists BEST CLEAR and validates the three source lower-bound choices', () => {
  for (const bottomShiftableGauge of ['ASSIST-EASY', 'EASY', 'GROOVE']) {
    expect(
      parseOptionSettingsDocument(
        JSON.stringify({ version: 0, updatedAt: 1, settings: { gaugeAutoShift: 'BEST_CLEAR', bottomShiftableGauge } }),
      )?.settings,
    ).toMatchObject({ gaugeAutoShift: 'BEST_CLEAR', bottomShiftableGauge });
  }
  expect(
    parseOptionSettingsDocument(
      JSON.stringify({ version: 0, updatedAt: 1, settings: { bottomShiftableGauge: 'HARD' } }),
    )?.settings,
  ).not.toHaveProperty('bottomShiftableGauge');
});

test('persists SELECT TO UNDER with its independent lower bound', () => {
  expect(
    parseOptionSettingsDocument(
      JSON.stringify({
        version: 0,
        updatedAt: 1,
        settings: { gaugeAutoShift: 'SELECT_TO_UNDER', bottomShiftableGauge: 'GROOVE' },
      }),
    )?.settings,
  ).toMatchObject({ gaugeAutoShift: 'SELECT_TO_UNDER', bottomShiftableGauge: 'GROOVE' });
});

test('scroll REMOVE parses and restores independently of visual CONSTANT', () => {
  const document = parseOptionSettingsDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { scrollModifier: 'REMOVE', visualConstant: false } }),
  );
  expect(document?.settings.scrollModifier).toBe('REMOVE');
  const state = { scrollModifier: 'OFF', visualConstant: false } as PlayerGUIState;
  overlayOptionSettings(state, document!.settings);
  expect(state.scrollModifier).toBe('REMOVE');
  expect(state.visualConstant).toBe(false);
});

test('scroll ADD parameters persist with source bounds', () => {
  const settings = parseOptionSettingsDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { scrollModifier: 'ADD', scrollSection: 0, scrollRate: 5 } }),
  )!.settings;
  expect(settings).toMatchObject({ scrollModifier: 'ADD', scrollSection: 1, scrollRate: 1 });
});

test('P.ATTACK survives settings parsing with its canonical recorded identifier', () => {
  const document = parseOptionSettingsDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { judgeRuleset: 'lr2', gauge: 'P-ATTACK' } }),
  );
  expect(document?.settings).toMatchObject({ judgeRuleset: 'lr2', gauge: 'P-ATTACK' });
});

test('G.ATTACK keeps its canonical identifier through stored settings', () => {
  const document = parseOptionSettingsDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { judgeRuleset: 'lr2', gauge: 'G-ATTACK' } }),
  );
  expect(document?.settings).toMatchObject({ judgeRuleset: 'lr2', gauge: 'G-ATTACK' });
});

test('EXTRA depth and scratch persist with source validation', () => {
  const document = parseOptionSettingsDocument(
    JSON.stringify({
      version: 0,
      updatedAt: 1,
      settings: {
        judgeRuleset: 'beatoraja',
        extraNoteDepth: 101,
        extraNoteScratch: true,
      },
    }),
  );
  expect(document?.settings).toMatchObject({ extraNoteDepth: 100, extraNoteScratch: true });
  const state = { extraNoteDepth: 0, extraNoteScratch: false } as PlayerGUIState;
  overlayOptionSettings(state, document!.settings);
  expect(state).toMatchObject({ extraNoteDepth: 100, extraNoteScratch: true });
});

test('LR2 EXTRA selection and source minimum level survive settings round trips', () => {
  const parsed = parseOptionSettingsDocument(
    JSON.stringify({
      version: 0,
      updatedAt: 1,
      settings: { judgeRuleset: 'lr2', lr2ExtraMode: true, lr2ExtraLevel: 2 },
    }),
  );
  expect(parsed?.settings).toMatchObject({ lr2ExtraMode: true, lr2ExtraLevel: 2 });
  const state = {
    sevenToNinePattern: 0,
    sevenToNineType: 0,
    battleMode: 'OFF',
    dBattleScratch: false,
    gauge2P: 'GROOVE',
    mRan1P: false,
    mRan2P: false,
    longNoteMode: 'LN',
    longNoteOverride: 'AUTO',
    customJudge: false,
    practice: false,
    practiceGauge: 'NORMAL',
    practiceGaugeCategory: 'MODE',
    practiceStartGauge: 20,
    practiceJudgeRank: 0,
    practiceTotal: 0,
    practiceRestBefore: 1,
    practiceRestAfter: 1,
    practiceCarriedLongNotes: true,
    customJudgeKeyPerfectGreat: 400,
    customJudgeKeyGreat: 400,
    customJudgeKeyGood: 100,
    customJudgeScratchPerfectGreat: 400,
    customJudgeScratchGreat: 400,
    customJudgeScratchGood: 100,
    customJudgeLongNoteMargin: 100,
    lr2ExtraMode: false,
    lr2ExtraLevel: 0,
  } as PlayerGUIState;
  overlayOptionSettings(state, parsed!.settings);
  expect(state).toMatchObject({ lr2ExtraMode: true, lr2ExtraLevel: 2 });
  expect(
    parseOptionSettingsDocument(
      JSON.stringify({ version: 0, updatedAt: 1, settings: { lr2ExtraMode: 'yes', lr2ExtraLevel: 3 } }),
    )!.settings,
  ).not.toHaveProperty('lr2ExtraLevel');
});

test('SP TO DP persists as a source battle mode', () => {
  const document = parseOptionSettingsDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { judgeRuleset: 'lr2', battleMode: 'SP-TO-DP' } }),
  );
  expect(document?.settings.battleMode).toBe('SP-TO-DP');
  const state = { battleMode: 'OFF' } as PlayerGUIState;
  overlayOptionSettings(state, document!.settings);
  expect(state.battleMode).toBe('SP-TO-DP');
});

test('7-to-9 pattern and scratch type persist through settings parsing and GUI restore', () => {
  const document = parseOptionSettingsDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { sevenToNinePattern: 6, sevenToNineType: 2 } }),
  );
  expect(document?.settings).toMatchObject({ sevenToNinePattern: 6, sevenToNineType: 2 });
  const state = { sevenToNinePattern: 0, sevenToNineType: 0 } as PlayerGUIState;
  overlayOptionSettings(state, document!.settings);
  expect(state).toMatchObject({ sevenToNinePattern: 6, sevenToNineType: 2 });
});

test.each(['KEYS_24', 'KEYS_48', 'KEYS_6', 'KEYS_70'])('restores the %s filter from saved options', (keysFilter) => {
  const doc = parseOptionSettingsDocument(JSON.stringify({ version: 0, updatedAt: 10, settings: { keysFilter } }));
  expect(doc?.settings.keysFilter).toBe(keysFilter);
});
