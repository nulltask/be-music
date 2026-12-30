import { createMIDIFileEvent, resolveChart } from '@be-music/chart-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import { createEmptyJSON, type BeMusicEvent } from '../../../chart-source/src/index.ts';
import type { AudioBusHandle } from './audio-bus.ts';
import {
  clampSampleDuration,
  clampSampleOffset,
  createWebAudioSession,
  decodedSampleKey,
  LIVE_TEMPO_RAMP_SECONDS,
  WEB_AUDIO_SCHEDULE_AHEAD_SECONDS,
} from './web-audio-session.ts';
import { SAMPLE_SLICE_FADE_SECONDS } from '@be-music/shared-utils/core';

/**
 * Stubs the Web Audio API surface that {@link createWebAudioSession} touches. The session never reaches
 * `audioContext.destination` directly — only the bus mixers — so we can lean on lightweight mocks without standing
 * up the full `AudioContext` polyfill.
 */
function createMocks(): {
  audioContext: AudioContext;
  audioBus: AudioBusHandle;
  trackedBufferSources: { buffer: AudioBuffer | null; connectedTo: GainNode | null; node: AudioBufferSourceNode }[];
  createdGains: GainNode[];
  keyMixer: GainNode;
  bgmMixer: GainNode;
} {
  const trackedBufferSources: {
    buffer: AudioBuffer | null;
    connectedTo: GainNode | null;
    node: AudioBufferSourceNode;
  }[] = [];
  const createdGains: GainNode[] = [];

  const makeGainNode = (): GainNode => {
    const gain = {
      value: 1,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    };
    return {
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain,
    } as unknown as GainNode;
  };

  const keyMixer = makeGainNode();
  const bgmMixer = makeGainNode();
  const outputNode = makeGainNode();

  const audioContext = {
    currentTime: 0,
    createBufferSource: vi.fn(() => {
      const node = {
        buffer: null as AudioBuffer | null,
        playbackRate: {
          value: 1,
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
        },
        onended: null as null | (() => void),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(() => {
          // Fire onended synchronously so test assertions can observe the cleanup path.
          if (typeof node.onended === 'function') node.onended();
        }),
      };
      const tracker = {
        get buffer() {
          return node.buffer;
        },
        connectedTo: null as GainNode | null,
        node: node as unknown as AudioBufferSourceNode,
      };
      // Capture the first `connect()` target so the test can assert routing without poking the mock arrays directly.
      const realConnect = node.connect;
      node.connect = vi.fn((target: AudioNode | GainNode) => {
        tracker.connectedTo = target as GainNode;
        return realConnect(target);
      });
      trackedBufferSources.push(tracker);
      return node as unknown as AudioBufferSourceNode;
    }),
    createGain: vi.fn(() => {
      const gain = makeGainNode();
      createdGains.push(gain);
      return gain;
    }),
    suspend: vi.fn(async () => undefined),
    resume: vi.fn(async () => undefined),
  } as unknown as AudioContext;

  const audioBus = {
    keyMixer,
    bgmMixer,
    outputNode,
    mode: 'split',
    setMode: vi.fn(),
    getMode: vi.fn(() => 'split'),
    setStageEnabled: vi.fn(),
    getStageEnabled: vi.fn(() => true),
    setMasterGain: vi.fn(),
    getMasterGain: vi.fn(() => 1),
    fadeOutAudibleTo: vi.fn(),
    resetFadeGain: vi.fn(),
    dispose: vi.fn(),
  } as unknown as AudioBusHandle;

  return { audioContext, audioBus, trackedBufferSources, createdGains, keyMixer, bgmMixer };
}

function makeChartWithSamples(): ReturnType<typeof createEmptyJSON> {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 120;
  json.resources.wav = { '01': 'kick.wav', '02': 'snare.wav', '03': 'bgm.wav' };
  return json;
}

function makeMockAudioBuffer(durationSeconds = 1): AudioBuffer {
  return { duration: durationSeconds, length: 44100, numberOfChannels: 2, sampleRate: 44100 } as unknown as AudioBuffer;
}

const mkEvent = (channel: string, value: string, extra: Partial<BeMusicEvent> = {}): BeMusicEvent => ({
  measure: 0,
  channel,
  position: [0, 1],
  value,
  ...extra,
});

describe('createWebAudioSession', () => {
  test('prepared slot effects survive repeated triggers, seek, pause and live tempo changes', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const chart = makeChartWithSamples();
    chart.bms.wavCmds = ['00 01 72', '02 01 2000'];
    const prepared = makeMockAudioBuffer(1);
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(chart),
      decodedSamples: new Map([
        ['kick.wav', makeMockAudioBuffer(2)],
        [decodedSampleKey('kick.wav', '01'), prepared],
      ]),
      wavCmdVolumeMultipliers: new Map(),
      playbackRate: 1,
      playbackRateFollowsTempo: true,
    });
    session.start();
    session.triggerEvent?.(mkEvent('11', '01'));
    session.triggerEvent?.(mkEvent('11', '01'));
    expect(trackedBufferSources.map((source) => source.buffer)).toEqual([prepared, prepared]);
    expect(trackedBufferSources[0]!.node.stop).toHaveBeenCalled();
    session.pause?.();
    session.resume?.();
    expect(audioContext.suspend).toHaveBeenCalledOnce();
    expect(audioContext.resume).toHaveBeenCalledOnce();
    session.setTempo?.(1.2);
    expect(trackedBufferSources[1]!.node.playbackRate.linearRampToValueAtTime).toHaveBeenCalled();
    session.seek?.(0);
    expect(trackedBufferSources[1]!.node.stop).toHaveBeenCalled();
    session.triggerEventAt?.(mkEvent('11', '01'), 0.3);
    expect(trackedBufferSources[2]!.node.start).toHaveBeenCalledWith(0, 0.3);
    expect(trackedBufferSources[2]!.node.playbackRate.value).toBe(1.2);
    session.triggerEventAt?.(mkEvent('11', '01'), 1.1);
    expect(trackedBufferSources).toHaveLength(3);
  });

  test('prepared cache keys preserve base-62 slot case on one shared file', () => {
    expect(decodedSampleKey('A.WAV', '0a')).not.toBe(decodedSampleKey('a.wav', '0A'));
  });
  test('plays the effective EXWAV filename rather than an overridden WAV declaration', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const chart = makeChartWithSamples();
    chart.bms.exWAV = { '01': 'v 0 extended.wav', '02': 'p 0 only.wav' };
    delete chart.resources.wav['02'];
    const extended = makeMockAudioBuffer();
    const only = makeMockAudioBuffer();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(chart),
      decodedSamples: new Map([
        ['extended.wav', extended],
        ['only.wav', only],
      ]),
      wavCmdVolumeMultipliers: new Map(),
    });
    session.start();
    session.triggerEvent?.(mkEvent('11', '01'));
    session.triggerEvent?.(mkEvent('12', '02'));
    expect(trackedBufferSources.map((source) => source.buffer)).toEqual([extended, only]);
  });
  test('routes player-input lane events to keyMixer and BGM-style channels to bgmMixer', () => {
    const { audioContext, audioBus, trackedBufferSources, keyMixer, bgmMixer } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([
        ['kick.wav', makeMockAudioBuffer()],
        ['bgm.wav', makeMockAudioBuffer()],
      ]),
      wavCmdVolumeMultipliers: new Map(),
    });

    session.start();
    // Player-input channel (`#xxx11` = 1P key 1).
    session.triggerEvent?.(mkEvent('11', '01'));
    // BGM channel (`#xxx01`).
    session.triggerEvent?.(mkEvent('01', '03'));

    expect(trackedBufferSources).toHaveLength(2);
    expect(trackedBufferSources[0]!.connectedTo).toBe(keyMixer);
    expect(trackedBufferSources[1]!.connectedTo).toBe(bgmMixer);
  });

  test('starts a sound that started earlier partway, and skips one that already ended', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([
        ['bgm.wav', makeMockAudioBuffer(10)],
        ['kick.wav', makeMockAudioBuffer(0.5)],
      ]),
      wavCmdVolumeMultipliers: new Map(),
    });
    session.start();
    session.triggerEventAt?.(mkEvent('01', '03'), 4);
    session.triggerEventAt?.(mkEvent('11', '01'), 2);
    expect(trackedBufferSources).toHaveLength(1);
    expect(trackedBufferSources[0]!.node.start).toHaveBeenCalledWith(0, 4);
  });

  test("plays a stitched NONSTOP stage's samples at its rate and its background through its fade", () => {
    const { audioContext, audioBus, trackedBufferSources, keyMixer } = createMocks();
    const stageFade = { connect: vi.fn() } as unknown as GainNode;
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([
        ['kick.wav', makeMockAudioBuffer()],
        ['bgm.wav', makeMockAudioBuffer()],
      ]),
      wavCmdVolumeMultipliers: new Map(),
      stageMixer: {
        stageOf: (key) => (key === '03' || key === '01' ? 1 : undefined),
        rate: () => 1.25,
        bgmInput: () => stageFade,
      },
    });
    session.start();
    session.triggerEvent?.(mkEvent('11', '01'));
    session.triggerEvent?.(mkEvent('01', '03'));
    session.triggerEvent?.(mkEvent('01', '02'));
    const [key, bgm, other] = trackedBufferSources;
    // The player's keysound keeps the key bus but plays at the stage's rate.
    expect(key!.connectedTo).toBe(keyMixer);
    expect(key!.node.playbackRate.value).toBe(1.25);
    expect(bgm!.connectedTo).toBe(stageFade);
    expect(bgm!.node.playbackRate.value).toBe(1.25);
    // A sample of no stage is left alone.
    expect(other?.node.playbackRate.value ?? 1).toBe(1);
  });

  test('plays every sample at the play tempo, multiplied with a NONSTOP stage rate', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([
        ['kick.wav', makeMockAudioBuffer()],
        ['bgm.wav', makeMockAudioBuffer()],
      ]),
      wavCmdVolumeMultipliers: new Map(),
      playbackRate: 0.8,
      stageMixer: {
        stageOf: (key) => (key === '03' ? 1 : undefined),
        rate: () => 1.25,
        bgmInput: () => undefined,
      },
    });
    session.start();
    session.triggerEvent?.(mkEvent('11', '01'));
    session.triggerEvent?.(mkEvent('01', '03'));
    const [key, staged] = trackedBufferSources;
    expect(key!.node.playbackRate.value).toBe(0.8);
    expect(staged!.node.playbackRate.value).toBe(1);
  });

  test('a live tempo change sets the rate of later samples and glides the ones playing, in pitch mode', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([
        ['kick.wav', makeMockAudioBuffer()],
        ['bgm.wav', makeMockAudioBuffer()],
      ]),
      wavCmdVolumeMultipliers: new Map(),
      playbackRate: 0.8,
      playbackRateFollowsTempo: true,
      stageMixer: {
        stageOf: (key) => (key === '03' ? 1 : undefined),
        rate: () => 1.25,
        bgmInput: () => undefined,
      },
    });
    session.start();
    session.triggerEvent?.(mkEvent('01', '03'));
    (audioContext as { currentTime: number }).currentTime = 2;
    session.setTempo?.(1.2);
    const playing = trackedBufferSources[0]!.node.playbackRate;
    // The playing BGM glides from its rate to the new tempo times its stage rate.
    expect(playing.cancelScheduledValues).toHaveBeenCalledWith(2);
    expect(playing.setValueAtTime).toHaveBeenCalledWith(1, 2);
    expect(playing.linearRampToValueAtTime).toHaveBeenCalledWith(1.5, 2 + LIVE_TEMPO_RAMP_SECONDS);
    session.triggerEvent?.(mkEvent('11', '01'));
    expect(trackedBufferSources[1]!.node.playbackRate.value).toBe(1.2);
  });

  test('ignores a live tempo change unless the rate follows the tempo (keep pitch)', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([['kick.wav', makeMockAudioBuffer()]]),
      wavCmdVolumeMultipliers: new Map(),
    });
    session.start();
    session.triggerEvent?.(mkEvent('11', '01'));
    session.setTempo?.(1.2);
    expect(trackedBufferSources[0]!.node.playbackRate.linearRampToValueAtTime).not.toHaveBeenCalled();
    session.triggerEvent?.(mkEvent('11', '01'));
    expect(trackedBufferSources[1]!.node.playbackRate.value).toBe(1);
  });

  test('starts a sound partway at the time it has played: with kept pitch the samples were stretched to the tempo', () => {
    const decodedSamples = new Map([['bgm.wav', makeMockAudioBuffer(30)]]);
    // Pitch: the samples play at the tempo, so 4 chart seconds are 4 s of the sample.
    const pitch = createMocks();
    const pitched = createWebAudioSession({
      audioContext: pitch.audioContext,
      audioBus: pitch.audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples,
      wavCmdVolumeMultipliers: new Map(),
      playbackRate: 2,
      playbackRateFollowsTempo: true,
    });
    pitched.start();
    pitched.triggerEventAt?.(mkEvent('01', '03'), 4);
    expect(pitch.trackedBufferSources[0]!.node.start).toHaveBeenCalledWith(0, 4);
    // Kept pitch: the samples were stretched to half their length and play at rate 1, so 4 chart seconds at tempo 2
    // are 2 s of the stretched sample.
    const kept = createMocks();
    const stretched = createWebAudioSession({
      audioContext: kept.audioContext,
      audioBus: kept.audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples,
      wavCmdVolumeMultipliers: new Map(),
      tempo: 2,
    });
    stretched.start();
    stretched.triggerEventAt?.(mkEvent('01', '03'), 4);
    expect(kept.trackedBufferSources[0]!.node.start).toHaveBeenCalledWith(0, 2);
  });

  test('with crossfades on, crossfades a seek: partway voices fade in, on-time ones play whole, queued ones never', () => {
    vi.useFakeTimers();
    const { audioContext, audioBus, trackedBufferSources, createdGains, keyMixer, bgmMixer } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([
        ['kick.wav', makeMockAudioBuffer()],
        ['bgm.wav', makeMockAudioBuffer()],
      ]),
      wavCmdVolumeMultipliers: new Map(),
      seekCrossfadeSeconds: 0.5,
    });
    session.start();
    // The start opens on-time key and BGM gains at full volume, and partway ones fading in from silence.
    const [firstKey, firstBGM, firstPartwayKey, firstPartwayBGM] = createdGains;
    expect(vi.mocked(firstKey!.connect)).toHaveBeenCalledWith(keyMixer);
    expect(vi.mocked(firstBGM!.connect)).toHaveBeenCalledWith(bgmMixer);
    expect(vi.mocked(firstPartwayKey!.connect)).toHaveBeenCalledWith(keyMixer);
    expect(vi.mocked(firstPartwayBGM!.connect)).toHaveBeenCalledWith(bgmMixer);
    expect(firstBGM!.gain.value).toBe(1);
    expect(vi.mocked(firstBGM!.gain.linearRampToValueAtTime)).not.toHaveBeenCalled();
    expect(firstPartwayBGM!.gain.value).toBe(0);
    expect(vi.mocked(firstPartwayBGM!.gain.linearRampToValueAtTime)).toHaveBeenCalledWith(1, 0.5);
    session.triggerEvent?.(mkEvent('11', '01'));
    session.triggerEvent?.(mkEvent('01', '03'));
    // A BGM cue queued ahead of the audio clock.
    session.scheduleEvent?.(mkEvent('01', '03'), 0.2);
    expect(trackedBufferSources.map((source) => source.connectedTo)).toEqual([firstKey, firstBGM, firstBGM]);

    session.seek?.(12);
    // The old position fades out and the voices that started stop once it is silent; the queued one stops at once.
    for (const gain of [firstKey, firstBGM, firstPartwayKey, firstPartwayBGM])
      expect(vi.mocked(gain!.gain.linearRampToValueAtTime)).toHaveBeenLastCalledWith(0, 0.5);
    expect(vi.mocked(trackedBufferSources[0]!.node.stop)).toHaveBeenCalledWith(0.5);
    expect(vi.mocked(trackedBufferSources[2]!.node.stop)).toHaveBeenLastCalledWith();
    const [nextKey, nextBGM, , nextPartwayBGM] = createdGains.slice(4);
    // The new position's on-time voices play at full volume at once; the ones it starts partway fade in.
    session.triggerEvent?.(mkEvent('01', '03'));
    session.triggerEventAt?.(mkEvent('01', '03'), 0.25);
    expect(trackedBufferSources[3]!.connectedTo).toBe(nextBGM);
    // A voice started partway goes through a gain of its own (its fade-in at the sample's cut) first.
    const partwayVoice = trackedBufferSources[4]!.connectedTo;
    expect(
      partwayVoice === nextPartwayBGM ||
        (vi.mocked(partwayVoice!.connect).mock.calls[0]?.[0] as unknown) === nextPartwayBGM,
    ).toBe(true);
    expect(nextBGM!.gain.value).toBe(1);
    expect(vi.mocked(nextPartwayBGM!.gain.linearRampToValueAtTime)).toHaveBeenCalledWith(1, 0.5);
    expect(nextKey).toBeDefined();
    // The old gains go once the fade is over.
    vi.advanceTimersByTime(600);
    expect(vi.mocked(firstBGM!.disconnect)).toHaveBeenCalled();
    vi.useRealTimers();
  });

  test('a seek stops what plays and puts the dynamic volumes back to the chart start', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([
        ['kick.wav', makeMockAudioBuffer()],
        ['bgm.wav', makeMockAudioBuffer()],
      ]),
      wavCmdVolumeMultipliers: new Map(),
    });
    session.start();
    session.triggerEvent?.(mkEvent('11', '01'));
    session.triggerEvent?.(mkEvent('01', '03'));
    session.triggerEvent?.(mkEvent('97', '40'));
    session.seek?.(12);
    expect(trackedBufferSources.every((source) => vi.mocked(source.node.stop).mock.calls.length === 1)).toBe(true);
    // Nothing is left for a lane's long-note release to stop.
    session.stopChannel?.('11');
    expect(vi.mocked(trackedBufferSources[0]!.node.stop).mock.calls).toHaveLength(1);
    // The BGM plays at full volume again until the engine replays the changes before the second sought.
    session.triggerEvent?.(mkEvent('01', '03'));
    expect(trackedBufferSources[2]!.connectedTo).toBe(audioBus.bgmMixer);
  });

  test("schedules a NONSTOP chart's fades from its start, a seek and a tempo change", () => {
    const { audioContext, audioBus } = createMocks();
    const retime = vi.fn();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map(),
      wavCmdVolumeMultipliers: new Map(),
      playbackRate: 2,
      playbackRateFollowsTempo: true,
      stageMixer: { stageOf: () => undefined, rate: () => 1, bgmInput: () => undefined, retime },
    });
    const clock = audioContext as { currentTime: number };
    clock.currentTime = 5;
    session.start();
    const contextTimeAt = (call: number) => retime.mock.calls[call]![1] as (seconds: number) => number;
    expect(retime.mock.calls[0]![0]).toBe(0);
    // At tempo 2 chart second 10 is 5 s after the start.
    expect(contextTimeAt(0)(10)).toBe(10);
    clock.currentTime = 7;
    session.seek?.(30);
    expect(retime.mock.calls[1]![0]).toBe(30);
    expect(contextTimeAt(1)(40)).toBe(12);
    clock.currentTime = 8;
    // One second at tempo 2 later the chart is at 32; from there it runs at tempo 1.
    session.setTempo?.(1);
    expect(retime.mock.calls[2]![0]).toBe(32);
    expect(contextTimeAt(2)(40)).toBe(16);
    session.seek?.(2);
    expect(retime.mock.calls[3]![0]).toBe(2);
    expect(contextTimeAt(3)(5)).toBe(11);
  });

  test("schedules a NONSTOP chart's fades from the second before the chart a play starts at", () => {
    const { audioContext, audioBus } = createMocks();
    (audioContext as { currentTime: number }).currentTime = 5;
    // At tempo 2 chart second 0 is one second after the start, or two after a start delayed by one.
    for (const [chartStartDelayMs, zeroAt] of [
      [undefined, 6],
      [1000, 7],
    ] as const) {
      const retime = vi.fn();
      createWebAudioSession({
        audioContext,
        audioBus,
        resolvedChart: resolveChart(makeChartWithSamples()),
        decodedSamples: new Map(),
        wavCmdVolumeMultipliers: new Map(),
        playbackRate: 2,
        playbackRateFollowsTempo: true,
        chartStartDelayMs,
        stageMixer: { stageOf: () => undefined, rate: () => 1, bgmInput: () => undefined, retime },
      }).start(-2);
      const contextTimeAt = retime.mock.calls[0]![1] as (seconds: number) => number;
      expect(contextTimeAt(0)).toBe(zeroAt);
    }
  });

  test('applies #WAVCMD per-slot gain via an intermediate GainNode', () => {
    const { audioContext, audioBus, trackedBufferSources, keyMixer } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([['kick.wav', makeMockAudioBuffer()]]),
      wavCmdVolumeMultipliers: new Map([['01', 0.5]]),
    });

    session.triggerEvent?.(mkEvent('11', '01'));

    expect(audioContext.createGain).toHaveBeenCalledTimes(1);
    // The source connects to the gain node first (not directly to keyMixer); the per-slot gain then connects to
    // the mixer.
    expect(trackedBufferSources[0]!.connectedTo).not.toBe(keyMixer);
  });

  test('disconnects the #WAVCMD GainNode when the source ends', () => {
    const { audioContext, audioBus, trackedBufferSources, createdGains } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([['kick.wav', makeMockAudioBuffer()]]),
      wavCmdVolumeMultipliers: new Map([['01', 0.5]]),
    });

    session.triggerEvent?.(mkEvent('11', '01'));
    trackedBufferSources[0]!.node.onended?.(new Event('ended') as Event);

    expect(trackedBufferSources[0]!.node.disconnect).toHaveBeenCalled();
    expect(createdGains[0]!.disconnect).toHaveBeenCalled();
  });

  test('plays different continuation slices independently and deduplicates one chord slice', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const chart = makeChartWithSamples();
    chart.sourceFormat = 'bmson';
    const first = mkEvent('11', '01');
    const continuation = mkEvent('12', '01', { position: [1, 4], bmson: { c: true } });
    const chord = mkEvent('13', '01', { position: [1, 4], bmson: { c: true } });
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(chart),
      decodedSamples: new Map([['kick.wav', makeMockAudioBuffer(5)]]),
      wavCmdVolumeMultipliers: new Map(),
      bmsonSlicePlayback: new Map([
        [first, { offsetSeconds: 0, durationSeconds: 0.5 }],
        [continuation, { offsetSeconds: 0.5, durationSeconds: 0.5 }],
        [chord, { offsetSeconds: 0.5, durationSeconds: 0.5 }],
      ]),
    });

    session.triggerEvent?.(first);
    session.triggerEvent?.(continuation);
    session.triggerEvent?.(chord);

    expect(trackedBufferSources).toHaveLength(2);
    // Each cut slice rings on past its end for the fade-out that overlaps the next slice's fade-in.
    expect(trackedBufferSources[0]!.node.start).toHaveBeenCalledWith(0, 0, 0.5 + SAMPLE_SLICE_FADE_SECONDS);
    expect(trackedBufferSources[1]!.node.start).toHaveBeenCalledWith(0, 0.5, 0.5 + SAMPLE_SLICE_FADE_SECONDS);
    expect(trackedBufferSources[0]!.node.stop).not.toHaveBeenCalled();
    // A miss never invokes triggerEvent; the first slice's duration already prevents audio leaking into that note.
    trackedBufferSources[1]!.node.onended?.(new Event('ended'));
    session.triggerEvent?.(chord);
    expect(trackedBufferSources).toHaveLength(3);
    session.seek?.(0);
    session.triggerEvent?.(continuation);
    expect(trackedBufferSources).toHaveLength(4);
  });

  test('ramps a slice that cuts its file in and out on its own gain, and leaves a whole-file slice alone', () => {
    const { audioContext, audioBus, trackedBufferSources, createdGains } = createMocks();
    const chart = makeChartWithSamples();
    chart.sourceFormat = 'bmson';
    const first = mkEvent('11', '01');
    const continuation = mkEvent('12', '01', { position: [1, 4], bmson: { c: true } });
    const whole = mkEvent('13', '02');
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(chart),
      decodedSamples: new Map([
        ['kick.wav', makeMockAudioBuffer(1)],
        ['snare.wav', makeMockAudioBuffer(1)],
      ]),
      wavCmdVolumeMultipliers: new Map([['01', 0.5]]),
      bmsonSlicePlayback: new Map([
        [first, { offsetSeconds: 0, durationSeconds: 0.5 }],
        [continuation, { offsetSeconds: 0.5 }],
        [whole, { offsetSeconds: 0 }],
      ]),
      playbackRate: 2,
    });
    (audioContext as { currentTime: number }).currentTime = 1;

    session.triggerEvent?.(first);
    session.triggerEvent?.(continuation);
    session.triggerEvent?.(whole);

    // The first slice starts at the top of the file and only fades out, past its end, from its #WAVCMD level.
    const firstGain = createdGains[0]!.gain as unknown as Record<string, ReturnType<typeof vi.fn>>;
    expect(firstGain.setValueAtTime.mock.calls).toEqual([[0.5, 1.25]]);
    expect(firstGain.linearRampToValueAtTime.mock.calls).toEqual([[0, 1.25 + SAMPLE_SLICE_FADE_SECONDS / 2]]);
    // The last slice plays to the file's end and only fades in.
    const lastGain = createdGains[1]!.gain as unknown as Record<string, ReturnType<typeof vi.fn>>;
    expect(lastGain.setValueAtTime.mock.calls).toEqual([[0, 1]]);
    expect(lastGain.linearRampToValueAtTime.mock.calls).toEqual([[0.5, 1 + SAMPLE_SLICE_FADE_SECONDS / 2]]);
    expect(trackedBufferSources[1]!.node.start).toHaveBeenCalledWith(1, 0.5);
    // A whole-file voice at unity gain needs no gain node.
    expect(createdGains).toHaveLength(2);
    expect(trackedBufferSources[2]!.node.start).toHaveBeenCalledWith(1);
  });

  test('a sound started partway after it rang out still cuts the voice of its slice that sounded before it', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const chart = makeChartWithSamples();
    chart.sourceFormat = 'bmson';
    const long = mkEvent('11', '01');
    const short = mkEvent('11', '01', { position: [1, 4] });
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(chart),
      decodedSamples: new Map([['kick.wav', makeMockAudioBuffer(2)]]),
      wavCmdVolumeMultipliers: new Map(),
      bmsonSlicePlayback: new Map([
        [long, { sliceId: 'kick', offsetSeconds: 0 }],
        [short, { sliceId: 'kick', offsetSeconds: 0, durationSeconds: 0.2 }],
      ]),
      playbackRate: 1,
    });
    session.start();
    // At 1 s the long voice would still ring, but the short one cut it at 0.5 s and rang out by 0.7 s.
    session.triggerEventAt?.(long, 1);
    expect(trackedBufferSources).toHaveLength(1);
    session.triggerEventAt?.(short, 0.5);
    expect(trackedBufferSources).toHaveLength(1);
    expect(trackedBufferSources[0]!.node.stop).toHaveBeenCalled();
  });

  test('plays an LRX note at its own rate, gain and balance, and ramps its attack and release', () => {
    const { audioContext, audioBus, trackedBufferSources, createdGains } = createMocks();
    const connectable = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    Object.assign(audioContext, {
      createChannelSplitter: vi.fn(connectable),
      createChannelMerger: vi.fn(connectable),
    });
    const chart = makeChartWithSamples();
    chart.sourceFormat = 'lrx';
    const shaped = mkEvent('01', '03');
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(chart),
      decodedSamples: new Map([['bgm.wav', makeMockAudioBuffer(1)]]),
      wavCmdVolumeMultipliers: new Map(),
      bmsonSlicePlayback: new Map([
        [
          shaped,
          {
            offsetSeconds: 0,
            durationSeconds: 0.5,
            gain: 0.5,
            pan: 0.5,
            rate: 0.5,
            attackSeconds: 0.1,
            releaseSeconds: 0.2,
          },
        ],
      ]),
    });
    (audioContext as { currentTime: number }).currentTime = 1;
    session.triggerEvent?.(shaped);

    const source = trackedBufferSources[0]!.node;
    expect(source.playbackRate.value).toBe(0.5);
    // The sample window rings on past its length for the release.
    expect(source.start).toHaveBeenCalledWith(1, 0, 0.7);
    // Its balance (the left channel at half), then the note gain, on gain nodes of their own.
    const [leftGain, rightGain, voiceGain] = createdGains;
    expect([leftGain!.gain.value, rightGain!.gain.value]).toEqual([0.5, 1]);
    const ramps = voiceGain!.gain as unknown as Record<string, ReturnType<typeof vi.fn>>;
    // Attack 0.1 s and release 0.2 s of the sample last 0.2 s and 0.4 s at half rate; the release starts after 1 s.
    expect(ramps.setValueAtTime.mock.calls[0]).toEqual([0, 1]);
    expect(ramps.linearRampToValueAtTime.mock.calls).toEqual([
      [0.5, 1.2],
      [0, 2.4],
    ]);
  });

  test('stops the previous BMS source when the same #WAV slot is retriggered', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([['kick.wav', makeMockAudioBuffer(5)]]),
      wavCmdVolumeMultipliers: new Map(),
    });

    session.triggerEvent?.(mkEvent('11', '01'));
    const firstSource = trackedBufferSources[0]!.node;
    session.triggerEvent?.(mkEvent('12', '01'));

    expect(trackedBufferSources).toHaveLength(2);
    expect(firstSource.stop).toHaveBeenCalledTimes(1);
    expect(firstSource.disconnect).toHaveBeenCalled();
  });

  test('cuts a synthesized sound only by a later sound of its voice, not of its whole slot', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const chart = makeChartWithSamples();
    chart.bms.bmd = true;
    chart.resources.wav['01'] = 'P0 N60 V100 G48';
    // A gate of 48 ticks lasts 500 ms at 120 BPM, and 1 s at 60 BPM from the second measure on.
    const short = mkEvent('11', '01');
    const shortAgain = mkEvent('13', '01', { position: [1, 2] });
    const long = mkEvent('12', '01', { measure: 1 });
    chart.events = [short, shortAgain, mkEvent('03', '3C', { measure: 1 }), long];
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(chart),
      decodedSamples: new Map(),
      wavCmdVolumeMultipliers: new Map(),
      synthesizedSamples: new Map([
        [short, makeMockAudioBuffer(1)],
        [long, makeMockAudioBuffer(2)],
        [shortAgain, makeMockAudioBuffer(1)],
      ]),
    });

    session.triggerEvent?.(short);
    session.triggerEvent?.(long);
    const [first, second] = trackedBufferSources.map((tracked) => tracked.node);
    // A gate of another length is another voice: both sound.
    expect(first!.stop).not.toHaveBeenCalled();
    session.triggerEvent?.(shortAgain);
    expect(first!.stop).toHaveBeenCalledTimes(1);
    expect(second!.stop).not.toHaveBeenCalled();
  });

  test('plays the chart’s MIDI file on the BGM bus, and partway after a seek', () => {
    const { audioContext, audioBus, trackedBufferSources, bgmMixer } = createMocks();
    const midiFile = { event: createMIDIFileEvent(), seconds: 0, path: 'song.mid', buffer: makeMockAudioBuffer(60) };
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map(),
      wavCmdVolumeMultipliers: new Map(),
      midiFiles: [midiFile],
    });
    expect(session.backgroundSounds).toEqual([midiFile]);

    session.triggerEvent?.(midiFile.event);
    expect(trackedBufferSources[0]!.buffer).toBe(midiFile.buffer);
    session.triggerEventAt?.(midiFile.event, 12.5);
    expect(trackedBufferSources).toHaveLength(2);
    expect(vi.mocked(trackedBufferSources[1]!.node.start).mock.calls[0]![1]).toBeCloseTo(12.5, 9);
    // Past its end nothing is left to hear.
    session.triggerEventAt?.(midiFile.event, 61);
    expect(trackedBufferSources).toHaveLength(2);
    // A voice reaches the BGM bus itself or through its own gain.
    const { connectedTo } = trackedBufferSources[0]!;
    const reached =
      connectedTo === bgmMixer ? [bgmMixer] : vi.mocked(connectedTo!.connect).mock.calls.map(([to]) => to);
    expect(reached).toContain(bgmMixer);
  });

  test('schedules the previous BMS source to stop when a later same-slot BGM cue starts', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([['bgm.wav', makeMockAudioBuffer(5)]]),
      wavCmdVolumeMultipliers: new Map(),
    });

    session.scheduleEvent(mkEvent('01', '03'), 1);
    const firstSource = trackedBufferSources[0]!.node;
    session.scheduleEvent(mkEvent('01', '03'), 2);

    expect(trackedBufferSources).toHaveLength(2);
    expect(firstSource.stop).toHaveBeenCalledWith(2);
  });

  test('reports its write head ahead of the output clock and starts a scheduled sound at its due time', () => {
    const { audioContext, audioBus, trackedBufferSources, bgmMixer } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([['bgm.wav', makeMockAudioBuffer(5)]]),
      wavCmdVolumeMultipliers: new Map(),
      getChartStartContextTime: () => 1,
    });
    (audioContext as { currentTime: number }).currentTime = 1.25;
    const clock = session.getClockState!();
    expect(clock.outputSeconds).toBeCloseTo(0.25, 9);
    expect(clock.scheduledSeconds - clock.outputSeconds).toBeCloseTo(WEB_AUDIO_SCHEDULE_AHEAD_SECONDS, 9);

    // Due at 0.28 s of the chart's output clock: context time 1.28, not when it was queued.
    session.scheduleEventAt(mkEvent('01', '03'), 0.28);
    expect(trackedBufferSources[0]!.connectedTo).toBe(bgmMixer);
    expect(trackedBufferSources[0]!.node.start).toHaveBeenCalledWith(1.28);
    // One already due plays at once.
    session.scheduleEventAt(mkEvent('01', '03', { measure: 1 }), 0.2);
    expect(trackedBufferSources[1]!.node.start).toHaveBeenCalledWith(1.25);
  });

  test('runs its clock the output latency behind the context once started, and schedules sounds to be heard on it', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    let measured = 0.03;
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([['bgm.wav', makeMockAudioBuffer(5)]]),
      wavCmdVolumeMultipliers: new Map(),
      chartStartDelayMs: 10,
      getOutputDelaySeconds: () => measured,
    });
    const clockAt = (seconds: number) => {
      (audioContext as { currentTime: number }).currentTime = seconds;
      return session.getClockState!();
    };
    // Not started: the context's clock and the session's own start delay.
    expect(clockAt(1).outputSeconds).toBeCloseTo(1, 9);
    expect(session.chartStartDelayMs).toBe(10);

    session.start();
    // Read once at the start, held after.
    measured = 0.2;
    expect(session.chartStartDelayMs).toBeCloseTo(40, 9);
    const clock = clockAt(2);
    expect(clock.outputSeconds).toBeCloseTo(1.97, 9);
    // The write head stays on the context, where the sounds go out.
    expect(clock.scheduledSeconds).toBeCloseTo(2 + WEB_AUDIO_SCHEDULE_AHEAD_SECONDS, 9);
    // A sound due at 2.01 on the clock goes out at context time 2.01 and is heard when the clock reads 2.01.
    session.scheduleEventAt(mkEvent('01', '03'), 2.01);
    expect(trackedBufferSources[0]!.node.start).toHaveBeenCalledWith(2.01);
    // Never behind zero.
    expect(clockAt(0.01).outputSeconds).toBe(0);
  });

  test('ignores a missing or invalid output latency', () => {
    const { audioContext, audioBus } = createMocks();
    for (const delay of [Number.NaN, -0.1]) {
      const session = createWebAudioSession({
        audioContext,
        audioBus,
        resolvedChart: resolveChart(makeChartWithSamples()),
        decodedSamples: new Map(),
        wavCmdVolumeMultipliers: new Map(),
        getOutputDelaySeconds: () => delay,
      });
      session.start();
      (audioContext as { currentTime: number }).currentTime = 1;
      expect(session.getClockState!().outputSeconds).toBeCloseTo(1, 9);
      expect(session.chartStartDelayMs).toBe(0);
    }
  });

  test('a volume change scheduled ahead applies to the voices that start from its time', () => {
    const { audioContext, audioBus, createdGains } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([['bgm.wav', makeMockAudioBuffer(5)]]),
      wavCmdVolumeMultipliers: new Map(),
    });
    session.scheduleEventAt(mkEvent('97', '80'), 0.04);
    // Starts before the change: the old level, so no per-voice gain.
    session.triggerEvent?.(mkEvent('01', '03'));
    expect(createdGains).toHaveLength(0);
    // Starts after it: the new level.
    session.scheduleEventAt(mkEvent('01', '03', { measure: 1 }), 0.045);
    expect(createdGains).toHaveLength(1);
    expect((createdGains[0]!.gain as unknown as { value: number }).value).toBeCloseTo(0x80 / 0xff, 6);
    // Once the clock passes it, a voice started at once takes it too.
    (audioContext as { currentTime: number }).currentTime = 0.05;
    session.triggerEvent?.(mkEvent('01', '03', { measure: 2 }));
    expect(createdGains).toHaveLength(2);
  });

  test('a voice queued ahead cuts a same-slot voice started before it, and stays the one a later voice cuts', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([['kick.wav', makeMockAudioBuffer(5)]]),
      wavCmdVolumeMultipliers: new Map(),
    });
    session.scheduleEventAt(mkEvent('01', '01'), 0.04);
    const queued = trackedBufferSources[0]!.node;
    // A press of the slot now: it sounds until the queued voice starts, which it must not cancel.
    session.triggerEvent?.(mkEvent('11', '01'));
    const pressed = trackedBufferSources[1]!.node;
    expect(queued.stop).not.toHaveBeenCalled();
    expect(pressed.stop).toHaveBeenCalledWith(0.04);
    (audioContext as { currentTime: number }).currentTime = 0.1;
    session.triggerEvent?.(mkEvent('12', '01'));
    expect(queued.stop).toHaveBeenCalledWith(0.1);
  });

  test('stopChannel halts the most recent BufferSource on that channel', () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([['kick.wav', makeMockAudioBuffer()]]),
      wavCmdVolumeMultipliers: new Map(),
    });

    session.triggerEvent?.(mkEvent('11', '01'));
    const source = trackedBufferSources[0]!.node;
    session.stopChannel?.('11');
    expect(source.stop).toHaveBeenCalled();
  });

  test('applies #xxx97 / #xxx98 dynamic volume only to voices triggered afterward', () => {
    const { audioContext, audioBus, trackedBufferSources, createdGains, keyMixer, bgmMixer } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([
        ['kick.wav', makeMockAudioBuffer(5)],
        ['bgm.wav', makeMockAudioBuffer(5)],
      ]),
      wavCmdVolumeMultipliers: new Map(),
    });

    // A BGM voice playing BEFORE the volume change keeps its level: no per-voice gain node, no bus write.
    session.triggerEvent?.(mkEvent('01', '03'));
    expect(trackedBufferSources[0]!.connectedTo).toBe(bgmMixer);

    // `#xxx97 80` — ~half volume for SUBSEQUENT BGM voices (0x80 / 0xff ≈ 0.5019).
    session.triggerEvent?.(mkEvent('97', '80'));
    // Spec: already-playing voices are untouched — the shared bus mixers must not be written.
    expect(
      (bgmMixer.gain as unknown as { setValueAtTime: ReturnType<typeof vi.fn> }).setValueAtTime,
    ).not.toHaveBeenCalled();

    // The next BGM voice picks the new level up as its initial per-voice gain.
    session.triggerEvent?.(mkEvent('01', '03'));
    expect(createdGains).toHaveLength(1);
    expect((createdGains[0]!.gain as unknown as { value: number }).value).toBeCloseTo(0x80 / 0xff, 6);

    // `#xxx98 FF` — unity on the key side: no gain node needed, the source connects straight to the key mixer.
    session.triggerEvent?.(mkEvent('98', 'FF'));
    session.triggerEvent?.(mkEvent('11', '01'));
    expect(
      (keyMixer.gain as unknown as { setValueAtTime: ReturnType<typeof vi.fn> }).setValueAtTime,
    ).not.toHaveBeenCalled();
    expect(trackedBufferSources.at(-1)!.connectedTo).toBe(keyMixer);
  });

  test('dispose hard-stops every still-playing source so they do not survive into the next chart', async () => {
    const { audioContext, audioBus, trackedBufferSources } = createMocks();
    const session = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map([
        ['kick.wav', makeMockAudioBuffer()],
        ['snare.wav', makeMockAudioBuffer()],
      ]),
      wavCmdVolumeMultipliers: new Map(),
    });

    session.triggerEvent?.(mkEvent('11', '01'));
    session.triggerEvent?.(mkEvent('12', '02'));
    await session.dispose();
    for (const tracked of trackedBufferSources) {
      expect(tracked.node.stop).toHaveBeenCalled();
    }
  });

  test('reports the configured backendLabel + chartStartDelayMs (defaults applied)', () => {
    const { audioContext, audioBus } = createMocks();
    const defaults = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map(),
      wavCmdVolumeMultipliers: new Map(),
    });
    expect(defaults.backendLabel).toBe('web-audio');
    expect(defaults.chartStartDelayMs).toBe(0);

    const overridden = createWebAudioSession({
      audioContext,
      audioBus,
      resolvedChart: resolveChart(makeChartWithSamples()),
      decodedSamples: new Map(),
      wavCmdVolumeMultipliers: new Map(),
      backendLabel: 'web-audio-with-recorder',
      chartStartDelayMs: 25,
    });
    expect(overridden.backendLabel).toBe('web-audio-with-recorder');
    expect(overridden.chartStartDelayMs).toBe(25);
  });
});

describe('clampSampleOffset / clampSampleDuration', () => {
  test('clampSampleOffset collapses non-finite / negative inputs to zero and saturates near EOF', () => {
    expect(clampSampleOffset(undefined, 1)).toBe(0);
    expect(clampSampleOffset(-1, 1)).toBe(0);
    expect(clampSampleOffset(Number.NaN, 1)).toBe(0);
    expect(clampSampleOffset(0.5, 1)).toBe(0.5);
    // Equal-or-past EOF clamps to just before the tail so Web Audio still emits something.
    expect(clampSampleOffset(2, 1)).toBeCloseTo(1 - 1e-3, 6);
  });

  test('clampSampleDuration returns undefined for missing / nonpositive input and caps at remaining tail', () => {
    expect(clampSampleDuration(undefined, 1, 0)).toBeUndefined();
    expect(clampSampleDuration(0, 1, 0)).toBeUndefined();
    expect(clampSampleDuration(-1, 1, 0)).toBeUndefined();
    expect(clampSampleDuration(0.3, 1, 0.5)).toBeCloseTo(0.3, 6);
    expect(clampSampleDuration(2, 1, 0.5)).toBeCloseTo(0.5, 6);
  });
});

describe('decodedSampleKey', () => {
  test('resolves dot segments, doubled and back slashes, and case', () => {
    expect(decodedSampleKey('./Sound/Kick.WAV')).toBe('sound/kick.wav');
    expect(decodedSampleKey('bms\\..\\common//Snare.ogg')).toBe('common/snare.ogg');
    expect(decodedSampleKey('kick.wav')).toBe(decodedSampleKey('KICK.wav'));
  });
});

test('maps extended bmson resource keys and source slices into keep-pitch FIT buffers', async () => {
  const { audioContext, audioBus, trackedBufferSources } = createMocks();
  const event = mkEvent('11', '100');
  const chart = makeChartWithSamples();
  chart.sourceFormat = 'bmson';
  chart.idBase = 62;
  chart.resources.wav['100'] = 'kick.wav';
  const session = createWebAudioSession({
    audioContext,
    audioBus,
    resolvedChart: resolveChart(chart),
    decodedSamples: new Map([['kick.wav', makeMockAudioBuffer(5)]]),
    wavCmdVolumeMultipliers: new Map(),
    bmsonSlicePlayback: new Map([[event, { offsetSeconds: 2, durationSeconds: 1 }]]),
    stageMixer: { stageOf: () => 0, rate: () => 1, sliceRate: () => 2, bgmInput: () => undefined },
  });
  session.start();
  session.triggerEvent?.(event);
  expect(trackedBufferSources[0]!.node.start).toHaveBeenCalledWith(0, 1, 0.5 + SAMPLE_SLICE_FADE_SECONDS);
  await session.dispose();
});

describe('createWebAudioSession: guide sounds', () => {
  const baseContext = () => {
    const mocks = createMocks();
    return {
      mocks,
      context: {
        audioContext: mocks.audioContext,
        audioBus: mocks.audioBus,
        resolvedChart: resolveChart(makeChartWithSamples()),
        decodedSamples: new Map<string, AudioBuffer>(),
        wavCmdVolumeMultipliers: new Map<string, number>(),
        playbackRate: 1,
      },
    };
  };

  test('plays a judgment’s guide sound on the key bus, at once', () => {
    const { mocks, context } = baseContext();
    const great = makeMockAudioBuffer(0.2);
    const session = createWebAudioSession({ ...context, guideSounds: new Map([['GR', great]]) });
    session.playGuideSound!('GR');
    expect(mocks.trackedBufferSources).toHaveLength(1);
    const played = mocks.trackedBufferSources[0]!;
    expect(played.buffer).toBe(great);
    expect(played.connectedTo).toBe(mocks.keyMixer);
    expect(played.node.start).toHaveBeenCalledOnce();
    // The same sound overlaps itself, and one the sound set lacks plays nothing.
    session.playGuideSound!('GR');
    session.playGuideSound!('PG');
    expect(mocks.trackedBufferSources).toHaveLength(2);
  });

  test('a session without guide sounds has no playGuideSound, so the engine plays none', () => {
    const { context } = baseContext();
    expect(createWebAudioSession(context).playGuideSound).toBeUndefined();
    expect(createWebAudioSession({ ...context, guideSounds: new Map() }).playGuideSound).toBeUndefined();
  });
});
