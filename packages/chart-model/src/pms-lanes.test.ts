import { parseBMS } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { countScoredNotes, resolveChart } from './resolved-chart.ts';
import { pmsStdChannelOf, unifyPMSLanes } from './pms-lanes.ts';

const MIXED = ['#BPM 120', '#00116:01', '#00217:01', '#00318:01', '#00419:01', '#00522:01'];
const chartOf = (lines: readonly string[]) => parseBMS(lines.join('\n'));
const channelsOf = (lines: readonly string[], chartPath: string) =>
  resolveChart(chartOf(lines), { chartPath }).notes.map((note) => note.channel);

describe('pmsStdChannelOf', () => {
  test.each([
    ['18', '22'],
    ['19', '23'],
    ['16', '24'],
    ['17', '25'],
    ['38', '42'],
    ['56', '64'],
    ['d7', 'E5'],
    ['15', undefined],
    ['22', undefined],
    ['26', undefined],
    ['01', undefined],
  ])('%s is %s', (channel, expected) => expect(pmsStdChannelOf(channel)).toBe(expected));
});

describe('unifyPMSLanes', () => {
  test('plays 16-19 on keys 6 to 9 of a .pms chart that uses 22-25, as LR2 does', () => {
    expect(channelsOf(MIXED, 'chart.pms')).toEqual(['24', '25', '22', '23', '22']);
  });

  test('moves invisible objects, long notes and mines too', () => {
    const chart = resolveChart(chartOf(['#00122:01', '#00138:01', '#00156:0101', '#001D7:0A']), {
      chartPath: 'chart.pms',
    });
    expect(chart.invisibleNotes.map((note) => note.channel)).toEqual(['22']);
    expect(chart.notes.find((note) => note.kind === 'ln')?.channel).toBe('24');
    expect(chart.mines.map((note) => note.channel)).toEqual(['25']);
  });

  test('keeps one note where both layouts put one', () => {
    const chart = chartOf(['#00116:01', '#00124:02']);
    expect(channelsOf(['#00116:01', '#00124:02'], 'chart.pms')).toEqual(['24']);
    expect(countScoredNotes(chart, { chartPath: 'chart.pms' }).notes).toBe(1);
  });

  test.each([
    ['a BME-type chart', ['#00111:01', '#00116:01', '#00118:01'], 'chart.pms'],
    ['a 9 KEY chart without .pms', MIXED, 'chart.bms'],
    ['a double-play chart', [...MIXED, '#00126:01'], 'chart.bme'],
  ])('leaves %s as it is', (_, lines, chartPath) => {
    const chart = chartOf(lines);
    expect(unifyPMSLanes(chart, chartPath)).toBe(chart);
  });

  test('moves the objects inside control flow and keeps the input', () => {
    const chart = chartOf(['#00122:01', '#RANDOM 2', '#IF 1', '#00216:01', '#ENDIF']);
    const moved = unifyPMSLanes(chart, 'chart.pms').bms.controlFlow.find((entry) => entry.kind === 'object');
    expect(moved).toMatchObject({ channel: '24', events: [{ channel: '24' }] });
    expect(chart.bms.controlFlow.find((entry) => entry.kind === 'object')).toMatchObject({ channel: '16' });
  });
});
