import { resolveChart, type TimedSampleTrigger } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { SAMPLE_SLICE_FADE_SECONDS } from '@be-music/shared-utils/core';
import { describe, expect, it } from 'vite-plus/test';
import {
  previewVoiceRate,
  resolveChartWindowCarryOver,
  resolvePreviewSounds,
  resolvePreviewVoice,
} from './preview-voices.ts';

const resolveBMS = (...lines: string[]) => resolveChart(parseChart(lines.join('\n'), 'bms'));
const buffer = (duration: number): AudioBuffer => ({ duration }) as AudioBuffer;

describe('resolvePreviewSounds', () => {
  it('has the slots’ effects, and the files whose own sample rate an #EXWAV frequency needs', () => {
    const sounds = resolvePreviewSounds(
      resolveBMS(
        '#WAV01 a.wav',
        '#WAV02 b.wav',
        '#EXWAV03 f 22050 c.wav',
        '#WAVCMD 00 01 72',
        '#WAVCMD 02 02 500',
        '#00111:010203',
      ),
    );
    expect(sounds.wavResources).toMatchObject({ '01': 'a.wav', '02': 'b.wav', '03': 'c.wav' });
    expect(sounds.modifiers.get('01')).toEqual({ semitones: 12 });
    expect(sounds.modifiers.get('02')).toEqual({ durationSeconds: 0.25 });
    expect(sounds.modifiers.get('03')).toEqual({ frequencyHz: 22_050 });
    expect([...sounds.nativeRatePaths]).toEqual(['c.wav']);
  });

  it('multiplies a slot’s volume, the BGM or key volume in force, and the note’s own gain', () => {
    // 120 BPM: both volumes change on measure 1's line, at 2 s.
    const resolved = resolveBMS(
      '#BPM 120',
      '#WAV01 a.wav',
      '#WAV02 b.wav',
      '#WAVCMD 01 02 50',
      '#00001:01',
      '#00011:02',
      '#00197:80',
      '#00198:40',
      '#00101:01',
      '#00111:02',
    );
    const { gainOf } = resolvePreviewSounds(resolved);
    const gains = resolved.sampleTriggers.map(
      (trigger) => [trigger.channel, trigger.seconds, gainOf(trigger)] as const,
    );
    const gainAt = (channel: string, seconds: number): number =>
      gains.find((entry) => entry[0] === channel && entry[1] === seconds)![2];
    expect(gainAt('01', 0)).toBe(1);
    expect(gainAt('11', 0)).toBe(0.5);
    expect(gainAt('01', 2)).toBeCloseTo(0x80 / 0xff, 6);
    expect(gainAt('11', 2)).toBeCloseTo((0.5 * 0x40) / 0xff, 6);
    const lrxNote = { ...resolved.sampleTriggers[0]!, sampleGain: 0.25 };
    expect(gainOf(lrxNote)).toBe(0.25);
  });

  it('changes no volume past a negative-BPM reversal, where a play’s events stop', () => {
    const resolved = resolveBMS('#BPM 120', '#BPM01 -120', '#WAV01 a.wav', '#00001:01', '#00108:01', '#00297:40');
    expect(resolved.reversal).toBeDefined();
    const late = { ...resolved.sampleTriggers[0]!, seconds: 100 };
    expect(resolvePreviewSounds(resolved).gainOf(late)).toBe(1);
  });
});

describe('resolvePreviewVoice', () => {
  it('plays a whole sample to its end without ramps', () => {
    expect(resolvePreviewVoice({ seconds: 1, sampleOffsetSeconds: 0 }, { buffer: buffer(2) }, 1)).toEqual({
      offsetSeconds: 0,
      envelope: { fadeIn: 0, fadeOut: 0 },
      playbackRate: 1,
    });
  });

  it('fades a bmson slice at the ends where it cuts its sample', () => {
    const voice = resolvePreviewVoice(
      { seconds: 1, sampleOffsetSeconds: 0.5, sampleDurationSeconds: 0.5 },
      { buffer: buffer(4) },
      1,
    );
    expect(voice).toEqual({
      offsetSeconds: 0.5,
      lengthSeconds: 0.5,
      envelope: { fadeIn: SAMPLE_SLICE_FADE_SECONDS, fadeOut: SAMPLE_SLICE_FADE_SECONDS },
      playbackRate: 1,
    });
  });

  it('starts a sound from before the window partway, at an LRX note’s own rate and past its attack', () => {
    const trigger = { seconds: 1, sampleOffsetSeconds: 0, samplePlaybackRate: 2, sampleAttackSeconds: 0.5 };
    expect(resolvePreviewVoice(trigger, { buffer: buffer(4) }, 1)).toMatchObject({
      offsetSeconds: 0,
      envelope: { fadeIn: 0.5 },
      playbackRate: 2,
    });
    // One second on, the note is two seconds into its sample.
    expect(resolvePreviewVoice(trigger, { buffer: buffer(4) }, 1, 2)).toMatchObject({
      offsetSeconds: 2,
      envelope: { fadeIn: SAMPLE_SLICE_FADE_SECONDS },
      playbackRate: 2,
    });
    // Two seconds on, it has played out.
    expect(resolvePreviewVoice(trigger, { buffer: buffer(4) }, 1, 3)).toBeUndefined();
  });

  it('plays a sample faster at a faster tempo, and one made for the tempo as it is', () => {
    const slice = { seconds: 0, sampleOffsetSeconds: 1, sampleDurationSeconds: 1 };
    expect(resolvePreviewVoice(slice, { buffer: buffer(4) }, 2)).toMatchObject({
      offsetSeconds: 1,
      lengthSeconds: 1,
      playbackRate: 2,
    });
    // The part from 0.5 s on of the 4 s sample, stretched to run twice as fast.
    const atTempo = { sourceSeconds: 4, segmentStart: 0.5 };
    expect(resolvePreviewVoice(slice, { buffer: buffer(1), atTempo }, 2)).toEqual({
      offsetSeconds: 0.25,
      lengthSeconds: 0.5,
      envelope: { fadeIn: SAMPLE_SLICE_FADE_SECONDS / 2, fadeOut: SAMPLE_SLICE_FADE_SECONDS / 2 },
      playbackRate: 1,
    });
  });

  it('sounds nothing from past the sample’s end', () => {
    expect(resolvePreviewVoice({ seconds: 0, sampleOffsetSeconds: 3 }, { buffer: buffer(2) }, 1)).toBeUndefined();
  });
});

describe('resolveChartWindowCarryOver', () => {
  it('starts a whole sample as far in as the window is past its trigger', () => {
    expect(resolveChartWindowCarryOver({ seconds: 1, sampleOffsetSeconds: 0 }, 4, 2.5)).toEqual({ offsetSeconds: 1.5 });
  });

  it('starts a bmson slice partway with what is left of it', () => {
    expect(
      resolveChartWindowCarryOver({ seconds: 1, sampleOffsetSeconds: 10, sampleDurationSeconds: 3 }, 60, 2),
    ).toEqual({ offsetSeconds: 11, durationSeconds: 2 });
  });

  it('is as far into a sample as its own rate has played', () => {
    expect(resolveChartWindowCarryOver({ seconds: 1, sampleOffsetSeconds: 0, samplePlaybackRate: 0.5 }, 4, 3)).toEqual({
      offsetSeconds: 1,
    });
  });

  it('drops a sample that has finished, or one that does not start before the window', () => {
    expect(resolveChartWindowCarryOver({ seconds: 1, sampleOffsetSeconds: 0 }, 1, 2)).toBeUndefined();
    expect(
      resolveChartWindowCarryOver({ seconds: 1, sampleOffsetSeconds: 0, sampleDurationSeconds: 0.5 }, 9, 2),
    ).toBeUndefined();
    expect(resolveChartWindowCarryOver({ seconds: 2, sampleOffsetSeconds: 0 }, 4, 2)).toBeUndefined();
  });
});

describe('previewVoiceRate', () => {
  it('is a trigger’s own rate, and 1 without a usable one', () => {
    const rateOf = (samplePlaybackRate?: number): number =>
      previewVoiceRate({ samplePlaybackRate } as Pick<TimedSampleTrigger, 'samplePlaybackRate'>);
    expect(rateOf(1.5)).toBe(1.5);
    expect(rateOf(undefined)).toBe(1);
    expect(rateOf(0)).toBe(1);
  });
});
