import { describe, expect, test } from 'vite-plus/test';
import type { EveryField } from '@be-music/shared-utils/core';
import type { ReplayPlay } from './format.ts';
import { parseReplayPlay } from './parse-play.ts';

/** A play with every field a replay can have. A field added to the type does not compile until it has a value here. */
const EVERY_FIELD: EveryField<ReplayPlay> = {
  inputSources: [{ id: 0, device: 'keyboard', kind: 'key', label: 'z' }],
  analogScratch: { algorithm: 'v2' },
  bmsonTotalMode: 'spec',
  options: { hiSpeed: 2 },
  optionChanges: [],
  mode: 'manual',
  longNoteSemantics: 0,
  beatorajaRules: '0.9.0',
  autoScratch: true,
  judgeAlgorithm: 'duration',
  lr2Gambol: 2,
  customJudge: {
    keyPerfectGreat: 100,
    keyGreat: 90,
    keyGood: 80,
    scratchPerfectGreat: 70,
    scratchGreat: 60,
    scratchGood: 50,
    longNoteMargin: 0,
  },
  longNoteModifier: 'ADD_CN',
  longNoteRate: 0.5,
  sevenToNinePattern: 3,
  sevenToNineType: 1,
  sevenToNineThresholdBPM: 160,
  sevenToNineApplied: true,
  battleMode: 'dx:BATTLE',
  battleSourceVariant: '7',
  battleTempo: 1.5,
  battleAssist1P: true,
  battleAssist2P: false,
  battleChangedObjectCount: 4,
  battleDroppedObjectCount: 5,
  dBattleScratch: true,
  lr2ExtraMode: true,
  lr2ExtraLevel: 2,
  lr2Mania: {
    addNotes: 10,
    loudness: 20,
    addLongNotes: 30,
    addMines: 40,
    seed: '12345',
    changes: { addNotes: 1, loudness: 2, addLongNotes: 3, addMines: 4 },
  },
  lr2ExtraEffectiveLevel: 1,
  lr2ExtraConvertedObjectCount: 6,
  lr2ExtraTempo: 1.25,
  extraNoteDepth: 7,
  extraNoteScratch: true,
  extraNoteChangeCount: 8,
  longNoteModifierChangeCount: 9,
  longNoteOverride: 'FORCE_HCN',
  longNoteOverrideChangeCount: 10,
  mineModifier: 'ADD_NEAR',
  scrollModifier: 'ADD',
  scrollSection: 4,
  scrollRate: 0.25,
  scrollModifierTimeline: [
    { beat: 0, speed: 1 },
    { beat: 4, speed: 2 },
  ],
  scrollModifierChanged: true,
  mineModifierChangeCount: 11,
  autoScratch1P: true,
  autoScratch2P: false,
  anyKey: true,
  gauge: 'lr2:HARD',
  gauge2P: 'EASY',
  randomLane: { p1: 'MIRROR', p2: 'RANDOM' },
  playerChartPlayOptions: { judge: 'GOOD2BAD', hellJudge: true, notes: 'COPY' },
  dpFlip: true,
  judgeWindowOverrideMs: 120,
  judgeRuleset: 'beatoraja',
  randomDraws: [{ command: 'RANDOM', range: 2, value: 1 }],
  aborted: true,
  abortedAtUs: 1_000_000,
  exitedReversal: true,
  completedAtReversal: true,
  endOnFailure: true,
  gaugeAutoShift: 'BEST_CLEAR',
  bottomShiftableGauge: 'EASY',
  course: { kind: 'nonstop', gaugeSet: '7k', judge: 'no-good', rate: 1.1 },
  openingMeasureUs: 500_000,
  tempo: 1.5,
  tempoChanges: [{ timeUs: 1, tempo: 0.5 }],
  view: { hiSpeed: 3 },
  viewChanges: [{ timeUs: 2, hiSpeed: 4 }],
  controlInputs: [{ seq: 0, timeUs: 3, action: 'down', button: '1P-start' }],
  native: { skin: 'default', nothing: null },
};

const read = (play: unknown): ReplayPlay =>
  parseReplayPlay(JSON.parse(JSON.stringify(play)) as Record<string, unknown>);

describe('the play section of a replay file', () => {
  test('is read back with every field it was written with', () => {
    expect(read(EVERY_FIELD)).toEqual(EVERY_FIELD);
  });

  test.each(
    Object.entries(EVERY_FIELD).flatMap(([field, value]) => {
      // The names in `options` and `native` are the host's (`unknown-fields.test.ts` has the entries of `optionChanges`).
      if (typeof value !== 'object' || ['options', 'optionChanges', 'native'].includes(field)) return [];
      return [[field, value] as const];
    }),
  )('refuses a field it does not know in %s', (field, value) => {
    const changed = Array.isArray(value) ? [{ ...value[0], futureField: 1 }] : { ...value, futureField: 1 };
    expect(() => read({ ...EVERY_FIELD, [field]: changed })).toThrow(/^play\.\w+(\[0\])?\.futureField: /);
  });

  test('has only the fields the file has', () => {
    const { inputSources, mode, longNoteSemantics, beatorajaRules, autoScratch, gauge } = EVERY_FIELD;
    const required = { inputSources, mode, longNoteSemantics, beatorajaRules, autoScratch, gauge };
    expect(Object.keys(read(required))).toEqual([
      'inputSources',
      'mode',
      'autoScratch',
      'gauge',
      'longNoteSemantics',
      'beatorajaRules',
    ]);
  });

  test.each([
    ['longNoteSemantics', 1, 'play.longNoteSemantics: unsupported revision 1'],
    ['longNoteSemantics', undefined, 'play.longNoteSemantics: unsupported revision undefined'],
    ['beatorajaRules', '0.8.9', 'play.beatorajaRules: unsupported release'],
    ['beatorajaRules', undefined, 'play.beatorajaRules: unsupported release'],
    ['battleMode', 'AUTO', 'play.battleMode: expected OFF | COUPLE | SP-TO-DP'],
    ['gaugeAutoShift', 'toString', 'play.gaugeAutoShift: expected NONE | CONTINUE'],
    ['sevenToNineType', 3, 'play.sevenToNineType: expected 0 | 1 | 2'],
    ['lr2Gambol', '1', 'play.lr2Gambol: expected 1 | 2'],
    ['scrollSection', 1025, 'play.scrollSection: expected 1..1024'],
    ['longNoteRate', 1.5, 'play.longNoteRate: expected 0..1'],
    ['anyKey', 1, 'play.anyKey: expected a boolean'],
    ['tempo', 0, 'play.tempo: expected a positive number'],
    ['battleSourceVariant', 'generic-99', 'play.battleSourceVariant: unknown play variant'],
    ['scrollModifierTimeline', [{ beat: 2, speed: 1 }], 'play.scrollModifierTimeline: expected initial beat zero'],
  ])('rejects %s: %s', (field, value, message) => {
    expect(() => read({ ...EVERY_FIELD, [field]: value })).toThrow(message);
  });

  test('needs the scroll timeline that an added scroll was played with', () => {
    const { scrollModifierTimeline: _, ...play } = EVERY_FIELD;
    expect(() => read(play)).toThrow('ADD requires section, rate and an effective timeline');
    expect(() => read({ ...play, scrollModifier: 'SOFTLANDING-1' })).toThrow('SOFTLANDING requires');
  });
});
