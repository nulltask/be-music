import { expect, test } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { resolveChart, type ResolvedChart } from '@be-music/chart-model';
import { resolveChartScroll } from '../../../session/play/play-chart.ts';
import { followConditionalTimeline, type ConditionalTimeline } from './conditional-layout.ts';
import { resolveBeatorajaPlayScroll } from './scroll-placement.ts';

const LAYOUT = {
  variant: '7',
  scrollMapper: undefined,
  noteDrawRules: 'lr2',
  timelineBeats: undefined,
  beatToSeconds: undefined,
  markers: { group: [0, 4, 8, 12], time: [], bpm: [2], stop: [] },
} as const;

const chartOf = (lines: string) => resolveChart(parseChart(`#BPM 120\n#WAV01 a.wav\n${lines}`, 'bms'));

/** Follows `play`, whose session scrolls each path as a play with `options` does. */
function follow(play: ConditionalTimeline, options: Parameters<typeof resolveChartScroll>[0] = {}) {
  return followConditionalTimeline(LAYOUT, play, (active) =>
    resolveBeatorajaPlayScroll(active.source, { resolvedPlayChart: active, ...resolveChartScroll(options, active) }),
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

test('scrolls by the branch in play, as the session does', () => {
  const play: MutablePlay = { beatAtSeconds: (s) => 2 * s };
  const read = follow(play);
  const constant = follow(play, { visualConstant: true });
  const fixed = follow(play, { hsFix: 'CONSTANT' });
  const choose = (scroll: string): ResolvedChart => (play.activePlayChart = chartOf(`#00111:01\n${scroll}`));
  choose('#00211:01');
  expect(read().scrollMapper).toBeUndefined();
  choose('#SCROLL01 2\n#000SC:01');
  expect(read().scrollMapper!.distanceBetween(0, 4)).toBe(8);
  expect(read().noteDrawRules).toBe('beatoraja');
  // HS-FIX CONSTANT leaves the branch's SCROLL out: four beats at 120 BPM are five at 150.
  expect(fixed().scrollMapper!.distanceBetween(0, 4)).toBe(5);
  expect(fixed().noteDrawRules).toBe('lr2');
  choose('#SPEED01 0.5\n#000SP:01');
  expect(read().scrollMapper!.distanceBetween(0, 4)).toBe(2);
  expect(constant().scrollMapper).toBeUndefined();
});
