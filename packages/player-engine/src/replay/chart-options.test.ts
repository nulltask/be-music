import { expect, test } from 'vite-plus/test';
import { parseChartOptionProgram, parseChartPlayOptionProgram, shiftChartOptionProgram } from './chart-options.ts';
const program = () => ({ version: 0, initial: { hiSpeed: 0.77 }, cues: [{ timeUs: 1, state: { hiSpeed: 100 } }] });
test('effective chart options retain exact display values and own all nested replay data', () => {
  const raw = program();
  const parsed = parseChartOptionProgram(raw);
  expect(parsed).toEqual(raw);
  parsed.initial.hiSpeed = 2;
  parsed.cues[0]!.state.hiSpeed = 3;
  expect(raw.initial.hiSpeed).toBe(0.77);
  expect(raw.cues[0]!.state.hiSpeed).toBe(100);
});
test('programs keep HIDDEN, CHANGE-HS and CRAZY fields', () => {
  const raw = {
    version: 0,
    initial: { hidden: 'SUDDEN', changeHS: 'CHAOS', crazySize: 'RD-SIZE', crazyWave: 'XWAVE', hiSpeed: 2 },
    cues: [{ timeUs: 4, state: { hidden: 'STEALTH' } }],
  };
  const parsed = parseChartOptionProgram(raw);
  expect(parsed).toEqual(raw);
  expect(shiftChartOptionProgram(parsed, { windowStartUs: 0, offsetUs: 0 }).version).toBe(0);
});
test('programs keep M-SUDDEN and the skin-level CRAZY fields', () => {
  const raw = {
    version: 0,
    initial: {
      hidden: 'M-SUDDEN',
      crazyWave: '3DWAVE2',
      crazyColor: 'STAR',
      crazySpin: 'SPIN',
      crazyClone: 'S-CLONE',
      crazyLine: 'LINEMOVE',
      crazyJudge: 'HIDJUDGE',
      crazyDark: 'DARK2',
      crazyReverse: 'REVERSE',
    },
    cues: [{ timeUs: 4, state: {} }],
  };
  expect(parseChartOptionProgram(raw)).toEqual(raw);
  expect(shiftChartOptionProgram(parseChartOptionProgram(raw), { windowStartUs: 0, offsetUs: 0 }).version).toBe(0);
});
test.each([
  { ...program(), unknown: 1 },
  { ...program(), cues: [{ timeUs: 1, state: {}, unknown: 1 }] },
  // Only version 0 is read.
  { ...program(), version: 1 },
  { ...program(), version: 4 },
  { ...program(), version: undefined },
  { ...program(), initial: { bgaMode: 3 } },
  { ...program(), initial: { crazyDark: 'DARK3' } },
  { ...program(), initial: { changeHS: 'accel' } },
  { ...program(), initial: { crazySize: 1 } },
  { ...program(), initial: { unknown: 1 } },
  { ...program(), initial: { hiSpeed: 0.24 } },
  { ...program(), initial: { hiSpeed: 100.01 } },
  { ...program(), initial: { hiSpeed: NaN } },
  { ...program(), cues: null },
  { ...program(), cues: [{ timeUs: -1, state: {} }] },
  {
    ...program(),
    cues: [
      { timeUs: 2, state: {} },
      { timeUs: 1, state: {} },
    ],
  },
  { ...program(), cues: [{ timeUs: 1.5, state: {} }] },
])('rejects unsupported or malformed effective programs: %j', (value) => {
  expect(() => parseChartOptionProgram(value)).toThrow();
});

test('cut stage programs seed their played start, keep FIT time, and clear at the exclusive stage end', () => {
  const source = {
    version: 0 as const,
    initial: { hiSpeed: 0.77 },
    cues: [
      { timeUs: 8_000_000, state: { hiSpeed: 100 } },
      { timeUs: 10_000_000, state: { hiSpeed: 0.25 } },
      { timeUs: 12_000_000, state: {} },
    ],
  };
  const before = structuredClone(source);
  const stage = shiftChartOptionProgram(source, {
    windowStartUs: 8_000_000,
    windowEndUs: 12_000_000,
    offsetUs: 4_000_000,
  });
  expect(stage).toEqual({
    version: 0,
    initial: {},
    cues: [
      { timeUs: 4_000_000, state: { hiSpeed: 100 } },
      { timeUs: 6_000_000, state: { hiSpeed: 0.25 } },
      { timeUs: 8_000_000, state: {} },
    ],
  });
  expect(parseChartOptionProgram(stage)).toEqual(stage);
  stage.cues[0]!.state.hiSpeed = 2;
  expect(source).toEqual(before);
});
test('a stage starting at local zero records its active initial state and preserves equal-time order', () => {
  const source = {
    version: 0 as const,
    initial: { hiSpeed: 0.77 },
    cues: [
      { timeUs: 2, state: { hiSpeed: 100 } },
      { timeUs: 3, state: { hiSpeed: 1 } },
      { timeUs: 3, state: { hiSpeed: 2 } },
    ],
  };
  expect(shiftChartOptionProgram(source, { windowStartUs: 2, offsetUs: 2 })).toEqual({
    version: 0,
    initial: { hiSpeed: 100 },
    cues: [
      { timeUs: 1, state: { hiSpeed: 1 } },
      { timeUs: 1, state: { hiSpeed: 2 } },
    ],
  });
});

test('chart gameplay programs keep only known options', () => {
  const raw = {
    version: 0,
    options: { random: 'ALL+', judge: 'GREAT2BAD', hellJudge: true, addMine: true, notes: 'DBLCOPY' },
  };
  expect(parseChartPlayOptionProgram(raw)).toEqual(raw);
  expect(parseChartPlayOptionProgram({ version: 0, options: {} })).toEqual({ version: 0, options: {} });
});
test.each([
  // Only version 0 is read.
  { version: 1, options: {} },
  { version: 3, options: { baseSpeed: 1.5 } },
  { options: {} },
  { version: 0, options: { baseSpeed: 1.3 } },
  { version: 0 },
  { version: 0, options: {}, extra: 1 },
  { version: 0, options: { random: 'S-RANDOM' } },
  { version: 0, options: { judge: 'BAD2POOR' } },
  { version: 0, options: { hellJudge: false } },
  { version: 0, options: { notes: 'TRIPLE' } },
  { version: 0, options: { notes: 'OFF' } },
])('rejects malformed chart gameplay programs: %j', (value) => {
  expect(() => parseChartPlayOptionProgram(value)).toThrow();
});

test('the CRAZY options are read with or without a base speed', () => {
  const raw = { version: 0, options: { judge: 'GOOD2BAD', hellJudge: true, addMine: true } };
  expect(parseChartPlayOptionProgram(raw)).toEqual(raw);
  const withSpeed = { version: 0, options: { hellJudge: true, baseSpeed: 1.5 } };
  expect(parseChartPlayOptionProgram(withSpeed)).toEqual(withSpeed);
});

test.each([1.2, 1.5, 2])('accepts chart BASE-SPEED %s', (baseSpeed) => {
  const program = { version: 0, options: { baseSpeed } };
  expect(parseChartPlayOptionProgram(program)).toEqual(program);
});

test('records the BGA placement including an explicit fill mode', () => {
  const raw = { version: 0, initial: { bgaMode: 0 }, cues: [{ timeUs: 1_000_000, state: { bgaMode: 2 } }] };
  expect(parseChartOptionProgram(raw)).toEqual(raw);
});
