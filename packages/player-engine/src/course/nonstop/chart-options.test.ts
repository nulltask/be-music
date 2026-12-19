import { expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import { resolveChart, resolveChartOptionsAt } from '@be-music/chart-model';
import { placeNonstopChartOptions } from './chart-options.ts';
import { stitchNonstopCourse } from './compose.ts';

const chart = () =>
  parseBMS(
    '#BPM 120\n#OPTION 774:HI-SPEED_x0.77\n#CHANGEOPTION01 774:HI-SPEED_x100.00\n#CHANGEOPTION02 774:HI-SPEED_x0.25\n#001A6:01\n#002A6:02\n#00211:01\n#00411:01',
  );

test('FIT places timed operations without changing the authored spacing factor or source data', () => {
  const source = chart();
  const before = JSON.stringify(source);
  const result = placeNonstopChartOptions(
    resolveChart(source),
    { offsetSeconds: 10, rate: 2 },
    { start: 10, end: 13 },
    0,
  );
  expect(result.cues).toEqual([
    { timeUs: 10000000, state: { hiSpeed: 0.77 } },
    { timeUs: 11000000, state: { hiSpeed: 100 } },
    { timeUs: 12000000, state: { hiSpeed: 0.25 } },
  ]);
  expect(result.hasOperations).toBe(true);
  expect(JSON.stringify(source)).toBe(before);
});
test('a trimmed start seeds the last preceding selection and excludes the exact ownership end', () => {
  const result = placeNonstopChartOptions(
    resolveChart(chart()),
    { offsetSeconds: -1.5, rate: 2 },
    { start: 0, end: 0.5 },
    1,
  );
  expect(result.cues).toEqual([{ timeUs: 0, state: { hiSpeed: 100 } }]);
});
test('source reversal freezes its last accepted operation and does not include later source changes', () => {
  const source = chart();
  source.resources.bpm['01'] = -120;
  source.events.push({ measure: 1, channel: '08', position: [1, 2], value: '01' });
  const placed = placeNonstopChartOptions(
    resolveChart(source),
    { offsetSeconds: 0, rate: 1 },
    { start: 0, end: 10 },
    0,
  );
  expect(placed.cues.map((cue) => cue.state.hiSpeed)).toEqual([0.77, 100]);
});
test('diagnostics retain source and course time with stage ownership, including initial-only aliases', () => {
  const source = parseBMS(
    '#BPM 120\n#OPTION unknown:initial argument\n#CHANGEOPTION01 774:HSP-2.0\n#001A6:01\n#003A6:ZZ\n#004A6:YY',
  );
  const result = placeNonstopChartOptions(
    resolveChart(source),
    { offsetSeconds: -2, rate: 2 },
    { start: 0, end: 2 },
    3,
  );
  expect(result.hasOperations).toBe(false);
  expect(result.diagnostics).toEqual([
    { code: 'unsupported-option', declaration: 'unknown:initial argument', stage: 3, seconds: 0 },
    { code: 'initial-only-alias', declaration: '774:HSP-2.0', key: '01', stage: 3, sourceSeconds: 2, seconds: 0 },
    { code: 'missing-reference', key: 'ZZ', stage: 3, sourceSeconds: 6, seconds: 1 },
  ]);
});
test('composition owns each stage, releases speed for an empty stage and preserves a structured replay program', () => {
  const first = parseBMS('#BPM 120\n#OPTION 774:HI-SPEED_x0.77\n#00211:01\n#00411:01');
  const second = parseBMS(
    '#BPM 60\n#OPTION 774:HI-SPEED_x100.00\n#CHANGEOPTION01 774:HI-SPEED_x0.25\n#003A6:01\n#00211:01\n#00411:01',
  );
  const plain = parseBMS('#BPM 120\n#00211:01\n#00411:01');
  const result = stitchNonstopCourse([{ chart: first }, { chart: second }, { chart: plain }], {
    connections: ['cut-fit', 'cut'],
  });
  if (!result.ok) throw new Error(result.reason);
  const program = structuredClone(result.map.chartOptions!);
  const boundary = result.map.stages[1]!.windowStart;
  expect(result.map.stages[1]!.placement.rate).toBe(2);
  expect(resolveChartOptionsAt(program, 0)).toEqual({ hiSpeed: 0.77 });
  expect(resolveChartOptionsAt(program, Math.round(boundary * 1e6))).toEqual({ hiSpeed: 100 });
  expect(resolveChartOptionsAt(program, Math.round((boundary + 2) * 1e6))).toEqual({ hiSpeed: 0.25 });
  expect(resolveChartOptionsAt(program, Math.round(result.map.stages[2]!.windowStart * 1e6))).toEqual({});
  expect(JSON.parse(JSON.stringify(program))).toEqual(program);
});
test('unsupported-only and option-free courses do not invent effective display operations', () => {
  const source = parseBMS('#BPM 120\n#OPTION unknown:operation\n#00111:01');
  const result = stitchNonstopCourse([{ chart: source }], { connections: [] });
  if (!result.ok) throw new Error(result.reason);
  expect(result.map.chartOptions).toBeUndefined();
  expect(result.map.chartOptionDiagnostics).toMatchObject([{ code: 'unsupported-option', stage: 0 }]);
  delete source.bms.option;
  delete source.bms.options;
  const plain = stitchNonstopCourse([{ chart: source }], { connections: [] });
  if (!plain.ok) throw new Error(plain.reason);
  expect(plain.map.chartOptions).toBeUndefined();
  expect(plain.map.chartOptionDiagnostics).toBeUndefined();
});
test('a stage chart forcing RANDOM or gameplay CRAZY is diagnosed: one stitched play keeps one ruleset and arrangement', () => {
  const source = parseBMS('#BPM 120\n#OPTION 774:RANDOM_MIRROR\n#OPTION 774:CRAZY_HELLJUDGE\n#00211:01');
  const result = placeNonstopChartOptions(resolveChart(source), { offsetSeconds: 4, rate: 1 }, { start: 4, end: 8 }, 1);
  expect(result.hasOperations).toBe(false);
  expect(result.diagnostics).toEqual([
    { code: 'unsupported-option', declaration: '774:RANDOM_MIRROR', stage: 1, seconds: 4 },
    { code: 'unsupported-option', declaration: '774:CRAZY_HELLJUDGE', stage: 1, seconds: 4 },
  ]);
});

test('NONSTOP diagnoses a stage’s BASE-SPEED without changing the stitched chart clock', () => {
  const source = parseBMS('#BPM 120\n#OPTION 774:CRA-RHS3\n#00111:01');
  const result = stitchNonstopCourse([{ chart: source }], { connections: [] });
  if (!result.ok) throw new Error(result.reason);
  expect(result.map.stages[0]?.placement.rate).toBe(1);
  expect(result.map.chartOptionDiagnostics).toMatchObject([
    { code: 'unsupported-option', declaration: '774:CRA-RHS3', stage: 0 },
  ]);
});

test('HDX BGA placement changes with stage ownership, including a stage without a mode', () => {
  const stage = (option: string) => ({ chart: parseBMS(`#BPM 120\n${option}\n#00211:01\n#00411:01`) });
  const result = stitchNonstopCourse(
    [stage('#OPTION charatbeatHDX:BGAMODE 2'), stage(''), stage('#OPTION charatbeatHDX:BGAMODE 0')],
    { connections: ['cut', 'cut'] },
  );
  if (!result.ok) throw new Error(result.reason);
  const program = result.map.chartOptions!;
  expect(program.version).toBe(4);
  expect(
    result.map.stages.map(({ windowStart }) => resolveChartOptionsAt(program, Math.round(windowStart * 1e6)).bgaMode),
  ).toEqual([2, undefined, 0]);
});

// The modern 774 IDs in docs/research/chart-authored-options.md. Exercise the
// parser and NONSTOP placement together, including the initial-only families.
const families = [
  { prefix: 'HI-SPEED_', timed: true, values: ['x2.00'] },
  {
    prefix: 'CHANGE-HS_',
    timed: true,
    values:
      'OFF ACCEL BRAKE LINE NAZO NAZO2 RANDOM COMBO-UP COMBO-DN COMBO-RD LINENAZO WARP S-WARP LINE2 LINEACCEL CHAOS RANDOM2'.split(
        ' ',
      ),
  },
  {
    prefix: 'HIDDEN_',
    timed: true,
    values:
      'OFF HIDDEN HIDDEN2 HIDDEN3 SUDDEN SUDDEN2 SUDDEN3 M-SUDDEN HID-SUD HID-SUD2 HID-SUD3 MIST DEEPMIST BLINK BLINK2 STEALTH'.split(
        ' ',
      ),
  },
  { prefix: 'RANDOM_', timed: false, values: 'OFF MIRROR RANDOM RANDOM+ ALL ALL+'.split(' ') },
  { prefix: 'NOTES_', timed: false, values: 'OFF DOUBLE COPY DBLCOPY'.split(' ') },
  {
    prefix: 'CRAZY_',
    timed: true,
    values:
      'OFF STAR SPIN CLONE CLONE2 S-CLONE LINEMOVE LINEMOVE2 XWAVE XWAVE2 YWAVE YWAVE2 XYWAVE XYWAVE2 3DWAVE 3DWAVE2 HIDJUDGE DARK DARK2 REVERSE SMALL BIG FADEIN FADEOUT RD-SIZE'.split(
        ' ',
      ),
  },
  { prefix: 'CRAZY_', timed: false, values: 'GOOD2BAD GREAT2BAD HELLJUDGE ADDMINE'.split(' ') },
  { prefix: 'GAMELEVEL_', timed: false, values: 'BEGINNER NORMAL HYPER DANGER'.split(' ') },
  { prefix: 'EXTRA_', timed: false, values: 'OFF EASY HARD VERYHARD'.split(' ') },
];
for (const { prefix, timed, values } of families) {
  test.each(values)(`A6 774:${prefix}%s respects the stage boundary`, (value) => {
    const declaration = '774:' + prefix + value;
    const seed = timed && value === 'OFF' ? ['#OPTION 774:' + prefix + values[1]] : [];
    const source = parseBMS(
      ['#BPM 120', ...seed, '#CHANGEOPTION01 ' + declaration, '#001A6:01', '#00211:01', '#00411:01'].join('\n'),
    );
    const placed = placeNonstopChartOptions(
      resolveChart(source),
      { offsetSeconds: 4, rate: 2 },
      { start: 4, end: 8 },
      1,
    );
    if (!timed) {
      expect(placed.diagnostics).toMatchObject([
        { code: 'initial-only-option', declaration, stage: 1, seconds: 5, sourceSeconds: 2 },
      ]);
      expect(placed.hasOperations).toBe(false);
      return;
    }
    expect(placed.diagnostics).toEqual([]);
    if (value === 'OFF') {
      expect(placed.cues[0]?.state).not.toEqual({});
      expect(placed.cues[1]).toEqual({ timeUs: 5000000, state: {} });
      return;
    }
    expect(placed.cues[1]?.timeUs).toBe(5000000);
    expect(placed.hasOperations).toBe(true);
    const result = stitchNonstopCourse([{ chart: source }, { chart: parseBMS('#BPM 120\n#00211:01\n#00411:01') }], {
      connections: ['cut'],
    });
    if (!result.ok) throw new Error(result.reason);
    const boundary = Math.round(result.map.stages[1]!.windowStart * 1e6);
    const program = result.map.chartOptions!;
    expect(resolveChartOptionsAt(program, boundary - 1)).not.toEqual({});
    expect(resolveChartOptionsAt(program, boundary)).toEqual({});
  });
}
