import type { ResolvedChart } from '@be-music/chart-model';
import { computeBeatorajaMeasureBaseBeats } from '../../../chart/beatoraja/timing.ts';
import type { BeatorajaPlayChartLayout } from '../play-stage.ts';
import { mapBeatorajaScroll } from './scroll-placement.ts';

export interface ConditionalTimeline {
  /** The chart on the path picked so far: its measure lengths place the section lines, its scroll the notes. */
  readonly activePlayChart?: Pick<ResolvedChart, 'source' | 'timing' | 'scroll' | 'speed'>;
  readonly beatAtSeconds?: BeatorajaPlayChartLayout['beatAtSeconds'];
  readonly timingResolver?: { beatToSeconds: (beat: number) => number };
  readonly bpmGuideEvents?: BeatorajaPlayChartLayout['guideEvents'];
  readonly laneTimelineBeats?: ArrayLike<number>;
}

/**
 * The session replaces its seconds-to-beat resolver on each choice. Rebuild markers once per choice. `scroll` is what
 * `initial.scrollMapper` was made with: the session's own mapper also applies HS-FIX, which this skin does not.
 */
export function followConditionalTimeline(
  initial: BeatorajaPlayChartLayout,
  play: ConditionalTimeline,
  scroll: Parameters<typeof mapBeatorajaScroll>[1] = {},
) {
  let previous = play.beatAtSeconds;
  let current = initial;
  return () => {
    if (previous === play.beatAtSeconds) return current;
    previous = play.beatAtSeconds;
    const events = play.bpmGuideEvents ?? [];
    current = {
      ...initial,
      beatAtSeconds: previous,
      beatToSeconds: play.timingResolver?.beatToSeconds,
      scrollMapper: play.activePlayChart ? mapBeatorajaScroll(play.activePlayChart, scroll) : initial.scrollMapper,
      timelineBeats: play.laneTimelineBeats,
      guideEvents: events,
      markers: {
        ...initial.markers,
        ...(play.activePlayChart ? { group: computeBeatorajaMeasureBaseBeats(play.activePlayChart.source) } : {}),
        bpm: events.filter((event) => event.kind === 'bpm').map((event) => event.beat),
        stop: events.filter((event) => event.kind === 'stop').map((event) => event.beat),
      },
    };
    return current;
  };
}
