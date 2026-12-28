import {
  createMIDIFileEvent,
  midiFileSampleKey,
  type TimingResolver,
  type TimedSampleTrigger,
} from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicEvent } from '@be-music/chart-source';
import type { TimedPlayableNote } from '@be-music/player-engine/display';
import { describe, expect, it } from 'vite-plus/test';
import {
  resolveAudioEndSeconds,
  resolveGameplayAudioTailCleanupDelayMs,
  resolvePostChartResultDelayMs,
} from './result-delay.ts';

const resolver = {
  beatToSeconds: (beat) => beat * 0.5,
} satisfies Pick<TimingResolver, 'beatToSeconds'>;

function note(overrides: Partial<TimedPlayableNote>): TimedPlayableNote {
  return {
    event: mkEvent('11', '01'),
    channel: '11',
    beat: 0,
    seconds: 0,
    judged: false,
    ...overrides,
  };
}

function mkEvent(channel: string, value: string): BeMusicEvent {
  return { measure: 0, position: [0, 1], channel, value };
}

function mockBuffer(duration: number): AudioBuffer {
  return { duration } as AudioBuffer;
}

describe('resolvePostChartResultDelayMs', () => {
  it('waits about two 4/4 measures after the last note before result transition', () => {
    const delay = resolvePostChartResultDelayMs(
      [note({ beat: 4, seconds: 2 }), note({ beat: 12, seconds: 6 })],
      resolver,
      6,
    );

    expect(delay).toBe(4000);
  });

  it('uses the long-note tail as the delay anchor', () => {
    const delay = resolvePostChartResultDelayMs(
      [note({ beat: 4, seconds: 2, endBeat: 8, endSeconds: 4 })],
      resolver,
      4,
    );

    expect(delay).toBe(4000);
  });

  it('keeps a one-frame delay when the target time has already passed', () => {
    expect(resolvePostChartResultDelayMs([note({ beat: 4, seconds: 2 })], resolver, 20)).toBe(50);
  });
});

describe('resolveGameplayAudioTailCleanupDelayMs', () => {
  it('keeps an EXWAV-only tail alive using the effective sample filename', () => {
    const chart = createEmptyJSON('bms');
    chart.bms.exWAV = { '01': 'v 0 tail.wav' };
    expect(
      resolveGameplayAudioTailCleanupDelayMs({
        chart,
        notes: [note({ seconds: 1 })],
        autoSampleTriggers: [],
        decodedSamples: new Map([['tail.wav', mockBuffer(3)]]),
        currentSeconds: 2,
      }),
    ).toBe(2500);
  });
  it('keeps the gameplay audio graph alive until the longest known sample tail ends', () => {
    const chart = createEmptyJSON('bms');
    chart.resources.wav = { '01': 'short.wav', '02': 'tail.wav' };
    const autoEvent = mkEvent('01', '02');

    const delay = resolveGameplayAudioTailCleanupDelayMs({
      chart,
      notes: [note({ event: mkEvent('11', '01'), seconds: 3 })],
      autoSampleTriggers: [{ event: autoEvent, seconds: 5 } satisfies Pick<TimedSampleTrigger, 'event' | 'seconds'>],
      decodedSamples: new Map([
        ['short.wav', mockBuffer(1)],
        ['tail.wav', mockBuffer(4)],
      ]),
      currentSeconds: 6,
    });

    expect(delay).toBe(3500);
  });

  it('honors bmson slice duration when estimating the remaining audio tail', () => {
    const chart = createEmptyJSON('bmson');
    chart.resources.wav = { '01': 'voice.wav' };
    const event = mkEvent('11', '01');

    const delay = resolveGameplayAudioTailCleanupDelayMs({
      chart,
      notes: [note({ event, seconds: 10 })],
      autoSampleTriggers: [],
      decodedSamples: new Map([['voice.wav', mockBuffer(8)]]),
      bmsonSlicePlayback: new Map([[event, { offsetSeconds: 2, durationSeconds: 1.25 }]]),
      currentSeconds: 10.5,
    });

    expect(delay).toBe(1250);
  });
});

describe('resolveAudioEndSeconds', () => {
  const chart = createEmptyJSON('bms');
  chart.resources.wav = { '01': 'short.wav', '02': 'tail.wav' };
  const sounds = {
    chart,
    notes: [note({ event: mkEvent('11', '01'), seconds: 6 })],
    autoSampleTriggers: [{ event: mkEvent('01', '02'), seconds: 5 }],
    decodedSamples: new Map([
      ['short.wav', mockBuffer(1)],
      ['tail.wav', mockBuffer(4)],
    ]),
  };

  it('ends with the sound that rings the longest, not the one that starts last', () => {
    expect(resolveAudioEndSeconds(sounds)).toBe(9);
    expect(resolveAudioEndSeconds({ ...sounds, autoSampleTriggers: [] })).toBe(7);
  });

  it('counts a sample stretched to the tempo in chart time', () => {
    expect(resolveAudioEndSeconds(sounds, 1.5)).toBe(11);
  });

  it('plays a stage’s samples at its rate, and cuts its slices out of the stretched ones', () => {
    // The tail's stage plays at 0.8x: 4 s of it take 5 s.
    const stageMixer = { stageOf: (key: string) => (key === '02' ? 1 : undefined), rate: () => 0.8 };
    expect(resolveAudioEndSeconds({ ...sounds, stageMixer })).toBe(10);
    // With the pitch kept, a slice of 2 s is 2.5 s of the buffer that was stretched to the stage.
    const [tail] = sounds.autoSampleTriggers;
    const bmsonSlicePlayback = new Map([[tail!.event, { offsetSeconds: 0.8, durationSeconds: 2 }]]);
    const stretched = { ...stageMixer, rate: () => 1, sliceRate: () => 0.8 };
    expect(resolveAudioEndSeconds({ ...sounds, notes: [], bmsonSlicePlayback, stageMixer: stretched })).toBe(7.5);
  });

  it('waits for a MIDI file, which no trigger names, at the rate of its NONSTOP stage', () => {
    const midiFiles = [{ event: createMIDIFileEvent(1), seconds: 2, buffer: mockBuffer(10) }];
    expect(resolveAudioEndSeconds({ ...sounds, midiFiles })).toBe(12);
    expect(resolveAudioEndSeconds({ ...sounds, midiFiles }, 1.5)).toBe(17);
    const stageMixer = { stageOf: (key: string) => (key === midiFileSampleKey(1) ? 1 : undefined), rate: () => 0.8 };
    expect(resolveAudioEndSeconds({ ...sounds, midiFiles, stageMixer })).toBe(14.5);
  });

  it('is 0 without a decoded sound', () => {
    expect(resolveAudioEndSeconds({ ...sounds, decodedSamples: new Map() })).toBe(0);
  });
});
