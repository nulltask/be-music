import { parseChart } from '@be-music/chart-parser';
import { createEmptyJSON } from '@be-music/chart-source';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import { beatorajaChartTextOf } from '../scene-frame.ts';
import { selectChartFacts } from './chart-facts.ts';

describe('select LN mode facts', () => {
  test('reads BMS and bmson chart modes through the shared chart resolver', () => {
    for (const format of ['bms', 'bmson'] as const) {
      for (const mode of [1, 2, 3]) {
        const chart = createEmptyJSON(format);
        chart.bms.displayBPM = '150';
        if (format === 'bms') chart.bms.lnMode = mode;
        else chart.bmson.info.lnType = mode;
        const entry: LibraryChart = {
          id: `${format}-${mode}`,
          sourceId: 'source',
          sourceLabel: 'Source',
          sourceKind: 'directory',
          chartPath: 'chart.bms',
          directoryLabel: '',
          fileLabel: 'chart.bms',
          title: 'Chart',
          totalNotes: 0,
          chart,
        };
        expect(selectChartFacts(entry).mainBPM).toBe(150);
        expect(selectChartFacts(entry).bpmRange).toEqual({ min: 150, max: 150 });
        expect(selectChartFacts(entry).lnMode).toBe(mode);
      }
    }
  });
});

test('reads the facts and texts again once the entry takes another parsed chart', () => {
  const placeholder = createEmptyJSON('bms');
  placeholder.metadata.bpm = 99;
  const entry: LibraryChart = {
    id: 'registry:chart',
    sourceId: 'source',
    sourceLabel: 'Source',
    sourceKind: 'files',
    chartPath: 'chart.bms',
    directoryLabel: '',
    fileLabel: 'chart.bms',
    title: 'Listed',
    totalNotes: 0,
    chart: placeholder,
  };
  const before = selectChartFacts(entry);
  expect(before.bpmRange).toEqual({ min: 99, max: 99 });
  expect(before.lengthSeconds).toBe(0);
  expect(before.traits.stop).toBe(false);
  expect(beatorajaChartTextOf(entry)?.title).toBe('Listed');
  expect(selectChartFacts(entry)).toBe(before);

  const read = parseChart('#BPM 150\n#WAV01 a.wav\n#STOP01 48\n#00111:0101\n#00209:01\n#00311:0101', 'bms');
  Object.assign(entry, { chart: read, title: 'Read' });
  const after = selectChartFacts(entry);
  expect(after.bpmRange).toEqual({ min: 150, max: 150 });
  expect(after.lengthSeconds).toBeGreaterThan(0);
  expect(after.traits.stop).toBe(true);
  expect(beatorajaChartTextOf(entry)?.title).toBe('Read');
});

test('reads the #DEFAULT branches of #CONDITIONAL blocks', () => {
  const entryOf = (text: string): LibraryChart => ({
    id: text,
    sourceId: 'source',
    sourceLabel: 'Source',
    sourceKind: 'directory',
    chartPath: 'chart.bms',
    directoryLabel: '',
    fileLabel: 'chart.bms',
    title: 'Chart',
    totalNotes: 0,
    chart: parseChart(text, 'bms'),
  });
  const header = '#BPM 240\n#WAV01 a.wav\n#STOP01 48\n#LNTYPE 1\n#00111:01010101';
  const headers = ['#RANK 0', '#TOTAL 500', '#LNMODE 2'];
  const lines = [...headers, '#00218:0101', '#00303:F0', '#00309:01', '#00451:01000001', '#00403:78'].join('\n');
  const read = (text: string) => {
    const facts = selectChartFacts(entryOf(text));
    const { playVariant, traits, noteBreakdown, density, lengthSeconds, bpmRange, mainBPM } = facts;
    const { judgeRank, total, lnMode } = facts;
    const measured = { playVariant, traits, noteBreakdown, density, lengthSeconds, bpmRange, mainBPM };
    return { ...measured, judgeRank, total, lnMode };
  };
  const inBlock = read(`${header}\n#CONDITIONAL 2\n#DEFAULT\n${lines}\n#ENDCONDITIONAL`);
  expect(inBlock).toEqual(read(`${header}\n${lines}`));
  expect(inBlock.noteBreakdown).toEqual({ normal: 6, ln: 1, scratch: 0, bss: 0 });
  expect(inBlock.traits.stop).toBe(true);
  expect(inBlock).toMatchObject({ judgeRank: 0, total: 500, lnMode: 2 });
  expect(read(`${header}\n#CONDITIONAL 2\n#WHEN MISS>=1\n${lines}\n#ENDCONDITIONAL`)).toEqual(read(header));
});

test('cuts the BPM range to whole BPM, and reads #DEFEXRANK over #RANK', () => {
  const entryOf = (source: string): LibraryChart => ({
    id: source,
    sourceId: 'source',
    sourceLabel: 'Source',
    sourceKind: 'files',
    chartPath: 'chart.bms',
    directoryLabel: '',
    fileLabel: 'chart.bms',
    title: 'Chart',
    totalNotes: 0,
    chart: parseChart(source, 'bms'),
  });
  const facts = selectChartFacts(entryOf('#BPM 150.9\n#BPM01 99.5\n#RANK 1\n#DEFEXRANK 120\n#00108:01\n#00111:01'));
  expect(facts.bpmRange).toEqual({ min: 99, max: 150 });
  expect(facts.judgeRank).toBe(120);
  expect(selectChartFacts(entryOf('#BPM 150\n#RANK 1\n#00111:01')).judgeRank).toBe(1);
});
