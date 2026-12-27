import { parseChart } from '@be-music/chart-parser';
import { resolveChart, type ResolvedChart } from '@be-music/chart-model';
import { describe, expect, it } from 'vite-plus/test';
import {
  beatorajaChartTraits,
  beatorajaPlayChartFacts,
  beatorajaPlayChartTraits,
  computeBeatorajaLastNoteBeats,
} from './play-facts.ts';

function chartOf(...lines: string[]): ResolvedChart {
  return resolveChart(parseChart(['#BPM 120', ...lines].join('\n'), 'bms'));
}

/** Resolved as 9 KEY, whose keys 6 to 9 are on `22` to `25`. */
function pmsOf(...lines: string[]): ResolvedChart {
  return resolveChart(parseChart(['#BPM 120', ...lines].join('\n'), 'bms'), { chartPath: 'chart.pms' });
}

/** A bmson chart whose notes are `[lane, pulse, length]`, 240 pulses a beat. */
function bmsonOf(notes: readonly (readonly [x: number, y: number, l: number])[]): ResolvedChart {
  const info = { title: '', artist: '', genre: '', level: 1, init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' };
  const sound_channels = [{ name: 'a.wav', notes: notes.map(([x, y, l]) => ({ x, y, l, c: false })) }];
  return resolveChart(parseChart(JSON.stringify({ version: '1.0.0', info, sound_channels }), 'bmson'));
}

describe('beatorajaChartTraits', () => {
  it('finds the long notes of every format, not only those on the `5x` channels', () => {
    const longNote = (chart: ResolvedChart) => beatorajaChartTraits(chart).longNote;
    expect(longNote(chartOf('#LNTYPE 1', '#00151:0101'))).toBe(true);
    expect(longNote(chartOf('#LNOBJ ZZ', '#00111:01ZZ'))).toBe(true);
    expect(longNote(bmsonOf([[1, 0, 480]]))).toBe(true);
    expect(longNote(bmsonOf([[1, 0, 0]]))).toBe(false);
    // An end without a start holds nothing.
    expect(longNote(chartOf('#LNOBJ ZZ', '#00111:01'))).toBe(false);
  });

  it('has a BPM change where the whole BPMs differ, and a STOP where the chart stands still', () => {
    const traits = (...lines: string[]) => {
      const { bpmChange, stop } = beatorajaChartTraits(chartOf('#00111:01', ...lines));
      return [bpmChange, stop];
    };
    expect(traits('#BPM01 120.5', '#00108:01')).toEqual([false, false]);
    expect(traits('#BPM01 121', '#00108:01')).toEqual([true, false]);
    // `03` naming the BPM the chart has.
    expect(traits('#00103:78')).toEqual([false, false]);
    expect(traits('#STOP01 48', '#00109:01')).toEqual([false, true]);
    expect(traits('#00109:01')).toEqual([false, false]);
  });

  it('has a BGA where the header names images', () => {
    expect(beatorajaChartTraits(chartOf('#BMP01 a.bmp', '#00111:01')).bga).toBe(true);
    expect(beatorajaChartTraits(chartOf('#00104:01', '#00111:01')).bga).toBe(false);
  });
});

describe('beatorajaPlayChartTraits', () => {
  it('reads the traits off the channels and the header', () => {
    expect(
      beatorajaPlayChartTraits(
        chartOf(
          '#STAGEFILE s.png',
          '#BMP01 a.bmp',
          '#STOP01 48',
          '#00151:0101',
          '#00103:7F00',
          '#00109:0100',
          '#00199:0100',
        ),
      ),
    ).toEqual({
      longNote: true,
      bpmChange: true,
      stop: true,
      text: true,
      bga: true,
      stageFile: true,
      banner: false,
      backBMP: false,
    });
    expect(beatorajaPlayChartTraits(chartOf('#00111:01'))).toEqual({
      longNote: false,
      bpmChange: false,
      stop: false,
      text: false,
      bga: false,
      stageFile: false,
      banner: false,
      backBMP: false,
    });
  });

  it('has no BPM change and no STOP in a play held at one BPM', () => {
    const chart = chartOf('#STOP01 48', '#00103:7F00', '#00109:0100', '#00151:0101');
    expect(beatorajaPlayChartTraits(chart, 120)).toMatchObject({ bpmChange: false, stop: false, longNote: true });
  });
});

describe('computeBeatorajaLastNoteBeats', () => {
  it("finds each side's last note, long notes included and BGM, mines and empty slots left out", () => {
    expect(computeBeatorajaLastNoteBeats(chartOf('#00111:0100', '#00221:0001', '#00351:0100', '#00501:01'))).toEqual({
      1: 12,
      2: 10,
    });
    expect(computeBeatorajaLastNoteBeats(chartOf('#00101:01', '#002D1:01'))).toEqual({});
  });

  it('places the last notes by the length of their measure', () => {
    expect(computeBeatorajaLastNoteBeats(chartOf('#00102:0.5', '#00202:1.5', '#00111:0001', '#00221:0001'))).toEqual({
      1: 5,
      2: 9,
    });
  });

  it('ends a long note where its end is, whatever writes it', () => {
    expect(computeBeatorajaLastNoteBeats(chartOf('#LNOBJ ZZ', '#00111:01ZZ'))).toEqual({ 1: 6 });
    expect(computeBeatorajaLastNoteBeats(bmsonOf([[1, 0, 480]]))).toEqual({ 1: 2 });
  });

  it('ends the nine keys of a PMS chart as one side, and a foot pedal chart with its pedal', () => {
    expect(computeBeatorajaLastNoteBeats(pmsOf('#00111:01', '#00222:01'))).toEqual({ 1: 8 });
    const pedal = parseChart(['#BPM 120', '#00111:01', '#00226:01'].join('\n'), 'bms');
    const chart = resolveChart(pedal, { playVariant: '7', recordedLaneMode: 'FOOTPEDAL' });
    expect(chart.footPedalChannel).toBe('26');
    expect(computeBeatorajaLastNoteBeats(chart)).toEqual({ 1: 8 });
  });

  it('places the notes of a play held at one BPM by their own time', () => {
    // 240 BPM from beat 4: beat 8 comes at 3 seconds, which 120 BPM puts at beat 6.
    const chart = chartOf('#00111:01', '#00103:F0', '#00221:01');
    expect(computeBeatorajaLastNoteBeats(chart, 120)).toEqual({ 1: 4, 2: 6 });
  });
});

describe('beatorajaPlayChartFacts', () => {
  it('reads the header and the distribution, and the BPM range when asked', () => {
    const chart = chartOf('#PLAYLEVEL 11', '#00103:F0', '#00203:3C');
    const facts = beatorajaPlayChartFacts(chart, { mainBPM: 240, bpmSegments: [{ timeMs: 0, bpm: 120 }] });
    expect(facts.bpm).toBe(120);
    expect(facts.mainBPM).toBe(240);
    expect(facts.bpmSegments).toEqual([{ timeMs: 0, bpm: 120 }]);
    expect(facts.playLevel).toBe(11);
    expect(facts.minBPM).toBe(60);
    expect(facts.maxBPM).toBe(240);
    expect(beatorajaPlayChartFacts(undefined, undefined)).toEqual({ bpm: 0, minBPM: 0, maxBPM: 0 });
  });

  it('reads the one BPM of a play held at it', () => {
    const chart = chartOf('#PLAYLEVEL 11', '#00103:F0', '#00203:3C');
    expect(beatorajaPlayChartFacts(chart, { mainBPM: 240, bpmSegments: [{ timeMs: 0, bpm: 240 }] }, 120)).toEqual({
      bpm: 120,
      mainBPM: 120,
      minBPM: 120,
      maxBPM: 120,
      bpmSegments: [{ timeMs: 0, bpm: 120 }],
      playLevel: 11,
    });
  });

  it('hands on the scroll rate by chart time in ms, also in a play held at one BPM', () => {
    const chart = chartOf('#00111:01');
    const rateAtSeconds = (seconds: number): number => seconds * 2;
    for (const steadyBPM of [undefined, 120])
      expect(beatorajaPlayChartFacts(chart, undefined, steadyBPM, rateAtSeconds).scrollRateAt?.(1500)).toBe(3);
    expect(beatorajaPlayChartFacts(chart, undefined).scrollRateAt).toBeUndefined();
  });
});
