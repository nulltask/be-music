import { describe, expect, test } from 'vite-plus/test';
import { parseBMS, resolveBMSControlFlowWithDraws } from '../../chart-parser/src/index.ts';
import { drawRandomOutcomes } from './control-flow.ts';
import { matchChartDocumentOutcome } from './fingerprint-compose.ts';
import {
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
});
