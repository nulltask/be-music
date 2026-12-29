import { resolveChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { parseChart } from '../index.ts';
import { resolveBMSControlFlow, resolveBMSControlFlowWithDraws, resolveUndrawnControlFlow } from './index.ts';
import { parseBMS } from './parser.ts';

/*
 * Of several BPM, STOP, SCROLL or SPEED objects at one position, and of several lengths of one measure, the one of the
 * later line counts. The lines of a branch are no exception: LR2 and beatoraja read them where they stand in the file.
 */

const HEADER = [
  '#BPM 240',
  '#BPM01 120',
  '#BPM02 480',
  '#STOP01 192',
  '#STOP02 384',
  '#SCROLL01 0.5',
  '#SCROLL02 2',
  '#SPEED01 0.5',
  '#SPEED02 2',
  '#00411:01',
];

const PAIRS = [
  ['BPM (03)', '#00203:78', '#00203:F0'],
  ['BPM (08)', '#00208:01', '#00208:02'],
  ['STOP', '#00209:01', '#00209:02'],
  ['SCROLL', '#002SC:01', '#002SC:02'],
  ['SPEED', '#002SP:01', '#002SP:02'],
  ['a measure length', '#00202:0.5', '#00202:2'],
  ['a measure length of 1', '#00202:0.5', '#00202:1'],
  // `08` wins over `03` at one position, whatever the order.
  ['BPM of both channels', '#00208:01', '#00203:F0'],
  ['BPM written on other grids', '#00208:00010000', '#00208:0002'],
] as const;

const BRANCHES: ReadonlyArray<readonly [string, (line: string) => string[]]> = [
  ['#IF', (line) => ['#SETRANDOM 1', '#IF 1', line, '#ENDIF', '#ENDRANDOM']],
  ['#SWITCH', (line) => ['#SETSWITCH 1', '#CASE 1', line, '#SKIP', '#ENDSW']],
  ['#DEFAULT', (line) => ['#CONDITIONAL 2', '#WHEN COMBO>=99', '#DEFAULT', line, '#ENDCONDITIONAL']],
];

const parse = (lines: readonly string[]): BeMusicJSON => parseBMS([...HEADER, ...lines].join('\n'));

const timingOf = (json: BeMusicJSON) => {
  const { timing, scroll, speed, notes } = resolveChart(json);
  const { tempoPoints, stopPoints } = timing;
  return { tempoPoints, stopPoints, scroll, speed, seconds: notes.map(({ seconds }) => seconds) };
};

describe.each(PAIRS)('%s at one position', (_name, first, second) => {
  describe.each(BRANCHES)('one of them in a branch (%s)', (_branch, wrap) => {
    test.each([
      ['the branch first', [...wrap(first), second], [first, second]],
      ['the branch last', [first, ...wrap(second)], [first, second]],
      ['the branch between', [first, ...wrap(second), first], [first, second, first]],
      ['two branches', [...wrap(second), ...wrap(first)], [second, first]],
    ])('%s: the later line counts', (_case, lines, written) => {
      const json = parse(lines);
      const expected = timingOf(parse(written));
      expect(timingOf(resolveBMSControlFlow(json))).toEqual(expected);
      // The order of the lines survives a chart saved as JSON.
      expect(timingOf(resolveBMSControlFlow(parseChart(JSON.stringify(json))))).toEqual(expected);
    });
  });

  test('a list shows the timing of the later line too', () => {
    const [, , [, inDefault]] = BRANCHES as readonly [unknown, unknown, (typeof BRANCHES)[number]];
    expect(timingOf(resolveUndrawnControlFlow(parse([...inDefault(first), second])))).toEqual(
      timingOf(parse([first, second])),
    );
  });

  test('a play that keeps every branch has them in the order of the lines', () => {
    const block = ['#CONDITIONAL 2', '#WHEN COMBO>=0', first, '#DEFAULT', first, '#ENDCONDITIONAL'];
    const { events } = resolveBMSControlFlowWithDraws(parse([...block, second]), [], { conditionalBranches: true });
    const written = resolveBMSControlFlow(parse([first, first, second])).events;
    expect(events.map(({ channel, value }) => channel + value)).toEqual(
      written.map(({ channel, value }) => channel + value),
    );
  });
});

test('only the lines of a measure and channel with several of them have an order', () => {
  // The note comes last: an object below its line would tell LR2's first note.
  const lines = [
    '#00208:01',
    '#00209:01',
    '#RANDOM 1',
    '#IF 1',
    '#00208:02',
    '#ENDIF',
    '#ENDRANDOM',
    '#00308:01',
    '#00411:01',
  ];
  const { events, bms } = parseBMS([...HEADER.slice(0, -1), ...lines].join('\n'));
  const orders = events.map(({ measure, channel, bmsLineOrder }) => [measure, channel, bmsLineOrder !== undefined]);
  expect(orders).toEqual([
    [2, '08', true],
    [2, '09', false],
    [3, '08', false],
    [4, '11', false],
  ]);
  const captured = bms.controlFlow.flatMap((entry) => (entry.kind === 'object' ? entry.events : []));
  expect(captured[0]!.bmsLineOrder).toBeGreaterThan(events[0]!.bmsLineOrder!);
});

describe('the order of the lines that set a measure length', () => {
  const branch = (...lines: string[]) => ['#RANDOM 1', '#IF 1', ...lines, '#ENDIF', '#ENDRANDOM'];

  test('is kept where one of several is in control flow', () => {
    const { measures, bms } = parse(['#00202:0.5', ...branch('#00202:3', '#00302:4'), '#00202:2', '#00502:2']);
    expect(measures).toEqual([
      { index: 2, length: 2, bmsLineOrder: expect.any(Number) },
      { index: 5, length: 2 },
    ]);
    const captured = bms.controlFlow.flatMap((entry) => (entry.kind === 'object' ? [entry] : []));
    expect(captured[0]!.bmsLineOrder).toBeLessThan(measures[0]!.bmsLineOrder!);
    expect(captured[1]!.bmsLineOrder).toBeUndefined();
  });

  test('is not needed where all of them are outside', () => {
    expect(parse(['#00202:0.5', '#00202:2', ...branch('#00302:4')]).measures).toEqual([{ index: 2, length: 2 }]);
  });

  test('stays with the lengths of a chart that keeps every branch', () => {
    const lines = ['#00502:2', '#CONDITIONAL 2', '#WHEN COMBO>=0', '#00502:3', '#DEFAULT', '#ENDCONDITIONAL'];
    const chart = parse(lines);
    const all = resolveBMSControlFlowWithDraws(chart, [], { conditionalBranches: true });
    const outside = all.measures[0]!.bmsLineOrder!;
    expect(outside).toBeGreaterThanOrEqual(0);
    expect(all.prepared!.conditionalBlocks![0]!.measureLengths![0]!.bmsLineOrder).toBeGreaterThan(outside);
    const saved = parseChart(JSON.stringify(chart));
    expect(resolveBMSControlFlowWithDraws(saved, [], { conditionalBranches: true })).toEqual(all);
  });

  test('is read from JSON only where it is one', () => {
    const json = parse(['#00202:0.5']);
    for (const bmsLineOrder of [-1, 1.5, '3', null]) {
      const saved = { ...json, measures: [{ index: 2, length: 0.5, bmsLineOrder }] };
      expect(parseChart(JSON.stringify(saved)).measures).toEqual([{ index: 2, length: 0.5 }]);
    }
  });
});
