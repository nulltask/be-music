import { describe, expect, test } from 'vite-plus/test';
import { parseBMS, parseBmson, resolveBMSControlFlowWithDraws } from '../../chart-parser/src/index.ts';
import { drawRandomOutcomes } from './control-flow.ts';
import { matchChartDocumentOutcome } from './fingerprint-compose.ts';
import { resolveChart } from './resolved-chart.ts';
import {
  computeChartFingerprint,
  createChartFingerprintDocument,
  createPlayFingerprintDocument,
  type BeMusicChartFingerprintDocument,
  type BeMusicPlayFingerprintDocument,
} from './fingerprint.ts';

const OPTIONS = { chartPath: undefined };

function chartOf(lines: readonly string[]) {
  const json = parseBMS(['#PLAYER 1', '#BPM 150', ...lines].join('\n'));
  return {
    json,
    document: createChartFingerprintDocument(json, OPTIONS),
    /** The play document of the outcome every `#RANDOM` of which draws `random()`. */
    play: (random: () => number): BeMusicPlayFingerprintDocument =>
      createPlayFingerprintDocument(resolveBMSControlFlowWithDraws(json, drawRandomOutcomes(json, random)), OPTIONS),
  };
}

/** `count` independent two-way `#RANDOM` blocks, one per measure. */
function randomBlocks(count: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    const measure = String(index + 2).padStart(3, '0');
    return ['#RANDOM 2', '#IF 1', `#${measure}12:01`, '#ELSE', `#${measure}13:0101`, '#ENDIF', '#ENDRANDOM'];
  }).flat();
}

describe('matchChartDocumentOutcome', () => {
  test('recognises every outcome of a chart document', () => {
    const chart = chartOf([
      '#00111:0101',
      '#RANDOM 3',
      '#IF 1',
      '#00212:01',
      '#ENDIF',
      '#IF 2',
      '#00213:0101',
      '#ENDIF',
    ]);
    expect('random' in chart.document).toBe(true);
    for (const value of [0, 0.4, 0.9]) {
      expect(
        matchChartDocumentOutcome(
          chart.document,
          chart.play(() => value),
        ),
      ).toBe('outcome');
    }
  });

  test('tells a bmson chart from a BMS chart whose #DEFEXRANK has the same value', () => {
    const bmson = parseBmson(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 150, judge_rank: 60, mode_hint: 'beat-7k' },
        sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 960 }] }],
      }),
    );
    const document = createChartFingerprintDocument(bmson, OPTIONS);
    const play = createPlayFingerprintDocument(bmson, OPTIONS);
    expect(document).toMatchObject({ judge: { bmson: '60' } });
    expect(matchChartDocumentOutcome(document, play)).toBe('outcome');
    expect(matchChartDocumentOutcome(document, { ...play, judge: { exRank: '60' } })).toBe('not-an-outcome');
  });

  test('refuses a play document the chart cannot resolve to', () => {
    const chart = chartOf(['#00111:0101', '#RANDOM 2', '#IF 1', '#00212:01', '#ELSE', '#00213:0101', '#ENDIF']);
    const outcome = chart.play(() => 0);
    // An outcome with one note fewer, with a note moved, and the play document of another chart.
    const emptied = { ...outcome, notes: outcome.notes.slice(1) };
    const moved = {
      ...outcome,
      notes: outcome.notes.map((note, index) => (index === 0 ? { ...note, p: '1/3' } : note)),
    };
    const other = chartOf(['#00111:01']).play(() => 0);
    for (const document of [emptied, moved, other]) {
      expect(matchChartDocumentOutcome(chart.document, document)).toBe('not-an-outcome');
    }
  });

  test('compares a chart without control flow with its own document', () => {
    const chart = chartOf(['#00111:0101']);
    expect('random' in chart.document).toBe(false);
    expect(
      matchChartDocumentOutcome(
        chart.document,
        chart.play(() => 0),
      ),
    ).toBe('outcome');
    expect(
      matchChartDocumentOutcome(
        chart.document,
        chartOf(['#00111:01']).play(() => 0),
      ),
    ).toBe('not-an-outcome');
  });

  test('finds an outcome among more combinations than the limit, and leaves a non-outcome there undecided', () => {
    // Twelve independent factors: 4096 combinations.
    const chart = chartOf(['#00111:0101', ...randomBlocks(12)]);
    let draw = 0;
    const outcome = chart.play(() => (draw++ % 3 === 0 ? 0 : 0.9));
    expect(matchChartDocumentOutcome(chart.document, outcome)).toBe('outcome');
    // Without composing every combination, a document that is no outcome cannot be told from one not found.
    const emptied = { ...outcome, notes: outcome.notes.slice(0, 2) };
    expect(matchChartDocumentOutcome(chart.document, emptied)).toBe('undecidable');
  });

  test('narrows to a leaf whose mine a note takes the place of', () => {
    const chart = chartOf([
      '#00111:0101',
      ...randomBlocks(3),
      '#RANDOM 2',
      '#IF 1',
      '#001D1:0A',
      '#ENDIF',
      '#ENDRANDOM',
    ]);
    expect(
      matchChartDocumentOutcome(
        chart.document,
        chart.play(() => 0),
        8,
      ),
    ).toBe('outcome');
  });

  test('gives up over the limit when the play document does not narrow the factors', () => {
    const chart = chartOf(['#00111:0101', ...randomBlocks(3)]);
    const outcome = chart.play(() => 0);
    expect(matchChartDocumentOutcome(chart.document, outcome, 8)).toBe('outcome');
    // Seven combinations allowed, eight needed; the narrowing still finds the one outcome.
    expect(matchChartDocumentOutcome(chart.document, outcome, 7)).toBe('outcome');
    expect(matchChartDocumentOutcome(chart.document, { ...outcome, notes: [] }, 7)).toBe('undecidable');
    expect(matchChartDocumentOutcome(chart.document, { ...outcome, notes: [] }, 8)).toBe('not-an-outcome');
  });

  test('decides nothing for an opaque factor or a chart document that cannot be read', () => {
    const chart = chartOf(['#00111:0101', ...randomBlocks(1)]);
    const outcome = chart.play(() => 0);
    const document = chart.document as BeMusicChartFingerprintDocument;
    const opaque = { ...document, random: [...document.random, { opaque: 'ab' }] };
    expect(matchChartDocumentOutcome(opaque, outcome)).toBe('undecidable');
    const broken = { ...document, random: [{ random: '2', branches: [{ values: ['1'], add: { notes: [{}] } }] }] };
    expect(matchChartDocumentOutcome(broken as never, outcome)).toBe('undecidable');
  });

  // Lanes a keyboard declaration packs and a foot pedal are read from the whole chart, but what a branch holds decides them.
  const branch = (first: readonly string[], second: readonly string[]) => [
    '#RANDOM 2',
    '#IF 1',
    ...first,
    '#ELSE',
    ...second,
    '#ENDIF',
    '#ENDRANDOM',
  ];
  test.each([
    ['#4K', ['#4K', '#00111:0101', '#00115:01', ...branch(['#00212:01'], ['#00214:0101'])], undefined],
    ['#6K', ['#6K', '#00111:0101', '#00119:01', ...branch(['#00218:01'], ['#00213:0101'])], undefined],
    ['#8K', ['#8K', '#00116:0101', '#00119:01', ...branch(['#00218:01'], ['#00213:0101'])], undefined],
    [
      '#4K with a lane it leaves out',
      ['#4K', '#00111:01', ...branch(['#00213:01', '#00212:01'], ['#00216:01'])],
      undefined,
    ],
    [
      '#4K long notes',
      ['#4K', '#LNTYPE 1', '#00151:01', '#00155:0101', ...branch(['#00251:01'], ['#00351:01'])],
      undefined,
    ],
    ['26 in a branch', ['#00111:01', ...branch(['#00226:01'], ['#00212:01'])], 'song.bms'],
    [
      '26 outside, a 2P key in a branch',
      ['#00111:01', '#00126:01', ...branch(['#00221:01'], ['#00212:01'])],
      'song.bms',
    ],
    ['26 outside, the only 1P key in a branch', ['#00126:01', ...branch(['#00211:01'], ['#00216:01'])], 'song.bms'],
    ['17 in a branch', ['#00111:01', ...branch(['#00217:01'], ['#00212:01'])], 'FP/song.bms'],
    [
      '17 outside, 26 in a branch',
      ['#00111:01', '#00117:0101', ...branch(['#00226:01'], ['#00212:01'])],
      'FP/song.bms',
    ],
    [
      '17 outside, a 2P key in a branch',
      ['#00111:01', '#00117:0101', ...branch(['#00221:01'], ['#00212:01'])],
      'FP/song.bms',
    ],
    [
      'an #LNOBJ beside a note',
      ['#LNOBJ ZZ', '#00111:01', '#00211:01', ...branch(['#00211:ZZ', '#00311:ZZ'], ['#00311:ZZ'])],
      'song.bms',
    ],
    [
      'a note beside an #LNOBJ',
      ['#LNOBJ ZZ', '#00111:01', '#00211:ZZ', ...branch(['#00211:01'], ['#00311:ZZ'])],
      'song.bms',
    ],
    ['a #BPMxx that is no number', ['#00108:01', '#00211:01', ...branch(['#BPM01 fast'], ['#BPM01 240'])], 'song.bms'],
    ['PMS 16 in a branch', ['#00122:01', ...branch(['#00216:01'], ['#00218:01'])], 'song.pms'],
    ['PMS 22 in both', ['#00122:01', '#00119:01', ...branch(['#00222:01'], ['#00212:01'])], 'song.pms'],
    ['PMS 22 in a branch, no 16-19', ['#00111:01', ...branch(['#00222:01'], ['#00212:01'])], 'song.pms'],
    ['17 without a pedal path', ['#00111:01', ...branch(['#00217:01'], ['#00212:01'])], 'song.bms'],
  ])('composes the lanes of every outcome: %s', (_, lines, chartPath) => {
    const json = parseBMS(['#PLAYER 1', '#BPM 150', ...lines].join('\n'));
    const document = createChartFingerprintDocument(json, { chartPath });
    expect('random' in document).toBe(true);
    for (const value of [0, 0.9]) {
      const resolved = resolveBMSControlFlowWithDraws(
        json,
        drawRandomOutcomes(json, () => value),
      );
      const play = createPlayFingerprintDocument(resolved, { chartPath });
      expect(matchChartDocumentOutcome(document, play)).toBe('outcome');
      const played = resolveChart(resolved, { chartPath });
      expect(play.footPedalChannel).toBe(played.footPedalChannel);
      expect(play.laneMode).toBe(played.playVariant);
    }
  });

  test('leaves a keyboard declared inside a branch undecided', () => {
    const chart = chartOf(['#00111:0101', '#00114:01', ...branch(['#4K'], ['#00212:01'])]);
    for (const value of [0, 0.9])
      expect(
        matchChartDocumentOutcome(
          chart.document,
          chart.play(() => value),
        ),
      ).toBe('undecidable');
  });

  test('leaves a PMS chart undecided whose 16-19 move in one branch only', () => {
    const json = parseBMS(['#BPM 150', '#00116:01', ...branch(['#00222:01'], ['#00212:01'])].join('\n'));
    const chartPath = 'song.pms';
    const document = createChartFingerprintDocument(json, { chartPath });
    for (const [value, lane] of [
      [0, '24'],
      [0.9, '16'],
    ] as const) {
      const resolved = resolveBMSControlFlowWithDraws(
        json,
        drawRandomOutcomes(json, () => value),
      );
      const play = createPlayFingerprintDocument(resolved, { chartPath });
      expect(play.notes.map((note) => note.lane)).toContain(lane);
      expect(matchChartDocumentOutcome(document, play)).toBe('undecidable');
    }
  });

  test('names a foot pedal only for a chart some outcome of which can have one', () => {
    const lanes = (chartPath: string, ...lines: string[]) => {
      const document = createChartFingerprintDocument(parseBMS(lines.join('\n')), { chartPath });
      return (document as BeMusicChartFingerprintDocument).lanes;
    };
    const plain = branch(['#00212:01'], ['#00213:01']);
    expect(lanes('FP/song.bms', '#00111:01', ...plain)).toEqual({ extension: null, player3: false });
    // Every one of `11..19` is still 7 KEY, so `17` is the pedal; `#PLAYER 3` makes it a 9 KEY lane.
    const nineColumns = Array.from('123456789', (code) => `#0011${code}:01`);
    expect(lanes('FP/song.bms', ...nineColumns, ...plain)).toMatchObject({ footPedal: ['17'] });
    expect(lanes('FP/song.bms', '#PLAYER 3', ...nineColumns, ...plain)).not.toHaveProperty('footPedal');
    expect(lanes('FP/song.bms', '#00111:01', '#00117:01', '#00121:01', ...plain)).toEqual({
      extension: null,
      player3: false,
    });
    expect(lanes('FP/song.bms', '#00111:01', '#00117:01', ...branch(['#00226:01'], []))).toEqual({
      extension: null,
      footPedal: ['17', '26'],
      player3: false,
    });
  });

  test('names exactly the pedals the outcomes have', () => {
    const lanes = ['17', '26', '12', '22', '27', '19', '1A'];
    const player = ['#PLAYER 3', '#PLAYER 1'];
    const contents = [[], ...lanes.map((lane) => [`#002${lane}:01`]), ['#00217:01', '#00226:01'], [player[0]!]];
    const tops = [['#00111:01'], ['#00116:01'], ['#00111:01', '#00117:01'], ['#00111:01', '#00126:01']];
    // Every 1P lane of a 9-key chart but the last, which a branch may bring.
    tops.push(['11', '12', '13', '14', '15', '16', '17', '18'].map((lane) => `#001${lane}:01`));
    for (const top of tops) {
      for (const left of contents) {
        for (const right of contents) {
          const json = parseBMS(
            ['#BPM 150', ...top, ...branch(left, right), ...branch(['#00313:01'], ['#00317:01'])].join('\n'),
          );
          const chartPath = 'FP/song.bms';
          const pedals = new Set<string>();
          for (const first of [0, 0.9]) {
            for (const second of [0, 0.9]) {
              const values = [first, second];
              const draws = drawRandomOutcomes(json, () => values.shift() ?? 0);
              const played = resolveChart(resolveBMSControlFlowWithDraws(json, draws), { chartPath });
              if (played.footPedalChannel !== undefined) pedals.add(played.footPedalChannel);
            }
          }
          const document = createChartFingerprintDocument(json, { chartPath }) as BeMusicChartFingerprintDocument;
          expect(document.lanes.footPedal ?? [], [...top, '|', ...left, '|', ...right].join(' ')).toEqual(
            [...pedals].sort(),
          );
        }
      }
    }
  });

  test('keeps the fingerprint of a double-play chart whose every outcome has a 2P key', () => {
    const lines = ['#BPM 120', '#WAV01 a.wav', '#00111:01010101', '#00126:01000100'];
    const json = parseBMS([...lines, ...branch(['#00121:01'], ['#00122:01'])].join('\n'));
    expect(computeChartFingerprint(json, { chartPath: 'song/x.bms' })).toBe(
      'bmfp0:5cb701610b3038a94a93d46f45b9c8e4ec08113a8d36409613a7964d604e8c9c',
    );
  });

  test('composes a chart document written before foot pedals without one', () => {
    const json = parseBMS(['#00111:01', '#00126:01', ...branch(['#00212:01'], ['#00213:01'])].join('\n'));
    const document = createChartFingerprintDocument(json, OPTIONS) as BeMusicChartFingerprintDocument;
    const { footPedal, ...lanes } = document.lanes;
    expect(footPedal).toEqual(['26']);
    const { footPedalChannel, ...play } = createPlayFingerprintDocument(
      resolveBMSControlFlowWithDraws(
        json,
        drawRandomOutcomes(json, () => 0),
      ),
      OPTIONS,
    );
    expect(footPedalChannel).toBe('26');
    expect(matchChartDocumentOutcome({ ...document, lanes }, play)).toBe('outcome');
  });
});
