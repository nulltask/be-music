import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import { expect, test } from 'vite-plus/test';
import { DEFAULT_COMPRESSOR_PARAMS, MIXER_HEADROOM_GAIN_LINEAR } from './audio-bus.ts';
import { encodeStereoF32LE } from './loudness.ts';
import { planLoudnessMix, renderLoudnessMix, type LoudnessMixInput } from './loudness-render.ts';
import { getMasterVolume, setMasterVolume } from './master-volume.ts';
import { decodedSampleKey } from './web-audio-session.ts';

/** A stereo buffer holding `value` for `seconds`. */
function constantBuffer(value: number, seconds: number, sampleRate = 44_100): AudioBuffer {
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
    chart,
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
    // The PCM the measurement reads keeps the same values.
    const pcm = new DataView(encodeStereoF32LE(rendered).buffer);
    expect(pcm.getFloat32(60_000 * 8, true)).toBeCloseTo(level(0.5, 0.25), 4);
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
