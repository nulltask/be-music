import { test, expect } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { resolveChart } from '@be-music/chart-model';
import { createScrollDistanceMapper } from '@be-music/player-engine/display';
import { followConditionalTimeline } from './conditional-layout.ts';
test('tracks conditional tempo and STOP guides', () => {
  const play = {
    beatAtSeconds: (s: number) => 2 * s,
    bpmGuideEvents: [{ beat: 4, kind: 'stop' as const, text: 'STOP', seconds: 1 }],
    laneTimelineBeats: [0, 4, 8],
    timingResolver: { beatToSeconds: (beat: number) => beat / 4 },
  };
  const read = followConditionalTimeline(
    {
      variant: '7',
      scrollMapper: undefined,
      timelineBeats: undefined,
      beatToSeconds: undefined,
      reversal: undefined,
      markers: { group: [0, 4, 8], time: [], bpm: [2], stop: [] },
      autoPlay: false,
    },
    play,
  );
  expect(read().markers.bpm).toEqual([2]);
  play.beatAtSeconds = (s) => 4 * s;
  const selected = read();
  expect(selected.markers).toEqual({ group: [0, 4, 8], time: [], bpm: [], stop: [4] });
  expect(selected.beatAtSeconds?.(1)).toBe(4);
  expect(selected.beatToSeconds?.(4)).toBe(1);
  expect(selected.timelineBeats).toBe(play.laneTimelineBeats);
  expect(read()).toBe(selected);
});

test('places the section lines by the measure lengths of the branch in play', () => {
  const chart = (length: string) =>
    resolveChart(parseChart(`#BPM 120\n#WAV01 a.wav\n#00011:01\n${length}\n#00211:01\n#00311:01`, 'bms'));
  const play = {
    beatAtSeconds: (s: number) => 2 * s,
    activePlayChart: undefined as ReturnType<typeof chart> | undefined,
  };
  const read = followConditionalTimeline(
    {
      variant: '7',
      scrollMapper: undefined,
      timelineBeats: undefined,
      beatToSeconds: undefined,
      reversal: undefined,
      markers: { group: [0, 4, 8, 12], time: [], bpm: [], stop: [] },
      autoPlay: false,
    },
    play,
  );
  const choose = (length: string): readonly number[] => {
    play.activePlayChart = chart(length);
    play.beatAtSeconds = (s) => 2 * s;
    return read().markers.group;
  };
  expect(read().markers.group).toEqual([0, 4, 8, 12]);
  expect(choose('#00102:0.5')).toEqual([0, 4, 6, 10]);
  expect(choose('#00111:01')).toEqual([0, 4, 8, 12]);
});

test('scrolls by the branch in play without the session’s own HS-FIX', () => {
  const chart = (scroll: string) => resolveChart(parseChart(`#BPM 120\n#WAV01 a.wav\n#00111:01\n${scroll}`, 'bms'));
  const play = {
    beatAtSeconds: (s: number) => 2 * s,
    activePlayChart: undefined as ReturnType<typeof chart> | undefined,
    // What the session scrolls its other skins by under HS-FIX CONSTANT.
    scrollMapper: createScrollDistanceMapper([{ beat: 0, speed: 3 }], [], { invalidDistance: 0 }),
  };
  const layout = {
    variant: '7',
    scrollMapper: undefined,
    timelineBeats: undefined,
    beatToSeconds: undefined,
    reversal: undefined,
    markers: { group: [0, 4], time: [], bpm: [], stop: [] },
    autoPlay: false,
  } as const;
  const read = followConditionalTimeline(layout, play);
  const constant = followConditionalTimeline(layout, play, { ignoreSpeed: true });
  const choose = (scroll: string) => {
    play.activePlayChart = chart(scroll);
    play.beatAtSeconds = (s) => 2 * s;
  };
  choose('#00211:01');
  expect(read().scrollMapper).toBeUndefined();
  choose('#SCROLL01 2\n#000SC:01');
  expect(read().scrollMapper!.distanceBetween(0, 4)).toBe(8);
  choose('#SPEED01 0.5\n#000SP:01');
  expect(read().scrollMapper!.distanceBetween(0, 4)).toBe(2);
  expect(constant().scrollMapper).toBeUndefined();
});
