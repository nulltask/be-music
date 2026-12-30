import { describe, expect, test } from 'vite-plus/test';
import { createConditionalRun, type ConditionalPlay } from './conditional-play.ts';
import { createBackgroundSoundCursor, createRealtimeAudioCursor } from './play-audio-cursor.ts';

const items = [{ seconds: 0 }, { seconds: 0.5 }, { seconds: 0.5 }, { seconds: 1 }, { seconds: 2 }];

describe('createRealtimeAudioCursor', () => {
  test('fires every item due by the reference time once, in order', () => {
    const fired: number[] = [];
    const cursor = createRealtimeAudioCursor(items, (item) => fired.push(items.indexOf(item)));
    cursor.triggerUntil(0.5);
    expect(fired).toEqual([0, 1, 2]);
    cursor.triggerUntil(0.5);
    cursor.triggerUntil(0.9);
    expect(fired).toEqual([0, 1, 2]);
    expect(cursor.done).toBe(false);
    cursor.triggerUntil(5);
    expect(fired).toEqual([0, 1, 2, 3, 4]);
    expect(cursor.done).toBe(true);
  });

  test('takes an item a hair past the reference time, and nothing before the chart starts', () => {
    const fired: number[] = [];
    const cursor = createRealtimeAudioCursor(items, (item) => fired.push(item.seconds));
    // A play that starts before its chart: nothing is due until the chart's second 0.
    cursor.triggerUntil(-1);
    cursor.triggerUntil(-0.01);
    expect(fired).toEqual([]);
    cursor.triggerUntil(0);
    expect(fired).toEqual([0]);
    // Within a microsecond of the reference counts as due (float drift of a chart second).
    cursor.triggerUntil(0.5 - 5e-7);
    expect(fired).toEqual([0, 0.5, 0.5]);
  });

  test('caps the reference time with the clamp', () => {
    const fired: number[] = [];
    const cursor = createRealtimeAudioCursor(
      items,
      (item) => fired.push(item.seconds),
      (seconds) => Math.min(seconds, 0.9),
    );
    cursor.triggerUntil(10);
    expect(fired).toEqual([0, 0.5, 0.5]);
    expect(cursor.done).toBe(false);
  });

  test('an empty list is done from the start', () => {
    const cursor = createRealtimeAudioCursor([], () => {
      throw new Error('nothing to fire');
    });
    cursor.triggerUntil(10);
    expect(cursor.done).toBe(true);
  });

  test('seeks forward past the items due by then, handing each one how long ago it was due', () => {
    const fired: number[] = [];
    const ringing: [number, number][] = [];
    const cursor = createRealtimeAudioCursor(items, (item) => fired.push(item.seconds));
    cursor.seek(1.25, (item, offsetSeconds) => ringing.push([item.seconds, offsetSeconds]));
    expect(fired).toEqual([]);
    expect(ringing).toEqual([
      [0, 1.25],
      [0.5, 0.75],
      [0.5, 0.75],
      [1, 0.25],
    ]);
    cursor.triggerUntil(5);
    expect(fired).toEqual([2]);
  });

  test('seeks backwards: the items after the new reference fire again', () => {
    const fired: number[] = [];
    const ringing: number[] = [];
    const cursor = createRealtimeAudioCursor(items, (item) => fired.push(item.seconds));
    cursor.triggerUntil(5);
    expect(cursor.done).toBe(true);
    cursor.seek(0.6, (item) => ringing.push(item.seconds));
    expect(ringing).toEqual([0, 0.5, 0.5]);
    expect(cursor.done).toBe(false);
    cursor.triggerUntil(5);
    expect(fired).toEqual([0, 0.5, 0.5, 1, 2, 1, 2]);
  });

  test('a seek without a callback fires the items it passes, from the start, under the clamp', () => {
    const fired: number[] = [];
    const cursor = createRealtimeAudioCursor(
      items,
      (item) => fired.push(item.seconds),
      (seconds) => Math.min(seconds, 0.9),
    );
    cursor.seek(1.5);
    expect(fired).toEqual([0, 0.5, 0.5]);
    cursor.seek(0.2);
    expect(fired).toEqual([0, 0.5, 0.5, 0]);
  });
});

describe('createBackgroundSoundCursor', () => {
  const sound = (measure: number, seconds: number, branch?: number) => ({
    event: {
      measure,
      channel: '01',
      position: [0, 1] as const,
      value: '01',
      ...(branch !== undefined ? { prepared: { conditional: { block: 0, branch } } } : {}),
    },
    seconds,
  });
  const played = (
    sounds: ReturnType<typeof sound>[],
    chartInPlay: { reversal: { seconds: number; beat: number } | undefined },
    conditional?: ConditionalPlay,
  ) => {
    const fired: number[] = [];
    const passed: number[] = [];
    const cursor = createBackgroundSoundCursor(sounds, conditional, chartInPlay, ({ event }) =>
      fired.push(event.measure),
    );
    cursor.triggerUntil(10);
    expect(cursor.done).toBe(true);
    cursor.seek(10, ({ event }) => passed.push(event.measure));
    return { fired, passed };
  };

  test('neither fires nor passes in a seek what a negative-BPM reversal cuts', () => {
    const chartInPlay = { reversal: { seconds: 2, beat: 4 } };
    expect(played([sound(1, 1), sound(2, 2), sound(3, 3)], chartInPlay)).toEqual({ fired: [1, 2], passed: [1, 2] });
  });

  test('reads the reversal at the time of the sound: a branch taken can move it', () => {
    const chartInPlay: { reversal: { seconds: number; beat: number } | undefined } = { reversal: undefined };
    const fired: number[] = [];
    const cursor = createBackgroundSoundCursor([sound(1, 1), sound(3, 3)], undefined, chartInPlay, ({ event }) =>
      fired.push(event.measure),
    );
    cursor.triggerUntil(1);
    chartInPlay.reversal = { seconds: 2, beat: 4 };
    cursor.triggerUntil(5);
    expect(fired).toEqual([1]);
  });

  test('neither fires nor passes in a seek the sounds of a branch not taken', () => {
    const conditional = {
      blocks: [{ seconds: 1, defaultBranch: 0, closed: true }],
      run: { ...createConditionalRun(1), selections: [1] },
    } as unknown as ConditionalPlay;
    const sounds = [sound(1, 0.5, 0), sound(2, 0.5, 1), sound(3, 2, 0), sound(4, 2, 1), sound(5, 3)];
    // Ahead of its block the default branch plays, from it on the one taken.
    expect(played(sounds, { reversal: undefined }, conditional)).toEqual({ fired: [1, 4, 5], passed: [1, 4, 5] });
  });
});
