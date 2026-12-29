import { describe, expect, test } from 'vite-plus/test';
import {
  isTwoPlayerReplay,
  parseBattle,
  parseExtraNotes,
  parseLongNoteModifier,
  parseLongNoteOverride,
  parseLR2Extra,
  parseLR2Mania,
  parseMineModifier,
  parseScrollModifier,
  parseSevenToNine,
  parseSideSwitches,
  resolveReplayGaugePick,
} from './modifiers.ts';

type Reader = (raw: unknown, path: string) => unknown;

const TIMELINE = [
  { timeUs: 0, speed: 1.5 },
  { timeUs: 2_000_000, speed: 0.5 },
  { timeUs: 2_000_000, speed: -1 },
];
/** A STOP that takes time back sends the points after it behind the one at it, and behind 0 when it opens the chart. */
const TIMELINE_BEHIND_STOP = [
  { timeUs: 0, speed: 1 },
  { timeUs: -1_000, speed: 1.5 },
  { timeUs: 12, speed: 0.5 },
  { timeUs: 4, speed: 2 },
];
const ADD_SCROLL = { modifier: 'ADD', section: 4, rate: 0.25, timeline: TIMELINE };
const SEVEN_TO_NINE = { pattern: 6, type: 2, thresholdBPM: 120, applied: true };
const BATTLE = { mode: 'SP-TO-DP', sourceVariant: '7', tempo: 0.75, assist: { p1: false, p2: true } };
const LR2_MANIA = { addNotes: 30, loudness: 0, addLongNotes: 100, addMines: 10, seed: '16777215' };
const EXTRA_NOTES = { depth: 2, scratch: true, changed: false };

describe('an option that changes the chart', () => {
  test.each<[string, Reader, unknown]>([
    ['AUTO SCRATCH', parseSideSwitches, { p1: true, p2: false }],
    ['LEGACY NOTE', parseLongNoteModifier, { modifier: 'LEGACY' }],
    ['LN REMOVE', parseLongNoteModifier, { modifier: 'REMOVE' }],
    ['ADD LN', parseLongNoteModifier, { modifier: 'ADD_LN', rate: 0 }],
    ['ADD ALL', parseLongNoteModifier, { modifier: 'ADD_ALL', rate: 0.375 }],
    ['the Long Note Override', parseLongNoteOverride, 'FORCE_HCN'],
    ['mine REMOVE', parseMineModifier, { modifier: 'REMOVE', removed: 0 }],
    ['ADD MINE', parseMineModifier, { modifier: 'ADD_NEAR' }],
    ['scroll REMOVE', parseScrollModifier, { modifier: 'REMOVE', changed: false }],
    ['scroll ADD', parseScrollModifier, ADD_SCROLL],
    ['SOFTLANDING', parseScrollModifier, { modifier: 'SOFTLANDING-2', timeline: TIMELINE }],
    [
      'SOFTLANDING over a STOP that takes time back',
      parseScrollModifier,
      { modifier: 'SOFTLANDING-2', timeline: TIMELINE_BEHIND_STOP },
    ],
    [
      'scroll ADD over a STOP that takes time back',
      parseScrollModifier,
      { ...ADD_SCROLL, timeline: TIMELINE_BEHIND_STOP },
    ],
    ['7 TO 9', parseSevenToNine, SEVEN_TO_NINE],
    ['SP TO DP', parseBattle, BATTLE],
    ['D-BATTLE with scratches', parseBattle, { ...BATTLE, mode: 'D-BATTLE', scratch: true }],
    ['LR2 EXTRA', parseLR2Extra, { level: 0, tempo: 0.75 }],
    ["LR2's chart generators", parseLR2Mania, LR2_MANIA],
    ['EXTRA NOTE', parseExtraNotes, EXTRA_NOTES],
  ])('is read back as it was written: %s', (_name, read, value) => {
    expect(read(JSON.parse(JSON.stringify(value)), 'play.option')).toEqual(value);
  });

  test.each<[string, Reader, unknown, string]>([
    ['one switch for both sides', parseSideSwitches, true, 'option: expected an object'],
    ['a side left out', parseSideSwitches, { p1: true }, 'option.p2: expected a boolean'],
    // An option that was off is absent.
    ['long notes OFF', parseLongNoteModifier, { modifier: 'OFF' }, 'option.modifier: expected LEGACY | REMOVE'],
    ['an unknown long-note modifier', parseLongNoteModifier, { modifier: 'CUSTOM' }, 'option.modifier: expected'],
    ['ADD LN without its rate', parseLongNoteModifier, { modifier: 'ADD_LN' }, 'option.rate: '],
    ['a rate over 1', parseLongNoteModifier, { modifier: 'ADD_CN', rate: 1.1 }, 'option.rate: expected 0..1'],
    ['a rate below 0', parseLongNoteModifier, { modifier: 'ADD_CN', rate: -0.1 }, 'option.rate: expected 0..1'],
    ['LN REMOVE with a rate', parseLongNoteModifier, { modifier: 'REMOVE', rate: 1 }, 'option.rate: unknown field'],
    ['the override AUTO', parseLongNoteOverride, 'AUTO', 'option: expected one of FORCE_LN'],
    ['an override to HLN', parseLongNoteOverride, 'FORCE_HLN', 'option: expected one of FORCE_LN'],
    ['mines OFF', parseMineModifier, { modifier: 'OFF' }, 'option.modifier: expected REMOVE | ADD_RANDOM'],
    ['mine REMOVE without its count', parseMineModifier, { modifier: 'REMOVE' }, 'option.removed: '],
    ['a negative count', parseMineModifier, { modifier: 'REMOVE', removed: -1 }, 'option.removed: '],
    ['half a mine', parseMineModifier, { modifier: 'REMOVE', removed: 0.5 }, 'option.removed: '],
    ['ADD MINE with a count', parseMineModifier, { modifier: 'ADD_NEAR', removed: 1 }, 'option.removed: unknown field'],
    ['scroll OFF', parseScrollModifier, { modifier: 'OFF' }, 'option.modifier: expected REMOVE | ADD'],
    ['scroll REMOVE without its effect', parseScrollModifier, { modifier: 'REMOVE' }, 'option.changed: '],
    [
      'scroll REMOVE with speeds',
      parseScrollModifier,
      { modifier: 'REMOVE', changed: true, timeline: TIMELINE },
      'option.timeline: unknown field',
    ],
    ['section 0', parseScrollModifier, { ...ADD_SCROLL, section: 0 }, 'option.section: expected 1..1024'],
    ['section 1025', parseScrollModifier, { ...ADD_SCROLL, section: 1025 }, 'option.section: expected 1..1024'],
    ['half a section', parseScrollModifier, { ...ADD_SCROLL, section: 1.5 }, 'option.section: '],
    ['a scroll rate over 1', parseScrollModifier, { ...ADD_SCROLL, rate: 1.1 }, 'option.rate: expected 0..1'],
    ['scroll ADD without speeds', parseScrollModifier, { ...ADD_SCROLL, timeline: undefined }, 'option.timeline: '],
    [
      'no speed at all',
      parseScrollModifier,
      { ...ADD_SCROLL, timeline: [] },
      'option.timeline: expected a first point',
    ],
    [
      'SOFTLANDING without speeds',
      parseScrollModifier,
      { modifier: 'SOFTLANDING-1' },
      'option.timeline: expected an array',
    ],
    [
      'SOFTLANDING with a section',
      parseScrollModifier,
      { ...ADD_SCROLL, modifier: 'SOFTLANDING-1' },
      'option.section: unknown field',
    ],
    ['a pattern of 7 TO 9 off', parseSevenToNine, { ...SEVEN_TO_NINE, pattern: 0 }, 'option.pattern: expected 1 | 2'],
    ['a seventh pattern', parseSevenToNine, { ...SEVEN_TO_NINE, pattern: 7 }, 'option.pattern: expected 1 | 2'],
    ['a pattern as text', parseSevenToNine, { ...SEVEN_TO_NINE, pattern: '1' }, 'option.pattern: expected 1 | 2'],
    ['a fourth type', parseSevenToNine, { ...SEVEN_TO_NINE, type: 3 }, 'option.type: expected 0 | 1 | 2'],
    ['a threshold as text', parseSevenToNine, { ...SEVEN_TO_NINE, thresholdBPM: '120' }, 'option.thresholdBPM: '],
    ['no effect of 7 TO 9', parseSevenToNine, { ...SEVEN_TO_NINE, applied: undefined }, 'option.applied: '],
    ['battle OFF', parseBattle, { ...BATTLE, mode: 'OFF' }, 'option.mode: expected COUPLE | SP-TO-DP'],
    ['an unknown battle', parseBattle, { ...BATTLE, mode: 'DUPLICATE' }, 'option.mode: expected COUPLE | SP-TO-DP'],
    [
      'an unknown variant',
      parseBattle,
      { ...BATTLE, sourceVariant: '8' },
      'option.sourceVariant: unknown play variant',
    ],
    [
      'a generic variant with too many keys',
      parseBattle,
      { ...BATTLE, sourceVariant: 'generic-99' },
      'option.sourceVariant: unknown play variant',
    ],
    ['a tempo of 0', parseBattle, { ...BATTLE, tempo: 0 }, 'option.tempo: expected a positive number'],
    ['one assist for both sides', parseBattle, { ...BATTLE, assist: true }, 'option.assist: expected an object'],
    ['scratches of another battle', parseBattle, { ...BATTLE, scratch: true }, 'option.scratch: expected true on'],
    [
      'scratches switched off',
      parseBattle,
      { ...BATTLE, mode: 'D-BATTLE', scratch: false },
      'option.scratch: expected true on',
    ],
    ['EXTRA level 3', parseLR2Extra, { level: 3, tempo: 1 }, 'option.level: expected 0 | 1 | 2'],
    ['EXTRA at tempo 0', parseLR2Extra, { level: 0, tempo: 0 }, 'option.tempo: expected a positive number'],
    ['a generator rate over 100', parseLR2Mania, { ...LR2_MANIA, addNotes: 110 }, 'option.addNotes: expected 0..100'],
    ['a generator left out', parseLR2Mania, { ...LR2_MANIA, addMines: undefined }, 'option.addMines: '],
    ['a seed as a number', parseLR2Mania, { ...LR2_MANIA, seed: 1 }, 'option.seed: expected a non-negative integer'],
    ['a negative seed', parseLR2Mania, { ...LR2_MANIA, seed: '-1' }, 'option.seed: expected a non-negative integer'],
    [
      'no generator on',
      parseLR2Mania,
      { ...LR2_MANIA, addNotes: 0, addLongNotes: 0, addMines: 0 },
      'option: expected at least one generator on',
    ],
    ['depth 0', parseExtraNotes, { ...EXTRA_NOTES, depth: 0 }, 'option.depth: expected 1..100'],
    ['depth 101', parseExtraNotes, { ...EXTRA_NOTES, depth: 101 }, 'option.depth: expected 1..100'],
    ['no effect of EXTRA NOTE', parseExtraNotes, { ...EXTRA_NOTES, changed: undefined }, 'option.changed: '],
  ])('is refused with %s', (_name, read, value, message) => {
    expect(() => read(JSON.parse(JSON.stringify(value)), 'play.option')).toThrow(`play.${message}`);
  });

  test.each<[string, unknown, string]>([
    ['whose first point is not at 0', [{ timeUs: 1, speed: 1 }], 'expected a first point at 0'],
    ['before 0', [{ timeUs: -1, speed: 1 }], 'expected a first point at 0'],
    ['between two microseconds', [{ timeUs: 0.5, speed: 1 }], '[0].timeUs: '],
    ['without a speed', [{ timeUs: 0 }], '[0].speed: '],
    ['on beats', [{ beat: 0, speed: 1 }], '[0].beat: unknown field'],
  ])('is refused with scroll speeds %s', (_name, timeline, message) => {
    for (const option of [ADD_SCROLL, { modifier: 'SOFTLANDING-1' }])
      expect(() => parseScrollModifier({ ...option, timeline }, 'scroll')).toThrow(message);
  });
});

test('the gauge of the 2P player is the play’s unless it picked one', () => {
  expect(resolveReplayGaugePick({ gauge: { p1: 'HARD' } })).toBe('HARD');
  expect(resolveReplayGaugePick({ gauge: { p1: 'HARD' } }, 2)).toBe('HARD');
  expect(resolveReplayGaugePick({ gauge: { p1: 'HARD', p2: 'lr2:EASY' } }, 1)).toBe('HARD');
  expect(resolveReplayGaugePick({ gauge: { p1: 'HARD', p2: 'lr2:EASY' } }, 2)).toBe('lr2:EASY');
});

test('two players share a TWO-PLAYER play and a chart for two', () => {
  expect(isTwoPlayerReplay({})).toBe(false);
  expect(isTwoPlayerReplay({ battle: { mode: 'BATTLE' } })).toBe(false);
  expect(isTwoPlayerReplay({ battle: { mode: 'TWO-PLAYER' } })).toBe(true);
  expect(isTwoPlayerReplay({ battle: { mode: 'COUPLE' } })).toBe(true);
});
