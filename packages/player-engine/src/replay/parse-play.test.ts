import { createReplayRules } from './rules.ts';
import { describe, expect, test } from 'vite-plus/test';
import type { EveryField } from '@be-music/shared-utils/core';
import type { ReplayPlay } from './format.ts';
import { parseReplayPlay } from './parse-play.ts';

/** A play with every field a replay can have. A field added to the type does not compile until it has a value here. */
const EVERY_FIELD: EveryField<ReplayPlay> = {
  inputSources: [{ id: 0, device: 'keyboard', kind: 'key', label: 'z' }],
  analogScratch: { algorithm: 'v2' },
  bmsonTotalMode: 'spec',
  options: { displayAreaInfo: 'ON' },
  optionChanges: [{ timeUs: 4, values: { hiSpeedFix: 'MAX' } }],
  mode: 'manual',
  rules: createReplayRules('beatoraja'),
  autoScratch: { p1: true, p2: false },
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
  longNotes: { modifier: 'ADD_CN', rate: 0.5 },
  sevenToNine: { pattern: 3, type: 1, thresholdBPM: 160, applied: true },
  battle: { mode: 'TWO-PLAYER', sourceVariant: '7', tempo: 1.5, assist: { p1: true, p2: false } },
  lr2Extra: { level: 2, tempo: 1.25 },
  lr2Mania: {
    addNotes: 10,
    loudness: 20,
    addLongNotes: 30,
    addMines: 40,
    seed: '12345',
  },
  extraNotes: { depth: 7, scratch: true, changed: true },
  longNoteOverride: 'FORCE_HCN',
  mines: { modifier: 'ADD_NEAR' },
  scroll: {
    modifier: 'ADD',
    section: 4,
    rate: 0.25,
    timeline: [
      { timeUs: 0, speed: 1 },
      { timeUs: 2_000_000, speed: 2 },
    ],
  },
  anyKey: true,
  gauge: { p1: 'lr2:HARD', p2: 'EASY' },
  randomLane: { p1: 'MIRROR', p2: 'RANDOM' },
  playerChartPlayOptions: { judge: 'GOOD2BAD', hellJudge: true, notes: 'COPY' },
  dpFlip: true,
  judgeWindowOverrideMs: 120,
  randomDraws: [{ command: 'RANDOM', range: 2, value: 1 }],
  end: { reason: 'quit', timeUs: 1_000_000 },
  endOnFailure: true,
  gaugeAutoShift: 'BEST_CLEAR',
  bottomShiftableGauge: 'EASY',
  course: { kind: 'nonstop', gaugeSet: '7k', judge: 'no-good', rate: 1.1 },
  openingMeasureUs: 500_000,
  tempo: 1.5,
  tempoChanges: [{ timeUs: 1, tempo: 0.5 }],
  view: { hiSpeed: 3 },
  viewChanges: [{ timeUs: 2, hiSpeed: 4 }],
  controlInputs: [{ timeUs: 3, action: 'down', button: '1P-start' }],
};

const read = (play: unknown): ReplayPlay =>
  parseReplayPlay(JSON.parse(JSON.stringify(play)) as Record<string, unknown>);

describe('the play section of a replay file', () => {
  test('is read back with every field it was written with', () => {
    expect(read(EVERY_FIELD)).toEqual(EVERY_FIELD);
  });

  test('keeps the scratch choice of a D-BATTLE play, which has one player and one gauge', () => {
    const battle = { mode: 'D-BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false }, scratch: true };
    const play = { ...EVERY_FIELD, battle, gauge: { p1: 'HARD' } };
    expect(read(play)).toEqual(play);
    expect(() => read({ ...play, battle: { ...battle, mode: 'BATTLE' } })).toThrow('play.battle.scratch');
  });

  test.each(
    Object.entries(EVERY_FIELD).flatMap(([field, value]) => {
      // The names in `options` are the host's (`unknown-fields.test.ts` has the entries of `optionChanges`).
      if (typeof value !== 'object' || ['options', 'optionChanges'].includes(field)) return [];
      return [[field, value] as const];
    }),
  )('refuses a field it does not know in %s', (field, value) => {
    const changed = Array.isArray(value) ? [{ ...value[0], futureField: 1 }] : { ...value, futureField: 1 };
    expect(() => read({ ...EVERY_FIELD, [field]: changed })).toThrow(/^play\.\w+(\[0\])?\.futureField: /);
  });

  test('reads an option that was off as one the play did not have', () => {
    const { inputSources, mode, rules, autoScratch, end } = EVERY_FIELD;
    const plain = { inputSources, mode, rules, autoScratch, gauge: { p1: 'GROOVE' }, end };
    const off = {
      randomLane: { p1: 'OFF', p2: 'OFF' },
      dpFlip: false,
      anyKey: false,
      endOnFailure: false,
      gaugeAutoShift: 'NONE',
      tempo: 1,
      optionChanges: [],
    };
    expect(read({ ...plain, ...off })).toEqual(plain);
    expect(read({ ...plain, randomLane: { p1: 'RANDOM', p2: 'OFF' } }).randomLane).toEqual({ p1: 'RANDOM', p2: 'OFF' });
  });

  test('has only the fields the file has', () => {
    const { inputSources, mode, rules, autoScratch, end } = EVERY_FIELD;
    const required = { inputSources, mode, rules, autoScratch, gauge: { p1: 'GROOVE' }, end };
    expect(Object.keys(read(required)).sort()).toEqual(Object.keys(required).sort());
    for (const field of Object.keys(required))
      expect(() => read({ ...required, [field]: undefined }), field).toThrow(`play.${field}`);
  });

  test.each([
    ['mode', 'practice', "play.mode: expected 'manual' | 'auto'"],
    ['rules', { ruleset: 'lr2' }, 'play.rules.longNotes: unsupported revision'],
    ['autoScratch', true, 'play.autoScratch: expected an object'],
    ['gauge', 'GROOVE', 'play.gauge: expected an object'],
    ['gauge', { p1: 'SOFT' }, 'play.gauge.p1: expected one of'],
    ['gauge', { p1: 'GROOVE', p2: 'SOFT' }, 'play.gauge.p2: expected one of'],
    ['battle', undefined, 'play.gauge.p2: only a two-player play has one'],
    ['gaugeAutoShift', 'toString', 'play.gaugeAutoShift: expected NONE | CONTINUE'],
    ['lr2Gambol', '1', 'play.lr2Gambol: expected 1 | 2'],
    ['anyKey', 1, 'play.anyKey: expected a boolean'],
    ['tempo', 0, 'play.tempo: expected a positive number'],
  ])('rejects %s: %s', (field, value, message) => {
    expect(() => read({ ...EVERY_FIELD, [field]: value })).toThrow(message);
  });
});
