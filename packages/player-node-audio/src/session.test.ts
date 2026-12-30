import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vite-plus/test';
import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import { createNodeAudioSession, loadNodeAudioSampleDurations } from './index.ts';
import { renderChartMIDIFile, renderSingleSample, synthesizeChartBMDSounds } from '@be-music/audio-sample';
import { createNodeAudioSink, type AudioSink } from './audio-sink.ts';
import { mixActiveVoices, resolveVoiceFrameWindow, type ActiveVoice } from './session.ts';

vi.mock('@be-music/audio-sample', () => ({
  renderSingleSample: vi.fn(async () => ({
    sampleRate: 44_100,
    left: new Float32Array(0),
    right: new Float32Array(0),
    durationSeconds: 2,
    peak: 0,
  })),
  synthesizeChartBMDSounds: vi.fn(async () => undefined),
  renderChartMIDIFile: vi.fn(async () => undefined),
  measurePeak: vi.fn(() => 0.5),
}));
vi.mock('./audio-sink.ts', () => ({ createNodeAudioSink: vi.fn(async () => undefined) }));

test.each([0, 50, 100, 127, 200])(
  'Node applies WAVCMD percentage %s with EXWAV and VOLWAV once per slot',
  async (volume) => {
    vi.mocked(renderSingleSample).mockClear();
    const json = createEmptyJSON('bms');
    json.resources.wav = { '01': 'sample.wav', '02': 'plain.wav' };
    json.bms.volWAV = 80;
    json.bms.wavCmds = [`01 01 ${volume}`];
    json.bms.exWAV = { '01': 'pvf 0 -600 44100 sample.wav' };
    (json.prepared ??= {}).wavGain = { '01': 0.77 };
    json.events = [0, 1].flatMap((measure) =>
      ['01', '02'].map((value) => ({ measure, channel: '01', position: [0, 1] as const, value })),
    );
    await createNodeAudioSession({
      json,
      resolvedChart: resolveChart(json),
      options: { writeOutput: () => undefined },
      mode: 'auto',
    });
    expect(renderSingleSample).toHaveBeenCalledTimes(2);
    const first = vi.mocked(renderSingleSample).mock.calls.find(([key]) => key === '01');
    expect(first?.[2]?.gain).toBeCloseTo(((0.8 * volume) / 100) * 10 ** (-6 / 20) * 0.77);
    expect(renderSingleSample).toHaveBeenCalledWith('02', 'plain.wav', expect.objectContaining({ gain: 0.8 }));
  },
);

test('duration loading decodes each referenced sample once with its chart radix', async ({ onTestFinished }) => {
  vi.mocked(renderSingleSample).mockClear();
  const json = createEmptyJSON('bms');
  json.resources.wav = { '01': 'sample.wav' };
  json.bms.pathWAV = 'audio/';
  json.events = [0, 1].map((measure) => ({ measure, channel: '01', position: [0, 1] as const, value: '01' }));
  const baseDir = await mkdtemp(join(tmpdir(), 'be-music-durations-'));
  onTestFinished(() => rm(baseDir, { recursive: true, force: true }));
  await writeFile(join(baseDir, 'sample.wav'), '');
  const durations = await loadNodeAudioSampleDurations(resolveChart(json), { baseDir });
  expect(durations.get('01')).toBe(2);
  expect(renderSingleSample).toHaveBeenCalledTimes(1);
  expect(renderSingleSample).toHaveBeenCalledWith(
    '01',
    'sample.wav',
    expect.objectContaining({ base: 36, pathPrefix: 'audio/' }),
  );
  const { chartFolder } = vi.mocked(renderSingleSample).mock.calls[0]![2]!;
  expect(await chartFolder?.findSound('sample.wav')).toBe(join(baseDir, 'sample.wav'));
});

test('Node runtime and duration diagnostics resolve EXWAV-only filenames identically', async () => {
  vi.mocked(renderSingleSample).mockClear();
  const json = createEmptyJSON('bms');
  json.bms.exWAV = { '01': 'v -600 only.wav' };
  json.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];
  const resolvedChart = resolveChart(json);
  await loadNodeAudioSampleDurations(resolvedChart);
  await createNodeAudioSession({ json, resolvedChart, options: { writeOutput: () => undefined }, mode: 'auto' });
  expect(renderSingleSample).toHaveBeenCalledTimes(2);
  expect(vi.mocked(renderSingleSample).mock.calls.map((call) => call[1])).toEqual(['only.wav', 'only.wav']);
});

test('Node runtime and duration diagnostics pass the same authored sample effects to decoding', async () => {
  vi.mocked(renderSingleSample).mockClear();
  const json = createEmptyJSON('bms');
  json.bms.exWAV = { '01': 'pf -600 22050 only.wav' };
  json.bms.wavCmds = ['00 01 72', '02 01 500'];
  json.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];
  const resolvedChart = resolveChart(json);
  await loadNodeAudioSampleDurations(resolvedChart);
  await createNodeAudioSession({ json, resolvedChart, options: { writeOutput: () => undefined }, mode: 'auto' });
  expect(vi.mocked(renderSingleSample).mock.calls.map((call) => call[2]?.playbackModifiers)).toEqual([
    { semitones: 12, durationSeconds: 0.25, pan: -600, frequencyHz: 22050 },
    { semitones: 12, durationSeconds: 0.25, pan: -600, frequencyHz: 22050 },
  ]);
});

test('disabled audio does not open Node output', async () => {
  vi.mocked(createNodeAudioSink).mockClear();
  const json = createEmptyJSON('bms');
  await expect(
    createNodeAudioSession({ json, resolvedChart: resolveChart(json), options: { audio: false }, mode: 'auto' }),
  ).resolves.toBeUndefined();
  expect(createNodeAudioSink).not.toHaveBeenCalled();
});

test('unavailable Node output returns no session', async () => {
  const json = createEmptyJSON('bms');
  await expect(
    createNodeAudioSession({
      json,
      resolvedChart: resolveChart(json),
      options: { writeOutput: () => undefined },
      mode: 'manual',
    }),
  ).resolves.toBeUndefined();
  expect(createNodeAudioSink).toHaveBeenCalled();
});

test('duration loading propagates cancellation before decoding', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    loadNodeAudioSampleDurations(resolveChart(createEmptyJSON('bms')), { signal: controller.signal }),
  ).rejects.toMatchObject({ name: 'AbortError' });
});

test('bmson continuations play independently while simultaneous uses of one slice share a voice', async () => {
  vi.mocked(renderSingleSample).mockClear();
  const json = createEmptyJSON('bmson');
  json.bms.pathWAV = 'audio/';
  json.metadata.bpm = 120;
  json.resources.wav = { '01': 'stem.wav' };
  json.events = [
    { measure: 0, channel: '11', position: [0, 1], value: '01', bmson: { c: false } },
    { measure: 0, channel: '12', position: [1, 4], value: '01', bmson: { c: true } },
    { measure: 0, channel: '13', position: [1, 4], value: '01', bmson: { c: true } },
  ];
  vi.mocked(renderSingleSample).mockResolvedValueOnce({
    sampleRate: 44_100,
    left: new Float32Array(88_200),
    right: new Float32Array(88_200),
    durationSeconds: 2,
    peak: 0,
  });
  let seconds = 0;
  vi.mocked(createNodeAudioSink).mockResolvedValueOnce({
    runtime: 'node',
    engine: 'webaudio',
    label: 'test',
    write: () => true,
    waitWritable: async () => undefined,
    end: async () => undefined,
    destroy: () => undefined,
    onError: () => undefined,
    getClockState: () => ({ outputSeconds: seconds, scheduledSeconds: seconds }),
    suspend: async () => undefined,
    resume: async () => undefined,
  });
  const session = await createNodeAudioSession({
    json,
    resolvedChart: resolveChart(json),
    options: {},
    mode: 'manual',
  });
  expect(session).toBeDefined();
  expect(renderSingleSample).toHaveBeenCalledWith('01', 'stem.wav', expect.objectContaining({ pathPrefix: 'audio/' }));
  session!.triggerEvent?.(json.events[0]!);
  session!.triggerEvent?.(json.events[1]!);
  session!.triggerEvent?.(json.events[2]!);
  expect(session!.getActiveAudioVoiceCount?.()).toBe(2);
  seconds = 0.05;
  session!.triggerEvent?.(json.events[2]!);
  expect(session!.getActiveAudioVoiceCount?.()).toBe(2);
  session!.stopChannel?.('13');
  expect(session!.getActiveAudioVoiceCount?.()).toBe(1);
  session!.stopChannel?.('11');
  expect(session!.getActiveAudioVoiceCount?.()).toBe(0);
  await session!.dispose();
});

test('Node preloads and resolves a paired up source slice without treating it as a judged tap', async () => {
  const json = createEmptyJSON('bmson');
  json.metadata.bpm = 120;
  json.bmson.info.resolution = 240;
  json.resources.wav = { '01': 'head.wav', '02': 'end.wav' };
  json.events = [
    { measure: 0, channel: '11', position: [0, 1], value: '01', bmson: { l: 240 } },
    { measure: 0, channel: '11', position: [1, 4], value: '02', bmson: { up: true } },
  ];
  vi.mocked(renderSingleSample).mockClear();
  vi.mocked(renderSingleSample).mockResolvedValue({
    sampleRate: 8000,
    left: new Float32Array(8000).fill(0.25),
    right: new Float32Array(8000).fill(0.25),
    durationSeconds: 1,
    peak: 0.25,
  });
  vi.mocked(createNodeAudioSink).mockResolvedValueOnce({
    runtime: 'node',
    engine: 'webaudio',
    label: 'test',
    write: () => true,
    waitWritable: async () => undefined,
    end: async () => undefined,
    destroy() {},
    onError() {},
    getClockState: () => ({ outputSeconds: 0.5, scheduledSeconds: 0.5 }),
    suspend: async () => undefined,
    resume: async () => undefined,
  });
  const resolved = resolveChart(json);
  const session = await createNodeAudioSession({ json, resolvedChart: resolved, options: {}, mode: 'manual' });
  expect(resolved.notes).toHaveLength(1);
  expect(renderSingleSample).toHaveBeenCalledWith('02', 'end.wav', expect.anything());
  session!.triggerEvent?.(resolved.notes[0]!.endSoundEvent!);
  session!.triggerEvent?.(resolved.notes[0]!.endSoundEvent!);
  expect(session!.getActiveAudioVoiceCount?.()).toBe(1);
  await session!.dispose();
});

describe('bmson slice fades', () => {
  // 1 ms at 8 kHz: the slice-boundary ramp is 8 frames long.
  const sampleRate = 8000;
  const constant = new Float32Array(8000).fill(0.5);
  const sample = { sampleRate, left: constant, right: constant, durationSeconds: 1, peak: 0.5 };
  const voice = (playback?: { offsetSeconds: number; durationSeconds?: number }): ActiveVoice => ({
    sample,
    gain: 1,
    ...resolveVoiceFrameWindow(constant.length, sampleRate, playback)!,
  });
  const mix = (voices: ActiveVoice[], frames: number): Float32Array => {
    const left = new Float32Array(frames);
    mixActiveVoices(left, new Float32Array(frames), voices, frames);
    return left;
  };

  test('a whole-file voice and a first slice at the top of the file start without a ramp', () => {
    expect(resolveVoiceFrameWindow(8000, sampleRate, undefined)).toEqual({
      startPosition: 0,
      position: 0,
      endPosition: 8000,
    });
    expect(mix([voice({ offsetSeconds: 0 })], 4)[0]).toBe(0.5);
  });

  test('a slice inside the file fades in and rings on past its cut end while it fades out', () => {
    const sliced = voice({ offsetSeconds: 0.25, durationSeconds: 0.25 });
    expect(sliced).toMatchObject({ startPosition: 2000, position: 2000, endPosition: 4008 });
    expect(sliced.slice).toEqual({ lengthFrames: 2000, envelope: { fadeIn: 8, fadeOut: 8 } });
    const fadeIn = mix([sliced], 9);
    expect(fadeIn[0]).toBe(0);
    expect(fadeIn[4]).toBeCloseTo(0.25, 6);
    expect(fadeIn[8]).toBe(0.5);
    sliced.position = 2000 + 2000 + 4;
    expect(mix([sliced], 4)[0]).toBeCloseTo(0.25, 6);
  });

  test('a continuation crossfades with the slice before it to the uncut level', () => {
    const previous = voice({ offsetSeconds: 0, durationSeconds: 0.25 });
    const next = voice({ offsetSeconds: 0.25, durationSeconds: 0.25 });
    previous.position = 2000;
    const mixed = mix([previous, next], 8);
    for (const value of mixed) expect(value).toBeCloseTo(0.5, 6);
  });
});

describe('voices with their own rate and balance', () => {
  const sampleRate = 8000;
  const ramp = Float32Array.from({ length: 8000 }, (_, i) => i / 8000);
  const sample = { sampleRate, left: ramp, right: ramp, durationSeconds: 1, peak: 1 };

  test('a voice reads its source at its rate and attenuates the far channel', () => {
    const voice: ActiveVoice = {
      sample,
      gain: 1,
      rate: 0.5,
      leftGain: 0.5,
      rightGain: 1,
      ...resolveVoiceFrameWindow(ramp.length, sampleRate, undefined)!,
    };
    const left = new Float32Array(4);
    const right = new Float32Array(4);
    mixActiveVoices(left, right, [voice], 4);
    expect([...right].map((value) => value * 8000)).toEqual([0, 0.5, 1, 1.5].map((frame) => expect.closeTo(frame, 6)));
    expect(left[2]! * 8000).toBeCloseTo(0.5, 6);
  });

  test('a release widens the window past its length', () => {
    const window = resolveVoiceFrameWindow(8000, sampleRate, {
      offsetSeconds: 0,
      durationSeconds: 0.25,
      releaseSeconds: 0.1,
    })!;
    expect(window).toMatchObject({ startPosition: 0, endPosition: 2800 });
    expect(window.slice?.envelope).toEqual({ fadeIn: 0, fadeOut: 800 });
  });
});

function silentSink(): AudioSink {
  return {
    runtime: 'node',
    engine: 'webaudio',
    label: 'test',
    write: () => true,
    waitWritable: async () => undefined,
    end: async () => undefined,
    destroy: () => undefined,
    onError: () => undefined,
    getClockState: () => ({ outputSeconds: 0, scheduledSeconds: 0 }),
    suspend: async () => undefined,
    resume: async () => undefined,
  };
}

test('an object of a .bmd chart plays its synthesized sound, not the slot’s file', async () => {
  // Drops a decode an earlier test queued and did not use: every file decodes to nothing again.
  vi.mocked(renderSingleSample).mockReset();
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 120;
  json.bms.bmd = true;
  json.resources.wav = { '01': 'P0 N60 V100 G48', '02': 'hand.wav' };
  json.events = [
    { measure: 0, channel: '11', position: [0, 1], value: '01' },
    { measure: 0, channel: '12', position: [0, 1], value: '02' },
  ];
  const sound = { sampleRate: 44_100, left: new Float32Array(1000).fill(0.25), right: new Float32Array(1000) };
  vi.mocked(synthesizeChartBMDSounds).mockResolvedValueOnce(new Map([[json.events[0]!, sound]]));
  vi.mocked(createNodeAudioSink).mockResolvedValueOnce(silentSink());
  const session = await createNodeAudioSession({
    json,
    resolvedChart: resolveChart(json),
    options: { audioBaseDir: '/charts', soundFontPath: '/fonts/gm.sf2', writeOutput: () => undefined },
    mode: 'manual',
  });
  expect(synthesizeChartBMDSounds).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ sampleRate: 44_100, baseDir: '/charts', soundFontPath: '/fonts/gm.sf2' }),
  );
  // The slot's file decodes to nothing here, so only the synthesized object starts a voice.
  session!.triggerEvent?.(json.events[1]!);
  expect(session!.getActiveAudioVoiceCount?.()).toBe(0);
  session!.triggerEvent?.(json.events[0]!);
  expect(session!.getActiveAudioVoiceCount?.()).toBe(1);
  await session!.dispose();
});

test('a synthesized sound is cut by a later one of its voice, not by its whole slot', async () => {
  vi.mocked(renderSingleSample).mockReset();
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 120;
  json.bms.bmd = true;
  json.resources.wav = { '01': 'P0 N60 V100 G48' };
  json.events = [
    { measure: 0, channel: '11', position: [0, 1], value: '01' },
    // 240 BPM: the same gate lasts half as long, so the slot plays in another voice.
    { measure: 1, channel: '03', position: [0, 1], value: 'F0' },
    { measure: 1, channel: '11', position: [0, 1], value: '01' },
    { measure: 1, channel: '11', position: [1, 2], value: '01' },
  ];
  const [slow, , fast, fastAgain] = json.events;
  const sound = { sampleRate: 44_100, left: new Float32Array(1000).fill(0.25), right: new Float32Array(1000) };
  vi.mocked(synthesizeChartBMDSounds).mockResolvedValueOnce(
    new Map([slow!, fast!, fastAgain!].map((event) => [event, sound])),
  );
  vi.mocked(createNodeAudioSink).mockResolvedValueOnce(silentSink());
  const session = await createNodeAudioSession({
    json,
    resolvedChart: resolveChart(json),
    options: { audioBaseDir: '/charts', writeOutput: () => undefined },
    mode: 'manual',
  });
  session!.triggerEvent?.(slow!);
  session!.triggerEvent?.(fast!);
  expect(session!.getActiveAudioVoiceCount?.()).toBe(2);
  session!.triggerEvent?.(fastAgain!);
  expect(session!.getActiveAudioVoiceCount?.()).toBe(2);
  await session!.dispose();
});

describe('the chart’s #MIDIFILE', () => {
  const midiChart = () => {
    const json = createEmptyJSON('bms');
    json.bms.midiFile = 'song.mid';
    json.bms.volWAV = 50;
    return json;
  };
  const open = (json: ReturnType<typeof midiChart>) =>
    createNodeAudioSession({
      json,
      resolvedChart: resolveChart(json),
      options: { audioBaseDir: '/charts', soundFontPath: '/fonts/gm.sf2', writeOutput: () => undefined },
      mode: 'auto',
    });

  test('is a background sound the engine starts with the chart', async () => {
    const sound = { sampleRate: 44_100, left: new Float32Array(1000).fill(0.25), right: new Float32Array(1000) };
    vi.mocked(renderChartMIDIFile).mockResolvedValueOnce(sound);
    vi.mocked(createNodeAudioSink).mockResolvedValueOnce(silentSink());
    const json = midiChart();
    const session = await open(json);
    expect(renderChartMIDIFile).toHaveBeenLastCalledWith(
      json,
      expect.objectContaining({ sampleRate: 44_100, baseDir: '/charts', soundFontPath: '/fonts/gm.sf2' }),
    );
    expect(session!.backgroundSounds).toEqual([{ event: expect.anything(), seconds: 0, path: 'song.mid' }]);
    session!.triggerEvent?.(session!.backgroundSounds![0]!.event);
    expect(session!.getActiveAudioFiles?.()).toEqual(['song.mid']);
    await session!.dispose();
  });

  test('adds nothing when it could not be rendered', async () => {
    vi.mocked(createNodeAudioSink).mockResolvedValueOnce(silentSink());
    const session = await open(midiChart());
    expect(session!.backgroundSounds).toBeUndefined();
    await session!.dispose();
  });
});
