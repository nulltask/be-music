import { describe, expect, test } from 'vite-plus/test';
import { parseChart } from '../index.ts';
import { resolveBMSControlFlow, resolveBMSControlFlowWithDraws, resolveUndrawnControlFlow } from './index.ts';
import { parseBMS } from './parser.ts';

const CHART = [
  '#00111:01',
  '#CONDITIONAL 1.5',
  '#00211:AA',
  '#WHEN MISS>=100',
  '#00211:0202',
  '#ELSEWHEN GAUGE<30',
  '#00211:03',
  '#DEFAULT',
  '#00211:04',
  '#ENDCONDITIONAL',
  '#00311:05',
].join('\n');

const notes = (json: ReturnType<typeof parseBMS>): string[] =>
  json.events.map((event) => `${event.measure}:${event.channel}:${event.value}`);

describe('#CONDITIONAL', () => {
  test('keeps the block in bms.controlFlow, with the lines in it, and the lines outside it as events', () => {
    const json = parseBMS(CHART);
    expect(notes(json)).toEqual(['1:11:01', '3:11:05']);
    expect(json.bms.controlFlow.filter((entry) => entry.kind === 'directive')).toEqual([
      { kind: 'directive', command: 'CONDITIONAL', value: '1.5' },
      { kind: 'directive', command: 'WHEN', value: 'MISS>=100' },
      { kind: 'directive', command: 'ELSEWHEN', value: 'GAUGE<30' },
      { kind: 'directive', command: 'DEFAULT' },
      { kind: 'directive', command: 'ENDCONDITIONAL' },
    ]);
    expect(json.bms.controlFlow.filter((entry) => entry.kind === 'object')).toHaveLength(4);
    expect(json.metadata.extras).toEqual({});
  });

  test('resolves to the #DEFAULT content only', () => {
    const resolved = resolveBMSControlFlow(parseBMS(CHART));
    expect(notes(resolved)).toEqual(['1:11:01', '2:11:04', '3:11:05']);
    expect(resolved.bms.controlFlow).toEqual([]);
  });

  test('reports the branches it does not evaluate', () => {
    const resolved = resolveBMSControlFlow(parseBMS(CHART));
    expect(resolved.diagnostics).toEqual([
      expect.objectContaining({ code: 'unsupported-conditional', subject: '#CONDITIONAL' }),
    ]);
    const defaultOnly = resolveBMSControlFlow(parseBMS('#CONDITIONAL 1\n#DEFAULT\n#00111:01\n#ENDCONDITIONAL'));
    expect(defaultOnly.diagnostics).toBeUndefined();
    expect(notes(defaultOnly)).toEqual(['1:11:01']);
  });

  test('plays nothing of a block without #DEFAULT', () => {
    const resolved = resolveBMSControlFlow(
      parseBMS('#00111:01\n#CONDITIONAL 1\n#WHEN COMBO>=10\n#00211:02\n#ENDCONDITIONAL'),
    );
    expect(notes(resolved)).toEqual(['1:11:01']);
  });

  test('only the first #DEFAULT of a block is played', () => {
    const resolved = resolveBMSControlFlow(
      parseBMS('#CONDITIONAL 1\n#DEFAULT\n#00111:01\n#DEFAULT\n#00111:02\n#ENDCONDITIONAL'),
    );
    expect(notes(resolved)).toEqual(['1:11:01']);
  });

  test('sits inside #RANDOM branches and holds headers', () => {
    const json = parseBMS(
      [
        '#RANDOM 1',
        '#IF 1',
        '#CONDITIONAL 2',
        '#WHEN MISS>=1',
        '#TITLE when',
        '#DEFAULT',
        '#TITLE default',
        '#ENDCONDITIONAL',
        '#ENDIF',
      ].join('\n'),
    );
    expect(resolveBMSControlFlow(json, { random: () => 0 }).metadata.title).toBe('default');
  });

  test('with every branch kept, tags each branch line and lists the blocks', () => {
    const resolved = resolveBMSControlFlowWithDraws(parseBMS(CHART), [], { conditionalBranches: true });
    expect(resolved.prepared?.conditionalBlocks).toEqual([
      { measure: 1.5, branches: [{ when: 'MISS>=100' }, { when: 'GAUGE<30' }, { default: true }] },
    ]);
    expect(
      resolved.events.map((event) => [event.measure, event.value, event.position, event.prepared?.conditional]),
    ).toEqual([
      [1, '01', [0, 1], undefined],
      // The line before the first branch belongs to no branch and is not played.
      [2, '02', [0, 2], { block: 0, branch: 0 }],
      [2, '03', [0, 1], { block: 0, branch: 1 }],
      [2, '04', [0, 1], { block: 0, branch: 2 }],
      [2, '02', [1, 2], { block: 0, branch: 0 }],
      [3, '05', [0, 1], undefined],
    ]);
    expect(resolved.diagnostics ?? []).toEqual([]);
    const saved = parseChart(JSON.stringify(parseBMS(CHART)), 'json');
    expect(resolveBMSControlFlowWithDraws(saved, [], { conditionalBranches: true })).toEqual(resolved);
  });

  test('lists the blocks by position, those at one position as written, wherever the file has them', () => {
    const block = (measure: number, value: string) => [
      `#CONDITIONAL ${measure}`,
      '#WHEN COMBO>0',
      `#00${measure}11:${value}`,
      '#DEFAULT',
      '#ENDCONDITIONAL',
    ];
    const lines = [...block(5, '01'), '#00111:09', ...block(3, '02'), ...block(4, '03'), ...block(3, '04')];
    const all = resolveBMSControlFlowWithDraws(parseBMS(lines.join('\n')), [], { conditionalBranches: true });
    expect(all.prepared?.conditionalBlocks?.map(({ measure }) => measure)).toEqual([3, 3, 4, 5]);
    expect(all.events.map(({ value, prepared }) => [value, prepared?.conditional?.block])).toEqual([
      ['09', undefined],
      ['02', 0],
      ['04', 1],
      ['03', 2],
      ['01', 3],
    ]);
  });

  test('a block is reached only where the frames around it are active; nested blocks retain the parent branch', () => {
    const chart = [
      '#RANDOM 2',
      '#IF 2',
      '#CONDITIONAL 1',
      '#DEFAULT',
      '#00111:01',
      '#ENDCONDITIONAL',
      '#ENDIF',
      '#ENDRANDOM',
      '#CONDITIONAL 2',
      '#WHEN COMBO>0',
      '#CONDITIONAL 2.5',
      '#DEFAULT',
      '#00211:02',
      '#ENDCONDITIONAL',
      '#DEFAULT',
      '#CONDITIONAL x',
      '#WHEN AUTO==1',
      '#00311:03',
      '#ENDCONDITIONAL',
      '#ENDCONDITIONAL',
    ].join('\n');
    const draw = (value: number) => [{ command: 'RANDOM' as const, range: 2, value }];
    const blocks = (value: number, source = parseBMS(chart)) =>
      resolveBMSControlFlowWithDraws(source, draw(value), { conditionalBranches: true });
    expect(blocks(1).prepared?.conditionalBlocks).toEqual([
      { measure: 2, branches: [{ when: 'COMBO>0' }, { default: true }] },
      { measure: 2, parent: { block: 0, branch: 1 }, branches: [{ when: 'AUTO==1' }] },
      { measure: 2.5, parent: { block: 0, branch: 0 }, branches: [{ default: true }] },
    ]);
    expect(blocks(1).events.map((event) => [event.value, event.prepared?.conditional])).toEqual([
      ['02', { block: 2, branch: 0 }],
      ['03', { block: 1, branch: 0 }],
    ]);
    expect(blocks(2).prepared?.conditionalBlocks?.map((block) => block.measure)).toEqual([1, 2, 2, 2.5]);
    expect(blocks(2, parseChart(JSON.stringify(parseBMS(chart)), 'json'))).toEqual(blocks(2));
  });
});

test('puts a block written at a rounded position at the objects it means', () => {
  const measures = (at: string, ...lines: string[]) =>
    resolveBMSControlFlowWithDraws(
      parseBMS([`#CONDITIONAL ${at}`, '#WHEN AUTO==1', ...lines, '#ENDCONDITIONAL'].join('\n')),
      [],
      { conditionalBranches: true },
    ).prepared!.conditionalBlocks!.map(({ measure }) => measure);
  const thirds = '#00211:010101';
  expect(measures('2.666667', thirds)).toEqual([2 + 2 / 3]);
  expect(measures('2.857143', '#00211:00000000000001')).toEqual([2 + 6 / 7]);
  // Already ahead of the objects, or too far past them to mean them.
  expect(measures('2.333333', thirds)).toEqual([2.333333]);
  expect(measures('2.66667', thirds)).toEqual([2.66667]);
  expect(measures('2.5', thirds)).toEqual([2.5]);
  // A nested block and the block around it move together.
  expect(
    measures('2.666667', '#CONDITIONAL 2.666667', '#DEFAULT', thirds, '#ENDCONDITIONAL', '#DEFAULT', '#00311:01'),
  ).toEqual([2 + 2 / 3, 2 + 2 / 3]);
});

test('keeps conditional measure lengths separate in Be-Music JSON', () => {
  const source = parseBMS(
    ['#CONDITIONAL 1', '#WHEN AUTO==1', '#00102:0.5', '#DEFAULT', '#00102:2', '#ENDCONDITIONAL'].join('\n'),
  );
  const all = resolveBMSControlFlowWithDraws(source, [], { conditionalBranches: true });
  expect(all.measures).toEqual([]);
  expect(all.prepared?.conditionalBlocks?.[0]?.measureLengths).toEqual([
    { index: 1, branch: 0, length: 0.5, bmsLineOrder: 2 },
    { index: 1, branch: 1, length: 2, bmsLineOrder: 4 },
  ]);
  const saved = parseChart(JSON.stringify(source), 'json');
  expect(resolveBMSControlFlowWithDraws(saved, [], { conditionalBranches: true })).toEqual(all);
  expect(resolveBMSControlFlowWithDraws(source, []).measures).toEqual([{ index: 1, length: 2, bmsLineOrder: 4 }]);
});

test('a branch keeps the length of a measure that begins before its block', async () => {
  const { computeChartFingerprint, computePlayFingerprint } = await import('@be-music/chart-model');
  const lines = (length: string) => [
    '#00302:0.5',
    '#CONDITIONAL 2.5',
    '#WHEN AUTO==1',
    '#00102:4',
    '#DEFAULT',
    ...(length ? [`#00102:${length}`, `#00202:${length}`] : []),
    '#00302:2',
    '#CONDITIONAL 1',
    '#DEFAULT',
    // The nested block is evaluated with the block around it, at measure 2.5.
    ...(length ? [`#00202:${length}`] : []),
    '#00402:3',
    '#ENDCONDITIONAL',
    '#ENDCONDITIONAL',
    '#00111:01',
    '#00411:01',
  ];
  const source = parseBMS(lines('0.25').join('\n'));
  const lengths = [
    // The line of measure 3 in the branch stands below the one outside.
    { index: 3, length: 2, bmsLineOrder: 7 },
    { index: 4, length: 3 },
  ];
  const byDefault = resolveBMSControlFlowWithDraws(source, []);
  expect(byDefault.measures).toEqual(lengths);
  expect(resolveUndrawnControlFlow(source).measures).toEqual(lengths);
  const all = resolveBMSControlFlowWithDraws(source, [], { conditionalBranches: true });
  expect(all.prepared?.conditionalBlocks?.map((block) => block.measureLengths)).toEqual([
    [{ branch: 1, index: 3, length: 2, bmsLineOrder: 7 }],
    [{ branch: 0, index: 4, length: 3 }],
  ]);
  // The chart is the one without the ignored lines, to both fingerprints.
  const options = { chartPath: undefined };
  const expected = computeChartFingerprint(parseBMS(lines('').join('\n')), options);
  expect(computeChartFingerprint(source, options)).toEqual(expected);
  expect(computePlayFingerprint(byDefault, options)).toEqual(expected);
});

test('binds reversal times to each path, works them out again from JSON and omits incomplete tables', async () => {
  const { conditionalReversalPaths, readConditionalReversalPaths, computeChartFingerprint, computePlayFingerprint } =
    await import('@be-music/chart-model');
  const block = ['#CONDITIONAL 1', '#WHEN AUTO==1', '#00103:78', '#00208:01', '#DEFAULT', '#ENDCONDITIONAL'].join('\n');
  const source = parseBMS('#BPM 240\n#BPM01 -120\n' + block);
  const chart = resolveBMSControlFlowWithDraws(source, []);
  const paths = conditionalReversalPaths(source);
  expect(paths?.map((row) => row.reversalTimeUs)).toEqual([3000000, null]);
  expect(readConditionalReversalPaths(paths)).toEqual(paths);
  expect(readConditionalReversalPaths([{ blocks: [], reversalTimeUs: 0 }])).toBeUndefined();
  expect(
    readConditionalReversalPaths([{ blocks: [{ branch: 0, defaultBranch: 1, timeUs: -1 }], reversalTimeUs: 90 }]),
  ).toBeUndefined();
  expect(chart.prepared?.conditionalReversals).toEqual(paths);
  expect(resolveBMSControlFlowWithDraws(parseChart(JSON.stringify(source), 'json'), [])).toEqual(chart);
  const options = { chartPath: 'chart.bmc' };
  expect(computePlayFingerprint(chart, options)).toEqual(computeChartFingerprint(source, options));
  expect(
    conditionalReversalPaths(parseBMS('#BPM 240\n#BPM01 -120\n' + Array(9).fill(block).join('\n'))),
  ).toBeUndefined();
});

test('a reversal path closes a nested block at the time its parent left it', async () => {
  const { conditionalReversalPaths } = await import('@be-music/chart-model');
  const source = parseBMS(
    [
      '#BPM 240',
      '#BPM01 -120',
      '#CONDITIONAL 1',
      '#WHEN AUTO==1',
      '#00208:01',
      '#DEFAULT',
      '#CONDITIONAL 3',
      '#WHEN MISS>0',
      '#00311:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#ENDCONDITIONAL',
    ].join('\n'),
  );
  const row = (choice: number, nested: number, timeUs: number, reversalTimeUs: number | null) => ({
    blocks: [
      { branch: choice, defaultBranch: 1, timeUs: 1000000 },
      { branch: nested, defaultBranch: 1, timeUs },
    ],
    reversalTimeUs,
  });
  expect(conditionalReversalPaths(source)).toEqual([
    row(0, 2, 1000000, 2000000),
    row(1, 0, 3000000, null),
    row(1, 1, 3000000, null),
  ]);
});

test('a reversal path follows a negative BPM placed ahead of its block only where #DEFAULT has it', async () => {
  const { conditionalReversalPaths } = await import('@be-music/chart-model');
  const reversals = (when: string, fallback: string) =>
    conditionalReversalPaths(
      parseBMS(
        [
          '#BPM 240',
          '#BPM01 -120',
          '#CONDITIONAL 3',
          '#WHEN AUTO==1',
          when,
          '#DEFAULT',
          fallback,
          '#ENDCONDITIONAL',
        ].join('\n'),
      ),
    )?.map((row) => row.reversalTimeUs);
  expect(reversals('#00208:01', '#00411:01')).toBeUndefined();
  expect(reversals('#00411:01', '#00208:01')).toEqual([2000000, 2000000]);
});

describe('resolveUndrawnControlFlow', () => {
  test('returns a chart without #CONDITIONAL as it is, one with #RANDOM included', () => {
    for (const text of ['#00111:01', '#RANDOM 2\n#IF 1\n#00111:01\n#ENDIF\n#ENDRANDOM\n#00211:02']) {
      const json = parseBMS(text);
      expect(resolveUndrawnControlFlow(json)).toBe(json);
    }
  });

  test('without a draw, gives the chart a play resolves to by default', () => {
    const json = parseBMS(`${CHART}\n#CONDITIONAL 4\n#DEFAULT\n#BPM01 180\n#00402:0.5\n#00408:01\n#ENDCONDITIONAL`);
    const before = structuredClone(json);
    const listed = resolveUndrawnControlFlow(json);
    expect(notes(listed)).toEqual(['1:11:01', '2:11:04', '3:11:05', '4:08:01']);
    // Apart from the play's note about the branches it does not evaluate.
    const { diagnostics: _diagnostics, ...played } = resolveBMSControlFlow(json);
    expect(listed).toEqual(played);
    expect(listed.bms.controlFlow).toEqual([]);
    expect(resolveUndrawnControlFlow(listed)).toBe(listed);
    // The library keeps, hashes and plays the source chart: it is left as it was, its blocks whole.
    expect(json).toEqual(before);
  });

  test('leaves out what a draw decides, inside and around a block, and still reads as unresolved', () => {
    const json = parseBMS(
      [
        '#00111:01',
        '#RANDOM 2',
        '#IF 1',
        '#CONDITIONAL 2',
        '#DEFAULT',
        '#00211:02',
        '#ENDCONDITIONAL',
        '#ENDIF',
        '#ENDRANDOM',
        '#CONDITIONAL 3',
        '#DEFAULT',
        '#00311:03',
        '#RANDOM 2',
        '#IF 2',
        '#00411:04',
        '#ENDIF',
        '#ENDRANDOM',
        '#ENDCONDITIONAL',
      ].join('\n'),
    );
    const listed = resolveUndrawnControlFlow(json);
    expect(notes(listed)).toEqual(['1:11:01', '3:11:03']);
    expect(listed.bms.controlFlow.filter((entry) => entry.kind === 'object')).toHaveLength(2);
    expect(notes(resolveUndrawnControlFlow(listed))).toEqual(notes(listed));
  });

  test('keeps the #OPTION declarations outside the blocks once, in file order', () => {
    const json = parseBMS(
      ['#OPTION 774:A', '#CONDITIONAL 1', '#DEFAULT', '#OPTION 774:B', '#ENDCONDITIONAL', '#OPTION 774:C'].join('\n'),
    );
    expect(json.bms.optionHeadersInControlFlow).toBe(true);
    const listed = resolveUndrawnControlFlow(json);
    expect(listed.bms.options).toEqual(resolveBMSControlFlow(json).bms.options);
    expect(listed.bms.optionHeadersInControlFlow).toBeUndefined();
  });
});
