import type { ResolvedChart } from '@be-music/chart-model';
import { computeBeatorajaMeasureBaseBeats } from '../../../chart/beatoraja/timing.ts';
import type { BeatorajaPlayChartLayout } from '../play-stage.ts';

export interface ConditionalTimeline {
  /** The chart on the path picked so far, whose measure lengths place the section lines. */
  readonly activePlayChart?: Pick<ResolvedChart, 'source' | 'timing'>;
  readonly beatAtSeconds?: BeatorajaPlayChartLayout['beatAtSeconds'];
  readonly timingResolver?: { beatToSeconds: (beat: number) => number };
  readonly bpmGuideEvents?: BeatorajaPlayChartLayout['guideEvents'];
  readonly laneTimelineBeats?: ArrayLike<number>;
  readonly scrollMapper?: BeatorajaPlayChartLayout['scrollMapper'];
}

/** The session replaces its seconds-to-beat resolver on each choice. Rebuild markers once per choice. */
export function followConditionalTimeline(initial: BeatorajaPlayChartLayout, play: ConditionalTimeline) {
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
      scrollMapper: play.scrollMapper,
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
