import { resolveBmsWAVResources } from '@be-music/chart-model';
import { describe, expect, test } from 'vite-plus/test';
import { caseInsensitiveLookup, parseChartBytes } from '../scan/analyze.ts';
import type { ChartFormat } from '../scan/chart-format.ts';
import { previewChart, withResolvedSounds } from './preview-chart.ts';

const parse = (text: string, format: ChartFormat = 'bms') =>
  parseChartBytes(format, new TextEncoder().encode(text)).chart;

/** The names the renderer looks for after the sounds of `chart` were resolved among `paths`, numbered in order. */
function soundsOf(text: string, paths: readonly string[], format: ChartFormat = 'bms') {
  const chart = withResolvedSounds(parse(text, format), `song/a.${format}`, caseInsensitiveLookup(paths), (path) => {
    const index = paths.indexOf(path);
    return index < 0 ? undefined : `${index}.wav`;
  });
  return { chart, sounds: resolveBmsWAVResources(chart) };
}

describe('previewChart', () => {
  test('takes the first branch of every #RANDOM, and leaves a chart without one alone', () => {
    const text = '#WAV01 a.wav\n#RANDOM 2\n#IF 1\n#00111:01\n#ENDIF\n#IF 2\n#00211:01\n#ENDIF\n#ENDRANDOM';
    const events = () => previewChart(parse(text)).events.map((event) => event.measure);
    expect(events()).toEqual([1]);
    expect(events()).toEqual(events());
    const plain = parse('#WAV01 a.wav\n#00111:01');
    expect(previewChart(plain)).toBe(plain);
  });
});

describe('withResolvedSounds', () => {
  test('names each sound by the file it resolves to, whatever its case, folder or extension', () => {
    const { sounds } = soundsOf('#WAV01 KICK.WAV\n#WAV02 se\\hat.wav\n#WAV03 gone.wav\n#00111:010203', [
      'song/kick.wav',
      'song/SE/Hat.ogg',
    ]);
    expect(sounds).toEqual({ '01': '0.wav', '02': '1.wav' });
  });

  test('leaves the MIDI file out', () => {
    const chart = parse('#MIDIFILE song.mid\n#WAV01 a.wav\n#00111:01');
    expect(chart.bms.midiFile).toBe('song.mid');
    expect(withResolvedSounds(chart, 'song/a.bms', caseInsensitiveLookup([]), () => undefined).bms).not.toHaveProperty(
      'midiFile',
    );
  });

  test('applies #PATH_WAV once, and drops it from the chart', () => {
    const { chart, sounds } = soundsOf('#PATH_WAV se\n#WAV01 kick.wav\n#00111:01', ['song/se/kick.wav']);
    expect(sounds).toEqual({ '01': '0.wav' });
    expect(chart.bms.pathWAV).toBeUndefined();
  });

  test('keeps the flags of an #EXWAV before the new name', () => {
    const { chart, sounds } = soundsOf('#EXWAV01 pv -5000 -300 my kick.wav\n#00111:01', ['song/my kick.wav']);
    expect(sounds).toEqual({ '01': '0.wav' });
    expect(chart.bms.exWAV).toEqual({ '01': 'pv -5000 -300 0.wav' });
  });

  test('leaves the synthesizer definitions of a .bmd as they are', () => {
    const { sounds } = soundsOf('#WAV01 P0 N60 V100\n#WAV02 kick.wav\n#00111:0102', ['song/kick.wav'], 'bmd');
    expect(sounds).toEqual({ '01': 'P0 N60 V100', '02': '0.wav' });
  });
});
