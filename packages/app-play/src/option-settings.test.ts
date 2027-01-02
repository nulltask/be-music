import { afterEach, describe, expect, test } from 'vite-plus/test';
import {
  OPTION_SETTINGS_STORAGE_KEY,
  captureOptionSettings,
  checkOptionSettings,
  readStoredOptionSettings,
  type OptionSettings,
  overlayOptionSettings,
  readPageOptionSettings,
  parseOptionSettingsDocument,
  writeOptionSettings,
} from './option-settings.ts';
import { defaultCompressorTunings } from './compressor-tuning.ts';
import { DEVICE_SETTINGS } from './device-settings.ts';
import { setLibraryOwner, UNVERIFIED_OWNER } from './services/library-owner.ts';
import { createPlayerGUIState } from './services/settings.ts';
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

/** A stored document as a page reads it. */
function readDocument(raw: string | null) {
  const document = parseOptionSettingsDocument(raw);
  return document && { ...document, settings: checkOptionSettings(document.settings) };
}

describe('the settings a page reads from a stored document', () => {
  test.each([
    [0, 0],
    [8, 8],
    [30, 30],
    [-1, undefined],
    [31, undefined],
    [1.5, undefined],
    ['3', undefined],
  ])('reads a recorded result duration of %j as %j', (saved, expected) => {
    const document = readDocument(
      JSON.stringify({ version: 0, updatedAt: 10, settings: { recordingResultSeconds: saved } }),
    );
    expect(document?.settings.recordingResultSeconds).toBe(expected);
  });

  test('ignores an invalid Bemuse server list and preserves an explicitly empty one', () => {
    const parse = (bemuseServerURLs: unknown[]) =>
      readDocument(JSON.stringify({ version: 0, updatedAt: 10, settings: { bemuseServerURLs } }))?.settings
        .bemuseServerURLs;
    expect(parse(['bad-url'])).toBeUndefined();
    expect(parse([])).toEqual([]);
  });

  test('reads a known setting and leaves out an unknown one, which stays in the document', () => {
    const settings = { gauge: 'HARD', gauge2P: 'NEW-GAUGE', newOption: { a: 1 } };
    const text = JSON.stringify({ version: 0, updatedAt: 10, settings });
    expect(readDocument(text)?.settings).toEqual({ gauge: 'HARD' });
    expect(parseOptionSettingsDocument(text)?.settings).toEqual(settings);
  });

  test('keeps a known setting and drops an unknown one', () => {
    const document = readDocument(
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

  test('drops a judge ruleset the player does not know, and the options it is the source of', () => {
    const settings = {
      judgeRuleset: 'other',
      gauge: 'other:HARD',
      gauge2P: 'other:EX-HARD',
      random1P: 'other:SYNCHRONIZE-RANDOM',
      battleMode: 'other:BATTLE',
      autoPlay: true,
    };
    const document = readDocument(JSON.stringify({ version: 0, updatedAt: 10, settings }));
    expect(document?.settings).toEqual({ autoPlay: true });
  });

  test('keeps a loudness offset within ±12 dB and drops one outside it', () => {
    const offsetOf = (loudnessOffsetDb: unknown) =>
      readDocument(JSON.stringify({ version: 0, updatedAt: 10, settings: { loudnessOffsetDb } }))?.settings
        .loudnessOffsetDb;
    expect(offsetOf(6)).toBe(6);
    expect(offsetOf(-12)).toBe(-12);
    expect(offsetOf(13)).toBeUndefined();
    expect(offsetOf('6')).toBeUndefined();
  });

  test('keeps an output buffer of standard or small and drops anything else', () => {
    const bufferOf = (outputBuffer: unknown) =>
      readDocument(JSON.stringify({ version: 0, updatedAt: 10, settings: { outputBuffer } }))?.settings.outputBuffer;
    expect(bufferOf('standard')).toBe('standard');
    expect(bufferOf('small')).toBe('small');
    expect(bufferOf('tiny')).toBeUndefined();
    expect(bufferOf(0)).toBeUndefined();
  });

  test('keeps a latency compensation of auto or off and drops anything else', () => {
    const compensationOf = (outputLatencyCompensation: unknown) =>
      readDocument(JSON.stringify({ version: 0, updatedAt: 10, settings: { outputLatencyCompensation } }))?.settings
        .outputLatencyCompensation;
    expect(compensationOf('auto')).toBe('auto');
    expect(compensationOf('off')).toBe('off');
    expect(compensationOf('manual')).toBeUndefined();
    expect(compensationOf(true)).toBeUndefined();
  });

  test('does not read the names and values an earlier build saved', () => {
    const settings = {
      bpmGuide: true,
      submitToLeaderboard: true,
      leaderboardSubmitRule: 'always',
      ghost: 'LEADERBOARD_TOP',
      judgeTimingAutoAdjust: true,
    };
    expect(readDocument(JSON.stringify({ version: 0, updatedAt: 10, settings }))?.settings).toEqual({
      bpmGuide: true,
    });
  });

  test('drops the removed Judged notes setting a browser saved before', () => {
    const document = readDocument(
      JSON.stringify({ version: 0, updatedAt: 10, settings: { judgedNoteDisplay: 'HIDE', autoPlay: true } }),
    );
    expect(document?.settings).toEqual({ autoPlay: true });
  });

  test('ignores an older or foreign version', () => {
    expect(readDocument(JSON.stringify({ version: 1, updatedAt: 1, settings: { gauge: 'HARD' } }))).toBeUndefined();
    expect(readDocument(JSON.stringify({ version: 2, updatedAt: 1, settings: {} }))).toBeUndefined();
  });
});

describe('writeOptionSettings', () => {
  test('stores what this version cannot read, and not in the keys that hold one setting', () => {
    const storage = memory();
    const settings = {
      renderer: 'new-renderer',
      newOption: 3,
      externalSources: [{ url: 'https://a.example/', kind: 'new' }],
    };
    writeOptionSettings({ version: 0, updatedAt: 8, settings }, storage);
    expect(readStoredOptionSettings(storage)?.settings).toEqual(settings);
    expect(storage.getItem('be-music.renderer')).toBeNull();
    expect(readPageOptionSettings(storage)).toEqual({ externalSources: [] });
  });

  test('writes the document and the volume key an offline boot reads', () => {
    const storage = memory();
    writeOptionSettings(
      {
        version: 0,
        updatedAt: 8,
        settings: { masterVolume: 12, muted: false, keyVolume: 100, bgmVolume: 80, gauge: 'EASY' },
      },
      storage,
    );
    expect(readDocument(storage.getItem(OPTION_SETTINGS_STORAGE_KEY))?.settings.gauge).toBe('EASY');
    expect(JSON.parse(storage.getItem('be-music.volumes')!)).toMatchObject({ masterVolume: 12, bgmVolume: 80 });
  });
});

describe('source-qualified gauge (ADR 0019, #1171)', () => {
  test('saves and restores a qualified gauge, and drops one its source does not define', () => {
    const document = readDocument(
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

    const refused = readDocument(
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

/** A value other than the default for every option. A new option fails the type check until it is added here. */
function everyOption() {
  const settings = {
    autoPlay: true,
    autoPauseOnBlur: true,
    showFPS: true,
    showAllOptions: true,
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
    openingMeasure: 'OFF',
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
    practiceTempoEnabled: true,
    practiceTempoPercent: -25,
    practiceTempoPitchMode: 'keep-pitch',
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
    lr2ThemeName: 'Zeta',
    beatorajaSkinPaths: { '5': 'skin/select.json' },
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
  settings.compressorTuning.master.thresholdDb = -12;
  return settings;
}

describe('where the settings are stored', () => {
  afterEach(() => setLibraryOwner(undefined));

  const save = (storage: Storage, settings: Partial<OptionSettings>) =>
    writeOptionSettings({ version: 0, updatedAt: 1, settings }, storage);
  const keysOf = (storage: Storage) => Array.from({ length: storage.length }, (_, index) => storage.key(index)!);

  test('every option goes under the key of its owner, and only the device settings beside it', () => {
    setLibraryOwner('account-a');
    const storage = memory();
    save(storage, everyOption());
    // A setting stored under another shared key reaches the next account. See `DEVICE_SETTINGS` before adding one.
    const shared = keysOf(storage).filter((key) => !key.startsWith('be-music.owner:account-a:'));
    expect(shared.sort()).toEqual(DEVICE_SETTINGS.map(({ key }) => key).sort());
  });

  test('a page whose owner is not verified starts from the device settings alone', () => {
    const storage = memory();
    setLibraryOwner('account-a');
    save(storage, everyOption());
    setLibraryOwner(UNVERIFIED_OWNER);
    expect(readPageOptionSettings(storage)).toEqual({
      masterVolume: 21,
      muted: true,
      keyVolume: 32,
      bgmVolume: 43,
      playInSilentMode: false,
      renderer: 'webgpu',
      renderResolution: 1,
      skinEffects: 'off',
      playLayout: 'touch',
      workerCount: 3,
    });
  });

  test('what an unverified page changes stays out of the documents of the accounts', () => {
    const storage = memory();
    setLibraryOwner('account-a');
    save(storage, { gauge: 'HARD', masterVolume: 80 });
    setLibraryOwner(UNVERIFIED_OWNER);
    save(storage, { gauge: 'EASY', masterVolume: 10 });
    // The next page without an owner has them.
    expect(readPageOptionSettings(storage)).toMatchObject({ gauge: 'EASY', masterVolume: 10 });
    setLibraryOwner('account-a');
    expect(readPageOptionSettings(storage)).toEqual({ gauge: 'HARD', masterVolume: 80 });
  });

  test("an account does not start from another account's settings", () => {
    const storage = memory();
    setLibraryOwner('account-a');
    save(storage, everyOption());
    setLibraryOwner('account-b');
    expect(readPageOptionSettings(storage)).toEqual({});
  });

  test('blocked storage reads as no settings', () => {
    const blocked = {
      getItem: (): string | null => {
        throw new Error('blocked');
      },
    };
    expect(readPageOptionSettings(blocked)).toEqual({});
    expect(readPageOptionSettings(undefined)).toEqual({});
    setLibraryOwner(UNVERIFIED_OWNER);
    expect(readPageOptionSettings(blocked)).toEqual({});
  });
});

describe('captureOptionSettings', () => {
  test('round-trips every setting through the document', () => {
    const storage = memory();
    const create = () =>
      createPlayerGUIState({
        settings: readPageOptionSettings(storage),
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
    const expected = everyOption();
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
  });

  test('normalizes a reset to metadata only and rejects negative revisions', () => {
    expect(
      readDocument(JSON.stringify({ version: 0, updatedAt: 42, settings: { gauge: 'HARD' }, deleted: true })),
    ).toEqual({ version: 0, updatedAt: 42, settings: {}, deleted: true });
    expect(readDocument(JSON.stringify({ version: 0, updatedAt: -1, settings: {} }))).toBeUndefined();
  });
});

test('persists both sides of R-RANDOM in Options dialog settings', () => {
  const settings = { random1P: 'R-RANDOM', random2P: 'R-RANDOM' };
  expect(readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(settings);
});

test('persists and validates the H-RANDOM source configuration', () => {
  expect(
    readDocument(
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
  expect(readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(settings);
});

test('keeps a lane option and a battle mode under the names in use (ADR 0019)', () => {
  const read = (settings: Record<string, unknown>) =>
    readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings;
  expect(read({ judgeRuleset: 'lr2', random1P: 'beatoraja:S-RANDOM', battleMode: 'dx:BATTLE' })).toEqual({
    judgeRuleset: 'lr2',
    random1P: 'beatoraja:S-RANDOM',
    battleMode: 'dx:BATTLE',
  });
  // A bare name is the judge ruleset's own, whichever ruleset judges.
  expect(read({ random1P: 'S-RANDOM', battleMode: 'BATTLE' })).toEqual({ random1P: 'S-RANDOM', battleMode: 'BATTLE' });
  // A source that does not define the name, and one shared under a single name, are left out.
  expect(read({ random1P: 'dx:CONVERGE', random2P: 'beatoraja:RANDOM' })).toEqual({});
});

test('persists large seed values as decimal strings', () => {
  const settings = { randomSeed1P: '9223372036854775807', randomSeed2P: '-1' };
  expect(readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(settings);
});

test('persists mine REMOVE independently of note drawing preferences', () => {
  expect(
    readDocument(
      JSON.stringify({ version: 0, updatedAt: 1, settings: { mineModifier: 'REMOVE', showInvisibleNotes: true } }),
    )?.settings,
  ).toMatchObject({ mineModifier: 'REMOVE', showInvisibleNotes: true });
});

test('gauge auto-shift CONTINUE is retained in saved settings', () => {
  expect(
    readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings: { gaugeAutoShift: 'CONTINUE' } }))?.settings,
  ).toMatchObject({ gaugeAutoShift: 'CONTINUE' });
});

test('floating speed persistence keeps source precision and values above the generic speed cap', () => {
  const settings = { floatingHiSpeed: true, hiSpeed: 8 + 1 / 300 };
  expect(readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(settings);
});

test('fixed display area persists independently from floating mode', () => {
  const settings = { fixedDisplayArea: true, floatingHiSpeed: false };
  expect(readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(settings);
});

test('ADD LN and its generation probability persist independently of the original modifier choices', () => {
  const settings = { longNoteModifier: 'ADD_LN', longNoteRate: 0.375 };
  expect(readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings }))?.settings).toMatchObject(settings);
});

test('persists the automatic judge-timing mode without coercing invalid values', () => {
  const read = (value: unknown) =>
    readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings: { judgeTimingAutoAdjust: value } }))?.settings;
  for (const mode of ['OFF', 'BEATORAJA', 'LR2-ON', 'LR2-SILENT'])
    expect(read(mode)).toMatchObject({ judgeTimingAutoAdjust: mode });
  expect(read(true)).not.toHaveProperty('judgeTimingAutoAdjust');
  expect(read('true')).not.toHaveProperty('judgeTimingAutoAdjust');
  expect(read('SILENT')).not.toHaveProperty('judgeTimingAutoAdjust');
});

test('drops the START TIME and END TIME a PRACTICE range used to store, keeping the other PRACTICE settings', () => {
  const settings = readDocument(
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
    readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings: { gaugeAutoShift: 'SURVIVAL_TO_GROOVE' } }))
      ?.settings,
  ).toMatchObject({ gaugeAutoShift: 'SURVIVAL_TO_GROOVE' });
});

test('persists BEST CLEAR and validates the three source lower-bound choices', () => {
  for (const bottomShiftableGauge of ['ASSIST-EASY', 'EASY', 'GROOVE']) {
    expect(
      readDocument(
        JSON.stringify({ version: 0, updatedAt: 1, settings: { gaugeAutoShift: 'BEST_CLEAR', bottomShiftableGauge } }),
      )?.settings,
    ).toMatchObject({ gaugeAutoShift: 'BEST_CLEAR', bottomShiftableGauge });
  }
  expect(
    readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings: { bottomShiftableGauge: 'HARD' } }))?.settings,
  ).not.toHaveProperty('bottomShiftableGauge');
});

test('persists SELECT TO UNDER with its independent lower bound', () => {
  expect(
    readDocument(
      JSON.stringify({
        version: 0,
        updatedAt: 1,
        settings: { gaugeAutoShift: 'SELECT_TO_UNDER', bottomShiftableGauge: 'GROOVE' },
      }),
    )?.settings,
  ).toMatchObject({ gaugeAutoShift: 'SELECT_TO_UNDER', bottomShiftableGauge: 'GROOVE' });
});

test('scroll REMOVE parses and restores independently of visual CONSTANT', () => {
  const document = readDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { scrollModifier: 'REMOVE', visualConstant: false } }),
  );
  expect(document?.settings.scrollModifier).toBe('REMOVE');
  const state = { scrollModifier: 'OFF', visualConstant: false } as PlayerGUIState;
  overlayOptionSettings(state, document!.settings);
  expect(state.scrollModifier).toBe('REMOVE');
  expect(state.visualConstant).toBe(false);
});

test('scroll ADD parameters persist with source bounds', () => {
  const settings = readDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { scrollModifier: 'ADD', scrollSection: 0, scrollRate: 5 } }),
  )!.settings;
  expect(settings).toMatchObject({ scrollModifier: 'ADD', scrollSection: 1, scrollRate: 1 });
});

test('P.ATTACK survives settings parsing with its canonical recorded identifier', () => {
  const document = readDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { judgeRuleset: 'lr2', gauge: 'P-ATTACK' } }),
  );
  expect(document?.settings).toMatchObject({ judgeRuleset: 'lr2', gauge: 'P-ATTACK' });
});

test('G.ATTACK keeps its canonical identifier through stored settings', () => {
  const document = readDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { judgeRuleset: 'lr2', gauge: 'G-ATTACK' } }),
  );
  expect(document?.settings).toMatchObject({ judgeRuleset: 'lr2', gauge: 'G-ATTACK' });
});

test('EXTRA depth and scratch persist with source validation', () => {
  const document = readDocument(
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
  const parsed = readDocument(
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
    readDocument(JSON.stringify({ version: 0, updatedAt: 1, settings: { lr2ExtraMode: 'yes', lr2ExtraLevel: 3 } }))!
      .settings,
  ).not.toHaveProperty('lr2ExtraLevel');
});

test('SP TO DP persists as a source battle mode', () => {
  const document = readDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { judgeRuleset: 'lr2', battleMode: 'SP-TO-DP' } }),
  );
  expect(document?.settings.battleMode).toBe('SP-TO-DP');
  const state = { battleMode: 'OFF' } as PlayerGUIState;
  overlayOptionSettings(state, document!.settings);
  expect(state.battleMode).toBe('SP-TO-DP');
});

test('7-to-9 pattern and scratch type persist through settings parsing and GUI restore', () => {
  const document = readDocument(
    JSON.stringify({ version: 0, updatedAt: 1, settings: { sevenToNinePattern: 6, sevenToNineType: 2 } }),
  );
  expect(document?.settings).toMatchObject({ sevenToNinePattern: 6, sevenToNineType: 2 });
  const state = { sevenToNinePattern: 0, sevenToNineType: 0 } as PlayerGUIState;
  overlayOptionSettings(state, document!.settings);
  expect(state).toMatchObject({ sevenToNinePattern: 6, sevenToNineType: 2 });
});

test.each(['KEYS_24', 'KEYS_48', 'KEYS_6', 'KEYS_70'])('restores the %s filter from saved options', (keysFilter) => {
  const doc = readDocument(JSON.stringify({ version: 0, updatedAt: 10, settings: { keysFilter } }));
  expect(doc?.settings.keysFilter).toBe(keysFilter);
});
