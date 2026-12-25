import type { ResolvedChart } from '@be-music/chart-model';
import type { BeatorajaPlayChartLayout } from '../play-stage.ts';
import type { BeatorajaPlayScroll } from './scroll-placement.ts';

export interface ConditionalTimeline {
  /** The chart on the path picked so far, as the play scrolls it. The session replaces it on each choice. */
  readonly activePlayChart?: ResolvedChart;
  readonly beatAtSeconds?: BeatorajaPlayChartLayout['beatAtSeconds'];
  readonly bpmGuideEvents?: BeatorajaPlayChartLayout['guideEvents'];
}

/**
 * The layout of the path a `#CONDITIONAL` play takes, read every frame and built once per choice. `resolveScroll` gives
 * the path's scroll by the rules `initial` was made with: the session's own mapper also applies HS-FIX, which this skin
 * does not.
 */
export function followConditionalTimeline(
  initial: BeatorajaPlayChartLayout,
  play: ConditionalTimeline,
  resolveScroll: (
    active: ResolvedChart,
  ) => Pick<BeatorajaPlayScroll, 'scrollMapper' | 'timelineBeats' | 'beatToSeconds' | 'barLines'>,
): () => BeatorajaPlayChartLayout {
  let previous: ResolvedChart | undefined;
  let current = initial;
  return () => {
    const active = play.activePlayChart;
    if (active === undefined || active === previous) return current;
    previous = active;
    const scroll = resolveScroll(active);
    const events = play.bpmGuideEvents ?? [];
    current = {
      ...initial,
      beatAtSeconds: play.beatAtSeconds,
      beatToSeconds: scroll.beatToSeconds,
      scrollMapper: scroll.scrollMapper,
      timelineBeats: scroll.timelineBeats,
      guideEvents: events,
      markers: {
        ...initial.markers,
        group: scroll.barLines,
        bpm: events.filter((event) => event.kind === 'bpm').map((event) => event.beat),
        stop: events.filter((event) => event.kind === 'stop').map((event) => event.beat),
      },
    };
    return current;
  };
}
