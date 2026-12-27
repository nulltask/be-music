import { expect, test } from 'vite-plus/test';
import { buildAudioBus } from './audio-bus.ts';
import { getMasterVolume, masterOutput, setMasterVolume } from './master-volume.ts';

test('mode changes keep both inputs connected and the playback fade leaves the recording signal intact', async () => {
  const volume = getMasterVolume();
  const context = new OfflineAudioContext(2, 4_800, 48_000);
  // The bus only uses BaseAudioContext operations. Offline rendering makes the signal independent of audio hardware.
  const bus = buildAudioBus(context as unknown as AudioContext, 'split');
  try {
    bus.setMasterGain(0.5);
    bus.setBusVolume('key', 0.5);
    bus.setBusVolume('bgm', 0.25);
    setMasterVolume(0.5);

    const makeSource = (mixer: AudioNode, start: number, end: number) => {
      const source = context.createConstantSource();
      source.connect(mixer);
      source.start(start);
      source.stop(end);
    };
    makeSource(bus.keyMixer, 0, 0.05);
    makeSource(bus.bgmMixer, 0.05, 0.1);
    bus.setMode('legacy');
    bus.setMode('off');

    // Listen to the real speaker path on channel 0 and the recorder tap on channel 1.
    const monitor = context.createChannelMerger(2);
    const speakers = masterOutput(context);
    speakers.disconnect(context.destination);
    speakers.connect(monitor, 0, 0);
    bus.outputNode.connect(monitor, 0, 1);
    monitor.connect(context.destination);
    bus.fadeOutAudibleTo(0, 50);

    const rendered = await context.startRendering();
    const playback = rendered.getChannelData(0);
    const recording = rendered.getChannelData(1);
    expect(recording[1_200]).toBeCloseTo(0.125, 5);
    expect(playback[1_200]).toBeCloseTo(0.03125, 5);
    expect(recording[3_600]).toBeCloseTo(0.0625, 5);
    expect(playback[3_600]).toBe(0);
  } finally {
    void bus.dispose();
    setMasterVolume(volume);
  }
});

/** Renders a click into the key bus and returns how many frames late its first sample reaches the speakers. */
async function measureKeyBusDelayFrames(mode: 'split' | 'legacy', engine: 'native' | 'low-latency'): Promise<number> {
  const sampleRate = 48_000;
  const context = new OfflineAudioContext(2, sampleRate / 10, sampleRate);
  const bus = buildAudioBus(context as unknown as AudioContext, mode, { initialEngine: engine });
  try {
    await bus.ready;
    expect(bus.getActiveEngine()).toBe(engine);
    const click = context.createBuffer(1, 64, sampleRate);
    click.getChannelData(0).fill(0.25);
    const source = context.createBufferSource();
    source.buffer = click;
    source.connect(bus.keyMixer);
    const startFrame = 1_024;
    source.start(startFrame / sampleRate);
    const rendered = (await context.startRendering()).getChannelData(0);
    return rendered.findIndex((sample) => Math.abs(sample) > 1e-6) - startFrame;
  } finally {
    void bus.dispose();
  }
}

test('the low-latency engine sounds a keysound on the frame it starts; the native one 6 ms per stage later', async () => {
  // 6 ms at 48 kHz is 288 frames.
  expect(await measureKeyBusDelayFrames('split', 'native')).toBe(576);
  expect(await measureKeyBusDelayFrames('legacy', 'native')).toBe(288);
  expect(await measureKeyBusDelayFrames('split', 'low-latency')).toBe(0);
  expect(await measureKeyBusDelayFrames('legacy', 'low-latency')).toBe(0);
});

test('the low-latency engine keeps a steady level close to the native one', async () => {
  const sampleRate = 48_000;
  const levelOf = async (engine: 'native' | 'low-latency'): Promise<number> => {
    const context = new OfflineAudioContext(1, sampleRate / 2, sampleRate);
    const bus = buildAudioBus(context as unknown as AudioContext, 'split', { initialEngine: engine });
    try {
      await bus.ready;
      const tone = context.createOscillator();
      tone.frequency.value = 440;
      const level = context.createGain();
      level.gain.value = 0.5;
      tone.connect(level).connect(bus.keyMixer);
      tone.start(0);
      const rendered = (await context.startRendering()).getChannelData(0);
      // The RMS of the last 100 ms, once both have settled.
      const tail = rendered.subarray(rendered.length - sampleRate / 10);
      return Math.sqrt(tail.reduce((sum, sample) => sum + sample * sample, 0) / tail.length);
    } finally {
      void bus.dispose();
    }
  };
  const native = await levelOf('native');
  const lowLatency = await levelOf('low-latency');
  expect(Math.abs(20 * Math.log10(lowLatency / native))).toBeLessThan(1.5);
});

test('a disposed bus says when its processors have ended, so its context can close', async () => {
  // A second of rendering: an AudioContext would need a visitor's gesture to run.
  const context = new OfflineAudioContext(2, 48_000, 48_000);
  const bus = buildAudioBus(context as unknown as AudioContext, 'split');
  await bus.ready;
  expect(bus.getActiveEngine()).toBe('low-latency');
  let ended = false;
  const ending = bus.dispose()?.then(() => {
    ended = true;
  });
  expect(ending).toBeInstanceOf(Promise);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(ended).toBe(false);
  await context.startRendering();
  await ending;
  // The native compressors have nothing to wait for.
  const native = buildAudioBus(new OfflineAudioContext(2, 128, 48_000) as unknown as AudioContext, 'split', {
    initialEngine: 'native',
  });
  expect(native.dispose()).toBeUndefined();
});
