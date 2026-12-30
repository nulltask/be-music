import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import { expect, test } from 'vite-plus/test';
import { DEFAULT_COMPRESSOR_PARAMS, MIXER_HEADROOM_GAIN_LINEAR } from './audio-bus.ts';
import { measureLoudnessMix, planLoudnessMix, renderLoudnessMix, type LoudnessMixInput } from './loudness-render.ts';
import { getMasterVolume, setMasterVolume } from './master-volume.ts';
import { decodedSampleKey } from './web-audio-session.ts';

/** A stereo buffer holding `value` for `seconds`. */
function constantBuffer(value: number, seconds: number, sampleRate = 48_000): AudioBuffer {
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: Math.round(seconds * sampleRate), sampleRate });
  for (let channel = 0; channel < 2; channel += 1) buffer.getChannelData(channel).fill(value);
  return buffer;
}

function inputOf(): LoudnessMixInput {
  // 120 BPM: a measure is 2 s, so a quarter of one is 0.5 s.
  const chart = createEmptyJSON('bms');
  chart.metadata.bpm = 120;
  chart.measures = [{ index: 0, length: 1 }];
  chart.events = [
    { measure: 0, channel: '01', position: [0, 1], value: 'AA' },
    { measure: 0, channel: '11', position: [1, 4], value: 'BB' },
    // The same slot again: BMS plays a slot monophonically, so this one cuts the first.
    { measure: 0, channel: '11', position: [2, 4], value: 'BB' },
  ];
  chart.resources.wav = { AA: 'bgm.wav', BB: 'key.wav' };
  // `#VOLWAV` 80 is not rendered: the analysis measures before it and applies it to the measurement.
  chart.bms.volWAV = 80;
  return {
    resolved: resolveChart(chart, { inferBmsLNTypeWhenMissing: false }),
    decodedSamples: new Map([
      [decodedSampleKey('bgm.wav'), constantBuffer(0.5, 2)],
      [decodedSampleKey('key.wav'), constantBuffer(0.25, 1)],
    ]),
    wavCmdVolumeMultipliers: new Map(),
    playbackRate: 1,
    tempo: 1,
    bus: {
      mode: 'off',
      engine: 'native',
      stages: { key: true, bgm: true, master: true },
      volumes: { key: 1, bgm: 1 },
      compressorParams: DEFAULT_COMPRESSOR_PARAMS,
    },
  };
}

test('renders the AUTO play mix through the play bus, before #VOLWAV and the master volume', async () => {
  const volume = getMasterVolume();
  setMasterVolume(0.25);
  try {
    const input = inputOf();
    const plan = planLoudnessMix(input);
    // The second keysound rings until 2 s, as long as the BGM.
    expect(plan.endSeconds).toBeCloseTo(2, 5);
    const rendered = await renderLoudnessMix(input, plan);
    expect(rendered.sampleRate).toBe(48_000);
    expect(rendered.numberOfChannels).toBe(2);
    expect(rendered.length).toBe(96_000);
    const left = rendered.getChannelData(0);
    const level = (bgm: number, key: number) => (bgm + key) * MIXER_HEADROOM_GAIN_LINEAR;
    // BGM alone, then one keysound on top: the retrigger cut the first, so there are never two.
    expect(left[12_000]).toBeCloseTo(level(0.5, 0), 4);
    expect(left[36_000]).toBeCloseTo(level(0.5, 0.25), 4);
    expect(left[60_000]).toBeCloseTo(level(0.5, 0.25), 4);
    expect(rendered.getChannelData(1)[60_000]).toBeCloseTo(level(0.5, 0.25), 4);
  } finally {
    setMasterVolume(volume);
  }
});

test('renders at the play tempo', async () => {
  const input = { ...inputOf(), tempo: 2, playbackRate: 2 };
  const plan = planLoudnessMix(input);
  expect(plan.endSeconds).toBeCloseTo(1, 5);
  const rendered = await renderLoudnessMix(input, plan);
  expect(rendered.length).toBe(48_000);
  // The first keysound starts at 0.25 s of output.
  const left = rendered.getChannelData(0);
  expect(left[6_000]).toBeCloseTo(0.5 * MIXER_HEADROOM_GAIN_LINEAR, 4);
  expect(left[18_000]).toBeCloseTo(0.75 * MIXER_HEADROOM_GAIN_LINEAR, 4);
});

test('queues the sounds of a long mix as the render reaches them, each on time', async () => {
  // 120 BPM over four measures: keysounds at 0.5 s, then every 2 s up to 6.5 s, past several queueing stops.
  const input = inputOf();
  input.resolved.source.measures = [0, 1, 2, 3].map((index) => ({ index, length: 1 }));
  input.resolved.source.events = [0, 1, 2, 3].map((measure) => ({
    measure,
    channel: '11',
    position: [1, 4] as [number, number],
    value: 'BB',
  }));
  const short = { ...input, decodedSamples: new Map([[decodedSampleKey('key.wav'), constantBuffer(0.25, 0.5)]]) };
  const timed = { ...short, resolved: resolveChart(short.resolved.source, { inferBmsLNTypeWhenMissing: false }) };
  const plan = planLoudnessMix(timed);
  expect(plan.endSeconds).toBeCloseTo(7, 5);
  const left = (await renderLoudnessMix(timed, plan)).getChannelData(0);
  const at = (seconds: number) => left[Math.round(seconds * 48_000)]!;
  for (const start of [0.5, 2.5, 4.5, 6.5]) {
    expect(at(start - 0.01)).toBeCloseTo(0, 6);
    expect(at(start + 0.25)).toBeCloseTo(0.25 * MIXER_HEADROOM_GAIN_LINEAR, 4);
  }
});

/** A stereo 48 kHz buffer of a slow sine at `level`, so a sound that starts partway at the wrong place shows. */
function sineBuffer(level: number, seconds: number): AudioBuffer {
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: Math.round(seconds * 48_000), sampleRate: 48_000 });
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < data.length; index += 1) data[index] = level * Math.sin(index * 0.003 + channel);
  }
  return buffer;
}

/** 120 BPM over `count` measures (2 s each): a 25 s BGM every 10 measures and a 3 s keysound on every measure. */
function longInputOf(mode: LoudnessMixInput['bus']['mode'], count = 31): LoudnessMixInput {
  const input = inputOf();
  const measures = Array.from({ length: count }, (_, index) => index);
  input.resolved.source.measures = measures.map((index) => ({ index, length: 1 }));
  input.resolved.source.events = [
    ...[0, 10, 20]
      .filter((measure) => measure < count)
      .map((measure) => ({ measure, channel: '01', position: [0, 1] as [number, number], value: 'AA' })),
    // The keysound's slot plays monophonically, so each one cuts the one before it across the segments' joins.
    ...measures.map((measure) => ({ measure, channel: '11', position: [1, 4] as [number, number], value: 'BB' })),
  ];
  return {
    ...input,
    resolved: resolveChart(input.resolved.source, { inferBmsLNTypeWhenMissing: false }),
    decodedSamples: new Map([
      [decodedSampleKey('bgm.wav'), sineBuffer(0.3, 25)],
      [decodedSampleKey('key.wav'), sineBuffer(0.2, 3)],
    ]),
    bus: { ...input.bus, mode },
  };
}

test('renders a long mix in segments side by side as it renders whole', async () => {
  const input = longInputOf('off');
  const plan = planLoudnessMix(input);
  const whole = await renderLoudnessMix(input, plan, { concurrency: 1 });
  const split = await renderLoudnessMix(input, plan, { concurrency: 4 });
  expect(split.length).toBe(whole.length);
  for (let channel = 0; channel < 2; channel += 1) {
    const expected = whole.getChannelData(channel);
    const actual = split.getChannelData(channel);
    let worst = 0;
    for (let index = 0; index < expected.length; index += 1) {
      worst = Math.max(worst, Math.abs(actual[index]! - expected[index]!));
    }
    expect(worst).toBeLessThan(1e-4);
  }
});

test('lets the compressors settle before each segment keeps the mix', async () => {
  const input = longInputOf('split');
  const plan = planLoudnessMix(input);
  const energy = (mix: { getChannelData(channel: number): Float32Array }): number => {
    let sum = 0;
    for (const value of mix.getChannelData(0)) sum += value * value;
    return sum;
  };
  const whole = energy(await renderLoudnessMix(input, plan, { concurrency: 1 }));
  const split = energy(await renderLoudnessMix(input, plan, { concurrency: 4 }));
  expect(Math.abs(10 * Math.log10(split / whole))).toBeLessThan(0.01);
});

// Two measurements of a mix long enough for two segments: slow where the code is instrumented for coverage.
test('measures a long mix in segments as it measures it whole', { timeout: 60_000 }, async () => {
  const input = longInputOf('split', 21);
  const plan = planLoudnessMix(input);
  const whole = await measureLoudnessMix(input, plan, { concurrency: 1 });
  const progress: number[] = [];
  const split = await measureLoudnessMix(input, plan, {
    concurrency: 4,
    onProgress: (fraction) => progress.push(fraction),
  });
  // The progress grows at each stop of each segment's render and reaches 1 once both are measured.
  expect(progress.length).toBeGreaterThan(10);
  expect(progress.every((fraction, index) => index === 0 || fraction > progress[index - 1]!)).toBe(true);
  expect(progress.at(-1)).toBe(1);
  expect(Number.isFinite(whole.integratedLufs)).toBe(true);
  expect(Math.abs(split.integratedLufs - whole.integratedLufs)).toBeLessThan(0.02);
  expect(Math.abs(split.truePeakDbtp - whole.truePeakDbtp)).toBeLessThan(0.05);
});
