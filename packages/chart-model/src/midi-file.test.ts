import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { isBmsBGMVolumeChangeChannel, playsAtKeysoundVolume } from './index.ts';
import { createMIDIFileEvent, midiFileSampleKey, resolveChartMIDIFile } from './midi-file.ts';

describe('resolveChartMIDIFile', () => {
  test('is undefined for a chart that names none', () => {
    const chart = createEmptyJSON('bms');
    expect(resolveChartMIDIFile(chart)).toBeUndefined();
    chart.bms.midiFile = '  ';
    expect(resolveChartMIDIFile(chart)).toBeUndefined();
  });

  test('gives the file and the chart’s #SOUNDFONT', () => {
    const chart = createEmptyJSON('bms');
    chart.bms.midiFile = ' music\\song.mid ';
    expect(resolveChartMIDIFile(chart)).toEqual({ path: 'music\\song.mid' });
    chart.bms.soundFont = 'piano.sf2';
    expect(resolveChartMIDIFile(chart)).toEqual({ path: 'music\\song.mid', soundFont: 'piano.sf2' });
  });
});

describe('createMIDIFileEvent', () => {
  test('is a background object of its stage at the start of the chart, under a key no #WAVxx has', () => {
    const event = createMIDIFileEvent(2);
    expect(event).toMatchObject({ measure: 0, position: [0, 1], value: midiFileSampleKey(2) });
    expect(midiFileSampleKey()).toBe(midiFileSampleKey(0));
    expect(midiFileSampleKey().length).toBeGreaterThan(2);
    expect(playsAtKeysoundVolume(event.channel, event)).toBe(false);
    expect(isBmsBGMVolumeChangeChannel(event.channel)).toBe(false);
  });
});
