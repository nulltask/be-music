import { test, expect } from 'vite-plus/test';
import { followConditionalTimeline } from './conditional-layout.ts';
test('tracks conditional tempo and STOP guides while retaining measure lines', () => {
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
