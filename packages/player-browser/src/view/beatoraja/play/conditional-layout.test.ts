import { expect, test } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { resolveChart, type ResolvedChart } from '@be-music/chart-model';
import type { ScrollModifier } from '@be-music/player-engine/lanes';
import { createScrollDistanceMapper } from '@be-music/player-engine/display';
import { followConditionalTimeline, type ConditionalTimeline } from './conditional-layout.ts';
import { resolveBeatorajaPlayScroll } from './scroll-placement.ts';

const LAYOUT = {
  variant: '7',
  scrollMapper: undefined,
  timelineBeats: undefined,
  beatToSeconds: undefined,
  reversal: undefined,
  markers: { group: [0, 4, 8, 12], time: [], bpm: [2], stop: [] },
  autoPlay: false,
} as const;

const chartOf = (lines: string) => resolveChart(parseChart(`#BPM 120\n#WAV01 a.wav\n${lines}`, 'bms'));

function follow(
  play: ConditionalTimeline,
  options: { ignoreSpeed?: boolean; scrollModifierApplied?: ScrollModifier } = {},
) {
  const { scrollModifierApplied, ...scroll } = options;
  return followConditionalTimeline(LAYOUT, play, (active) =>
    resolveBeatorajaPlayScroll(
      active.source,
      { resolvedPlayChart: active, preparedChart: { scrollModifierApplied } },
      scroll,
    ),
  );
}

type MutablePlay = { -readonly [Key in keyof ConditionalTimeline]: ConditionalTimeline[Key] };

test('tracks conditional tempo and STOP guides', () => {
  const play: MutablePlay = { beatAtSeconds: (s) => 2 * s };
  const read = follow(play);
  expect(read().markers.bpm).toEqual([2]);
  play.activePlayChart = chartOf('#BPM02 240\n#00008:02\n#00011:01\n#00111:01\n#SCROLL01 2\n#000SC:01');
  play.beatAtSeconds = (s) => 4 * s;
  play.bpmGuideEvents = [{ beat: 4, kind: 'stop', text: 'STOP', seconds: 1 }];
  const selected = read();
  expect(selected.markers).toEqual({ group: [0, 4], time: [], bpm: [], stop: [4] });
  expect(selected.beatAtSeconds?.(1)).toBe(4);
  expect(selected.beatToSeconds?.(4)).toBe(1);
  expect(Array.from(selected.timelineBeats!)).toEqual([0, 4]);
  expect(read()).toBe(selected);
});

test('takes a path chosen before the first frame', () => {
  const read = follow({ beatAtSeconds: (s) => 4 * s, activePlayChart: chartOf('#00111:01') });
  expect(read().beatAtSeconds?.(1)).toBe(4);
});

test('places the section lines by the measure lengths of the branch in play', () => {
  const play: MutablePlay = { beatAtSeconds: (s) => 2 * s };
  const read = follow(play);
  const choose = (length: string): readonly number[] => {
    play.activePlayChart = chartOf(`#00011:01\n${length}\n#00211:01\n#00311:01`);
    return read().markers.group;
  };
  expect(read().markers.group).toEqual([0, 4, 8, 12]);
  expect(choose('#00102:0.5')).toEqual([0, 4, 6, 10]);
  expect(choose('#00111:01')).toEqual([0, 4, 8, 12]);
});

test('scrolls by the branch in play without the session’s own HS-FIX', () => {
  const play: MutablePlay & { scrollMapper: unknown } = {
    beatAtSeconds: (s) => 2 * s,
    // What the session scrolls its other skins by under HS-FIX CONSTANT.
    scrollMapper: createScrollDistanceMapper([{ beat: 0, speed: 3 }], [], { invalidDistance: 0 }),
  };
  const read = follow(play);
  const constant = follow(play, { ignoreSpeed: true });
  const choose = (scroll: string): ResolvedChart => (play.activePlayChart = chartOf(`#00111:01\n${scroll}`));
  choose('#00211:01');
  expect(read().scrollMapper).toBeUndefined();
  choose('#SCROLL01 2\n#000SC:01');
  expect(read().scrollMapper!.distanceBetween(0, 4)).toBe(8);
  choose('#SPEED01 0.5\n#000SP:01');
  expect(read().scrollMapper!.distanceBetween(0, 4)).toBe(2);
  expect(constant().scrollMapper).toBeUndefined();
});
