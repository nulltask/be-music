import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { buildTestMIDIFile } from '../../audio-synth/src/test-midi-file.ts';
import { buildTestSoundFont } from '../../audio-synth/src/test-sound-font.ts';
import { renderChartMIDIFile } from './midi-file.ts';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'be-music-midi-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const song = buildTestMIDIFile({ notes: [{ beat: 0, beats: 1, note: 69 }] });

function chart(midiFile?: string, soundFont?: string): BeMusicJSON {
  const json = createEmptyJSON('bms');
  if (midiFile !== undefined) json.bms.midiFile = midiFile;
  if (soundFont !== undefined) json.bms.soundFont = soundFont;
  return json;
}

function options(warnings: string[] = []) {
  return {
    sampleRate: 22050,
    baseDir: dir,
    onWarning: (message: string) => warnings.push(message),
    loadDefaultSoundFont: vi.fn(async (): Promise<Uint8Array | undefined> => buildTestSoundFont()),
  };
}

describe('renderChartMIDIFile', () => {
  test('is undefined, and loads nothing, for a chart that names no MIDI file', async () => {
    const source = options();
    expect(await renderChartMIDIFile(chart(), source)).toBeUndefined();
    expect(source.loadDefaultSoundFont).not.toHaveBeenCalled();
  });

  test('renders the file from the chart’s folder, whichever way its path is written', async () => {
    await mkdir(join(dir, 'music'));
    await writeFile(join(dir, 'music', 'song.mid'), song);
    const warnings: string[] = [];
    const sound = await renderChartMIDIFile(chart('music\\song.mid'), options(warnings));
    expect(sound?.sampleRate).toBe(22050);
    expect(sound!.left.length / 22050).toBeGreaterThan(0.5);
    expect(warnings).toEqual([]);
  });

  test('finds the file beside the parent of a chart kept in a sub-folder', async () => {
    await writeFile(join(dir, 'song.mid'), song);
    await mkdir(join(dir, 'another'));
    const source = { ...options(), baseDir: join(dir, 'another') };
    expect(await renderChartMIDIFile(chart('song.mid'), source)).toBeDefined();
  });

  test('uses the chart’s #SOUNDFONT before the default font', async () => {
    await writeFile(join(dir, 'song.mid'), song);
    await writeFile(join(dir, 'chart.sf2'), buildTestSoundFont());
    const source = options();
    expect(await renderChartMIDIFile(chart('song.mid', 'chart.sf2'), source)).toBeDefined();
    expect(source.loadDefaultSoundFont).not.toHaveBeenCalled();
  });

  test('renders the same file with the same font once', async () => {
    await writeFile(join(dir, 'song.mid'), song);
    await writeFile(join(dir, 'chart.sf2'), buildTestSoundFont());
    const first = await renderChartMIDIFile(chart('song.mid', 'chart.sf2'), options());
    expect(await renderChartMIDIFile(chart('song.mid', 'chart.sf2'), options())).toBe(first);
    await writeFile(join(dir, 'song.mid'), buildTestMIDIFile({ notes: [{ beat: 1, beats: 1, note: 69 }] }));
    expect(await renderChartMIDIFile(chart('song.mid', 'chart.sf2'), options())).not.toBe(first);
  });

  test('warns about a missing file without loading a font for it', async () => {
    const warnings: string[] = [];
    const source = options(warnings);
    expect(await renderChartMIDIFile(chart('missing.mid'), source)).toBeUndefined();
    expect(source.loadDefaultSoundFont).not.toHaveBeenCalled();
    expect(warnings).toEqual(['The MIDI file missing.mid was not found: the chart plays without it.']);
  });

  test('warns about a file that is not MIDI', async () => {
    await writeFile(join(dir, 'broken.mid'), new Uint8Array([1, 2, 3, 4]));
    const warnings: string[] = [];
    expect(await renderChartMIDIFile(chart('broken.mid'), options(warnings))).toBeUndefined();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^The MIDI file broken\.mid could not be played: /u);
  });

  test('warns when no font can be loaded', async () => {
    await writeFile(join(dir, 'song.mid'), song);
    const warnings: string[] = [];
    const source = { ...options(warnings), loadDefaultSoundFont: async () => undefined };
    expect(await renderChartMIDIFile(chart('song.mid'), source)).toBeUndefined();
    expect(warnings.at(-1)).toBe('No SoundFont is available: the chart plays without its MIDI file song.mid.');
  });

  test('stops when the play is given up', async () => {
    await writeFile(join(dir, 'song.mid'), buildTestMIDIFile({ notes: [{ beat: 0, beats: 40, note: 69 }] }));
    const controller = new AbortController();
    const source = {
      ...options(),
      signal: controller.signal,
      loadDefaultSoundFont: async () => {
        setImmediate(() => controller.abort());
        return buildTestSoundFont();
      },
    };
    await expect(renderChartMIDIFile(chart('song.mid'), source)).rejects.toThrow();
  });
});
