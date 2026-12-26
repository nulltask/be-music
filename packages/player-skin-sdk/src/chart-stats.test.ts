import { describe, expect, it } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { createEmptyJSON } from '@be-music/chart-source';
import { seedLibraryChartPlayVariant } from '@be-music/player-scene-model';
import {
  formatBPMRange,
  formatPlayVariantLabel,
  formatChartLength,
  resolveChartRowFacts,
  resolveChartStats,
  resolveChartTags,
} from './chart-stats.ts';

function chartEntry(source: string) {
  return { chart: parseChart(source, 'bms'), bpm: undefined };
}

const PLAIN = ['#BPM 120', '#WAV01 a.wav', '#00111:01010101', '#00211:01000000'].join('\n');

describe('resolveChartStats', () => {
  it('does not take FREE ZONE notes for long notes', () => {
    // BM98-era charts put FREE ZONE on channel 17: a fixed one-beat tail, judged by nobody.
    const stats = resolveChartStats(
      chartEntry(['#PLAYER 1', '#BPM 120', '#WAV01 a.wav', '#00111:01010101', '#00217:01010101'].join('\n')),
    );
    expect(stats.longNotes).toBe(0);
    expect(resolveChartTags(stats)).not.toContain('LN');
  });

  it('measures a steady chart up to its last note', () => {
    const stats = resolveChartStats(chartEntry(PLAIN));
    // Two 4/4 measures at 120 BPM: the last note sits on measure 2's downbeat, 4 seconds in.
    expect(stats.lengthSeconds).toBeCloseTo(4, 3);
    expect(stats.minBPM).toBe(120);
    expect(stats.maxBPM).toBe(120);
    expect(stats.longNotes).toBe(0);
    expect(stats.mines).toBe(0);
    expect(stats.stops).toBe(false);
    expect(resolveChartTags(stats)).toEqual([]);
  });

  it('counts the #DEFAULT branches of #CONDITIONAL blocks, and nothing a #RANDOM draw decides', () => {
    const plain = ['#BPM 240', '#LNTYPE 1', '#WAV01 a.wav', '#BPM01 480', '#00111:01010101', '#00211:01010101'];
    const block = (...lines: string[]) => ['#CONDITIONAL 4', '#WHEN MISS>=1', '#02011:01', ...lines, '#ENDCONDITIONAL'];
    const stats = resolveChartStats(
      chartEntry([...plain, ...block('#DEFAULT', '#00351:0101', '#009D1:01', '#00911:01')].join('\n')),
    );
    // Measure 9 starts after 9 s at 240 BPM; the last note outside the block ends the chart at 2.75 s.
    expect(stats.lengthSeconds).toBeCloseTo(9, 3);
    expect(resolveChartTags(stats)).toEqual(['LN', 'MINE']);
    const tempo = resolveChartStats(chartEntry([...plain, ...block('#DEFAULT', '#00108:01')].join('\n')));
    expect([tempo.minBPM, tempo.maxBPM]).toEqual([240, 480]);

    const drawn = ['#RANDOM 1', '#IF 1', ...block('#DEFAULT', '#00911:01'), '#ENDIF', '#ENDRANDOM'];
    expect(resolveChartStats(chartEntry([...plain, ...drawn].join('\n'))).lengthSeconds).toBeCloseTo(2.75, 3);
  });

  it('collects the tempo range, long notes, mines and stops', () => {
    const stats = resolveChartStats(
      chartEntry(
        [
          '#BPM 120',
          '#LNTYPE 1',
          '#WAV01 a.wav',
          '#STOP01 96',
          '#00111:01010101',
          '#00103:00F0',
          '#00109:0001',
          '#00151:01000100',
          '#001D2:00000001',
          '#00211:01000000',
        ].join('\n'),
      ),
    );
    expect(stats.minBPM).toBe(120);
    expect(stats.maxBPM).toBe(240);
    expect(stats.longNotes).toBe(1);
    expect(stats.mines).toBe(1);
    expect(stats.stops).toBe(true);
    expect(resolveChartTags(stats)).toEqual(['LN', 'STOP', 'MINE']);
  });

  it('caches per chart', () => {
    const entry = chartEntry(PLAIN);
    expect(resolveChartStats(entry)).toBe(resolveChartStats(entry));
  });
});

describe('resolveChartStats judgeRank', () => {
  it('names #RANK 0-4 and defaults to NORMAL', () => {
    expect(resolveChartStats(chartEntry(PLAIN)).judgeRank).toBe('NORMAL');
    expect(resolveChartStats(chartEntry(`#RANK 0\n${PLAIN}`)).judgeRank).toBe('VERY HARD');
    expect(resolveChartStats(chartEntry(`#RANK 1\n${PLAIN}`)).judgeRank).toBe('HARD');
    expect(resolveChartStats(chartEntry(`#RANK 3\n${PLAIN}`)).judgeRank).toBe('EASY');
    expect(resolveChartStats(chartEntry(`#RANK 4\n${PLAIN}`)).judgeRank).toBe('VERY EASY');
  });

  it('prefers #DEFEXRANK, printed as its value', () => {
    expect(resolveChartStats(chartEntry(`#RANK 1\n#DEFEXRANK 120\n${PLAIN}`)).judgeRank).toBe('120');
    expect(resolveChartStats(chartEntry(`#DEFEXRANK 99.50\n${PLAIN}`)).judgeRank).toBe('99.5');
  });

  it('falls back to NORMAL for a #RANK outside 0-4', () => {
    expect(resolveChartStats(chartEntry(`#RANK 7\n${PLAIN}`)).judgeRank).toBe('NORMAL');
  });
});

describe('formatChartLength', () => {
  it('prints m:ss', () => {
    expect(formatChartLength(125.4)).toBe('2:05');
    expect(formatChartLength(0)).toBe('0:00');
    expect(formatChartLength(Number.NaN)).toBe('0:00');
  });
});

describe('formatBPMRange', () => {
  it('prints one tempo or a range', () => {
    expect(formatBPMRange(150, 150)).toBe('150');
    expect(formatBPMRange(119.6, 240.2)).toBe('120-240');
    expect(formatBPMRange(0, 0)).toBe('-');
  });
});

describe('resolveChartRowFacts', () => {
  it('formats the notes, length, tempo and tags of a row', () => {
    const facts = resolveChartRowFacts({ ...chartEntry(PLAIN), totalNotes: 5 });
    expect(facts).toEqual({ notes: '5', length: '0:04', bpm: '120', tags: [] });
  });

  it('prefers catalog values to the placeholder chart, including tempo changes', () => {
    const facts = resolveChartRowFacts({
      ...chartEntry(PLAIN),
      totalNotes: 0,
      catalogStats: { noteCount: 444, durationMs: 98_913, bpm: { initial: 138, min: 120, max: 160 } },
    });
    expect(facts).toEqual({ notes: '444', length: '1:39', bpm: '120-160', tags: [] });
  });

  it('prints a dash for each missing value and keeps an explicit zero', () => {
    const entry = { ...chartEntry(PLAIN), totalNotes: 0 };
    expect(resolveChartRowFacts({ ...entry, catalogStats: {} })).toEqual({
      notes: '—',
      length: '—',
      bpm: '—',
      tags: [],
    });
    expect(resolveChartRowFacts({ ...entry, catalogStats: { noteCount: 0, durationMs: 0 } })).toEqual({
      notes: '0',
      length: '0:00',
      bpm: '—',
      tags: [],
    });
  });
});

describe('formatPlayVariantLabel', () => {
  it("names the chart's play variant", () => {
    expect(formatPlayVariantLabel({ chartPath: 'a.bms', chart: parseChart(PLAIN, 'bms') })).toBe('5 KEYS');
    const sevenKeys = [PLAIN, '#00118:01000000'].join('\n');
    expect(formatPlayVariantLabel({ chartPath: 'a.bms', chart: parseChart(sevenKeys, 'bms') })).toBe('7 KEYS');
  });

  it.each([
    ['#4K', '4 KEYS'],
    ['#6K', '6 KEYS'],
    ['#8K', '8 KEYS'],
  ])('names a keyboard declared with %s by its key count', (header, label) => {
    const chart = parseChart([header, PLAIN].join('\n'), 'bms');
    expect(formatPlayVariantLabel({ chartPath: 'a.bms', chart })).toBe(label);
  });

  it('names a foot pedal chart by what it is played with, on either pedal channel', () => {
    const chart = parseChart('#BPM 120\n#00111:01\n#00126:01', 'bms');
    expect(formatPlayVariantLabel({ chartPath: 'a.bms', chart })).toBe('7K+PEDAL');
    // 17 is the pedal in a file named for one, and the FREE ZONE in any other: the path decides, not the first answer.
    const zone = parseChart('#BPM 120\n#00111:01\n#00118:01\n#00117:01', 'bms');
    expect(formatPlayVariantLabel({ chartPath: 'a.bms', chart: zone })).toBe('7 KEYS');
    expect(formatPlayVariantLabel({ chartPath: 'a_fp.bms', chart: zone })).toBe('7K+PEDAL');
    const doublePlay = parseChart('#BPM 120\n#PLAYER 3\n#00111:01\n#00118:01\n#00121:01\n#00126:01', 'bms');
    expect(formatPlayVariantLabel({ chartPath: 'a.bms', chart: doublePlay })).toBe('14 KEYS');
  });

  it('names the variant a loader recorded for a chart not read yet, as a catalog row', () => {
    // A Registry catalog row's chart has no events until it is read; the catalog says it is a 7-key chart.
    const row = { chartPath: 'registry/a.bms', chart: createEmptyJSON('bms') };
    seedLibraryChartPlayVariant(row, '7');
    expect(formatPlayVariantLabel(row)).toBe('7 KEYS');
  });
});
