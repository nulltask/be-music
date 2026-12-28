import { createMIDIFileEvent } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { buildTestMIDIFile } from '../../../audio-synth/src/test-midi-file.ts';
import { buildTestSoundFont } from '../../../audio-synth/src/test-sound-font.ts';
import type { BrowserAssetSource } from '../collection/types.ts';
import * as compute from '../compute/index.ts';
import {
  keepMIDIFilesOfTrack,
  loadMIDIFiles,
  planMIDIFiles,
  releaseMIDIFiles,
  type LoadMIDIFilesOptions,
} from './midi-file.ts';

/** One second of A4 at the file's 120 BPM, after half a second of silence. */
const SONG = buildTestMIDIFile({ notes: [{ beat: 1, beats: 2, note: 69 }] });

function chart(midiFile: string | undefined = 'song.mid', soundFont?: string): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 200;
  if (midiFile !== undefined) json.bms.midiFile = midiFile;
  if (soundFont !== undefined) json.bms.soundFont = soundFont;
  return json;
}

function source(files: Record<string, Uint8Array>): BrowserAssetSource {
  return { id: 'test', kind: 'folder', label: 'test', files: new Map(Object.entries(files)) } as never;
}

const audioContext = {
  sampleRate: 22_050,
  createBuffer: (count: number, length: number, sampleRate: number) => {
    const channels = Array.from({ length: count }, () => new Float32Array(length));
    return {
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: (channel: number) => channels[channel]!,
      copyToChannel: (data: Float32Array, channel: number) => channels[channel]!.set(data),
    } as unknown as AudioBuffer;
  },
};

/** Where the note starts: the first sample well above what is left of the reverb. */
function onsetSeconds(buffer: AudioBuffer): number {
  return buffer.getChannelData(0).findIndex((value) => Math.abs(value) > 0.03) / buffer.sampleRate;
}

function optionsOf(
  files: Record<string, Uint8Array>,
  overrides: Partial<LoadMIDIFilesOptions> = {},
): LoadMIDIFilesOptions & { fetchDefaultSoundFont: ReturnType<typeof vi.fn> } {
  return {
    audioContext,
    source: source(files),
    chartPath: 'track/a.bms',
    fetchDefaultSoundFont: vi.fn(async () => buildTestSoundFont()),
    ...overrides,
  } as never;
}

const renders = vi.spyOn(compute, 'runBrowserTask');
const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

beforeEach(() => {
  releaseMIDIFiles();
  renders.mockClear();
  warnings.mockClear();
});

afterEach(releaseMIDIFiles);

describe('planMIDIFiles', () => {
  test('plays the chart’s file from its start, at the play tempo when the pitch is kept', () => {
    const file = { path: 'song.mid' };
    const plan = { event: createMIDIFileEvent(), file, seconds: 0, rate: 1, skipSeconds: 0 };
    expect(planMIDIFiles(chart())).toEqual([plan]);
    expect(planMIDIFiles(chart(), { keepPitchTempo: 1.5 })).toEqual([{ ...plan, rate: 1.5 }]);
    expect(planMIDIFiles(createEmptyJSON('bms'))).toEqual([]);
  });

  test('plays each NONSTOP stage’s file from where the stage’s own time starts', () => {
    const placement = { measureOffset: 0, cut: 0, boundaryMeasure: 0, boundarySeconds: 0 };
    const file = { path: 's1/song.mid' };
    const nonstop = {
      stages: [
        { placement: { ...placement, offsetSeconds: 0, rate: 1 } },
        { placement: { ...placement, offsetSeconds: 40, rate: 1.25 }, midiFile: file },
        { placement: { ...placement, offsetSeconds: -2, rate: 1.5 }, midiFile: file },
      ],
    };
    expect(planMIDIFiles(chart(), { nonstop })).toEqual([
      { event: createMIDIFileEvent(1), file, seconds: 40, rate: 1, skipSeconds: 0 },
      { event: createMIDIFileEvent(2), file, seconds: 0, rate: 1, skipSeconds: 3 },
    ]);
    expect(planMIDIFiles(chart(), { nonstop, keepPitchTempo: 2 }).map(({ rate }) => rate)).toEqual([2.5, 3]);
  });
});

describe('loadMIDIFiles', () => {
  test('renders the file at its own tempo with the default font, found whatever its case', async () => {
    const options = optionsOf({ 'track/SONG.MID': SONG });
    const [file] = await loadMIDIFiles(planMIDIFiles(chart()), options);
    expect(file).toMatchObject({ event: createMIDIFileEvent(), seconds: 0, path: 'song.mid' });
    expect(onsetSeconds(file!.buffer)).toBeCloseTo(0.5, 1);
    expect(options.fetchDefaultSoundFont).toHaveBeenCalledTimes(1);
  });

  test('renders at the play tempo when the pitch is kept, and drops what comes before the course', async () => {
    const options = optionsOf({ 'track/song.mid': SONG });
    const [faster] = await loadMIDIFiles(planMIDIFiles(chart(), { keepPitchTempo: 2 }), options);
    expect(onsetSeconds(faster!.buffer)).toBeCloseTo(0.25, 1);
    const [plan] = planMIDIFiles(chart());
    const [cut] = await loadMIDIFiles([{ ...plan!, skipSeconds: 0.4 }], options);
    expect(onsetSeconds(cut!.buffer)).toBeCloseTo(0.1, 1);
  });

  test('uses the chart’s own font, and the default when it cannot be read', async () => {
    const own = optionsOf({ 'track/song.mid': SONG, 'track/own.sf2': buildTestSoundFont() });
    expect(await loadMIDIFiles(planMIDIFiles(chart('song.mid', 'own.sf2')), own)).toHaveLength(1);
    expect(own.fetchDefaultSoundFont).not.toHaveBeenCalled();
    const broken = optionsOf({ 'track/song.mid': SONG, 'track/own.sf2': new Uint8Array([1, 2, 3]) });
    expect(await loadMIDIFiles(planMIDIFiles(chart('song.mid', 'own.sf2')), broken)).toHaveLength(1);
    expect(broken.fetchDefaultSoundFont).toHaveBeenCalledTimes(1);
    expect(warnings).toHaveBeenCalledTimes(1);
  });

  test('leaves the file out with a warning when it is missing, is not MIDI, or no font loads', async () => {
    const plans = planMIDIFiles(chart());
    const missing = optionsOf({ 'track/other.mid': SONG });
    expect(await loadMIDIFiles(plans, missing)).toEqual([]);
    expect(missing.fetchDefaultSoundFont).not.toHaveBeenCalled();
    expect(warnings).toHaveBeenCalledTimes(1);
    expect(await loadMIDIFiles(plans, optionsOf({ 'track/song.mid': new Uint8Array([1, 2, 3, 4]) }))).toEqual([]);
    expect(warnings).toHaveBeenCalledTimes(2);
    const noFont = optionsOf({ 'track/song.mid': SONG });
    noFont.fetchDefaultSoundFont.mockRejectedValue(new Error('offline'));
    expect(await loadMIDIFiles(plans, noFont)).toEqual([]);
    expect(warnings).toHaveBeenCalledTimes(3);
    // The next play tries again.
    noFont.fetchDefaultSoundFont.mockResolvedValue(buildTestSoundFont());
    expect(await loadMIDIFiles(plans, noFont)).toHaveLength(1);
  });

  test('a retry, and another chart of the track, play the same render; another tempo or track renders anew', async () => {
    const options = optionsOf({ 'track/song.mid': SONG, 'other/song.mid': SONG });
    const plans = planMIDIFiles(chart());
    // The retry comes while the first render is still under way.
    const [[first], [retry]] = await Promise.all([loadMIDIFiles(plans, options), loadMIDIFiles(plans, options)]);
    expect(retry!.buffer).toBe(first!.buffer);
    const [hyper] = await loadMIDIFiles(plans, { ...options, chartPath: 'track/b.bms' });
    expect(hyper!.buffer).toBe(first!.buffer);
    expect(renders).toHaveBeenCalledTimes(1);
    await loadMIDIFiles(planMIDIFiles(chart(), { keepPitchTempo: 1.5 }), options);
    await loadMIDIFiles(plans, { ...options, chartPath: 'other/a.bms' });
    expect(renders).toHaveBeenCalledTimes(3);
  });

  test('keeps the render only while a chart of its track is in focus or played', async () => {
    const options = optionsOf({ 'track/song.mid': SONG });
    const plans = planMIDIFiles(chart());
    await loadMIDIFiles(plans, options);
    keepMIDIFilesOfTrack(options.source, 'track/b.bms');
    await loadMIDIFiles(plans, options);
    expect(renders).toHaveBeenCalledTimes(1);
    keepMIDIFilesOfTrack(options.source, 'other/a.bms');
    await loadMIDIFiles(plans, options);
    expect(renders).toHaveBeenCalledTimes(2);
    // A play without a MIDI file lets go of it too.
    await loadMIDIFiles([], options);
    await loadMIDIFiles(plans, options);
    expect(renders).toHaveBeenCalledTimes(3);
  });

  test('a preview renders only what it plays, leaves the play’s render alone, and stops when it is left', async () => {
    const options = optionsOf({ 'track/song.mid': SONG });
    const plans = planMIDIFiles(chart());
    const [whole] = await loadMIDIFiles(plans, options);
    let left = false;
    const preview = { ...options, chartPath: 'track/b.bms', preview: { maxSeconds: 0.75, isCancelled: () => left } };
    releaseMIDIFiles();
    const [part] = await loadMIDIFiles(plans, preview);
    expect(part!.buffer.duration).toBeCloseTo(0.75, 2);
    expect(whole!.buffer.duration).toBeGreaterThan(1.5);
    expect((await loadMIDIFiles(plans, options))[0]!.buffer.duration).toBe(whole!.buffer.duration);
    renders.mockClear();
    releaseMIDIFiles();
    left = true;
    expect(await loadMIDIFiles(plans, preview)).toEqual([]);
    expect(renders).not.toHaveBeenCalled();
  });
});
