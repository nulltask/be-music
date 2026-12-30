import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, it } from 'vite-plus/test';
import { makeChartWith } from '../../../player-scene-model/src/test-support/library.ts';
import { fallbackPreviewKey, previewFileKey } from './preview-continue.ts';
import { resolvePreviewSounds } from './preview-voices.ts';

/** A chart in `track/` of a BGM hit and a keysound on `lane` (`#WAV01` `bgm`, `#WAV02` `key`). */
function entry(
  id: string,
  options: { lane?: string; key?: string; keyAt?: [number, number]; wavCmds?: string[]; bgmVolume?: string } = {},
) {
  const chartEntry = makeChartWith(id, 'track', { chartPath: `track/${id}.bms` }, { sourceId: 'src' });
  const chart = createEmptyJSON('bms');
  chart.metadata.bpm = 120;
  chart.measures = [{ index: 0, length: 1 }];
  chart.events = [
    { measure: 0, channel: '01', position: [0, 1], value: '01' },
    { measure: 0, channel: options.lane ?? '11', position: options.keyAt ?? [1, 2], value: '02' },
  ];
  chart.resources.wav = { '01': 'bgm.ogg', '02': options.key ?? 'key.wav' };
  if (options.wavCmds !== undefined) chart.bms.wavCmds = options.wavCmds;
  if (options.bgmVolume !== undefined)
    chart.events.unshift({ measure: 0, channel: '97', position: [0, 1], value: options.bgmVolume });
  chartEntry.chart = chart;
  return chartEntry;
}

function keyOf(chartEntry: ReturnType<typeof entry>, level = 1): string | undefined {
  const resolved = resolveChart(chartEntry.chart);
  return fallbackPreviewKey(chartEntry, resolved.sampleTriggers, resolvePreviewSounds(resolved), level);
}

describe('fallbackPreviewKey', () => {
  it('is equal for charts that sound the same, whatever lanes the notes are on', () => {
    expect(keyOf(entry('normal'))).toBe(keyOf(entry('hyper', { lane: '14' })));
    expect(keyOf(entry('normal'))).toBe(keyOf(entry('other-case', { key: 'KEY.WAV' })));
  });

  it('differs for another sound, another time or another level', () => {
    const base = keyOf(entry('normal'));
    expect(keyOf(entry('hyper', { key: 'snare.wav' }))).not.toBe(base);
    expect(keyOf(entry('hyper', { keyAt: [3, 4] }))).not.toBe(base);
    expect(keyOf(entry('hyper'), 0.5)).not.toBe(base);
  });

  it('differs for the same sound at another pitch, length or volume', () => {
    const base = keyOf(entry('normal'));
    const pitched = keyOf(entry('hyper', { wavCmds: ['00 02 72'] }));
    expect(pitched).not.toBe(base);
    expect(keyOf(entry('another', { wavCmds: ['00 02 72'] }))).toBe(pitched);
    expect(keyOf(entry('hyper', { wavCmds: ['02 02 100'] }))).not.toBe(base);
    expect(keyOf(entry('hyper', { wavCmds: ['01 02 50'] }))).not.toBe(base);
    expect(keyOf(entry('hyper', { bgmVolume: '80' }))).not.toBe(base);
  });

  it('differs for a synthesized sound whose gate lasts another time, though its definition is the same', () => {
    const synthesized = (bpm: number) => {
      const chartEntry = entry('bmd');
      const { chart } = chartEntry;
      chart.bms = { ...chart.bms, bmd: true };
      chart.metadata.bpm = bpm;
      chart.resources.wav = { '01': 'P0 N60 V100 G48' };
      chart.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];
      return keyOf(chartEntry);
    };
    expect(synthesized(120)).toBe(synthesized(120));
    expect(synthesized(240)).not.toBe(synthesized(120));
  });

  it('differs for another MIDI file or font, and is there for a chart of a MIDI file alone', () => {
    const withMIDI = (midiFile: string, soundFont?: string) => {
      const chartEntry = entry('midi');
      chartEntry.chart.bms = { ...chartEntry.chart.bms, midiFile, soundFont };
      return chartEntry;
    };
    const base = keyOf(withMIDI('song.mid'));
    expect(base).not.toBe(keyOf(entry('midi')));
    expect(keyOf(withMIDI('SONG.MID'))).toBe(base);
    expect(keyOf(withMIDI('other.mid'))).not.toBe(base);
    expect(keyOf(withMIDI('song.mid', 'own.sf2'))).not.toBe(base);
    const alone = withMIDI('song.mid');
    alone.chart.events = [];
    expect(keyOf(alone)).toBeDefined();
  });

  it('has no key without a trigger', () => {
    const chartEntry = entry('a');
    expect(fallbackPreviewKey(chartEntry, [], resolvePreviewSounds(resolveChart(chartEntry.chart)), 1)).toBeUndefined();
  });
});

describe('previewFileKey', () => {
  it('is the file a #PREVIEW names, under #PATH_WAV', () => {
    const a = entry('a');
    const b = entry('b');
    expect(previewFileKey(a, 'preview.ogg')).toBe(previewFileKey(b, 'Preview.ogg'));
    b.chart.bms.pathWAV = 'wav/';
    expect(previewFileKey(b, 'preview.ogg')).not.toBe(previewFileKey(a, 'preview.ogg'));
    expect(previewFileKey(a, undefined)).toBeUndefined();
  });
});
