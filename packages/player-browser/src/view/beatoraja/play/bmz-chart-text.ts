import { buildChartTextTimeline, type ChartTextTimeline, type ResolvedChart } from '@be-music/chart-model';
import type { NonstopStitchMap } from '@be-music/player-engine/course';
import { findLastIndexAtOrBefore } from '@be-music/shared-utils/core';

/** From a chart second on: when the text shown was selected, and the text of a miss. */
interface TextSpan {
  readonly seconds: number;
  /** The second of the text event; absent before a chart's first one. */
  readonly selectedAt?: number;
  readonly missText?: string;
}

function spansOf(
  { cues, missText }: ChartTextTimeline,
  startSeconds: number,
  endSeconds: number,
  toPlay: (seconds: number) => number,
): TextSpan[] {
  const miss = missText !== undefined ? { missText } : {};
  const spans: TextSpan[] = [{ seconds: startSeconds, ...miss }];
  for (const cue of cues) {
    const selectedAt = toPlay(cue.seconds);
    if (selectedAt < endSeconds) spans.push({ seconds: Math.max(startSeconds, selectedAt), selectedAt, ...miss });
  }
  return spans;
}

/**
 * When a play's texts change (`#TEXTxx` on channel 99) and what a miss shows (`#TEXT00`). The engine's frames carry the
 * text itself; this gives a skin the rest. A NONSTOP play reads each stage's own chart.
 */
export class BMZChartText {
  private readonly spans: readonly TextSpan[];

  public constructor(chart: ResolvedChart, stages?: NonstopStitchMap['chartText']) {
    this.spans =
      stages?.flatMap(({ timeline, startSeconds, endSeconds, offsetSeconds, rate }) =>
        spansOf(timeline, startSeconds, endSeconds, (seconds) => offsetSeconds + seconds / rate),
      ) ??
      spansOf(
        buildChartTextTimeline(chart.source, chart.timing),
        Number.NEGATIVE_INFINITY,
        Number.POSITIVE_INFINITY,
        (seconds) => seconds,
      );
  }

  public at(seconds: number): Omit<TextSpan, 'seconds'> | undefined {
    return this.spans[findLastIndexAtOrBefore(this.spans, seconds, (span) => span.seconds)];
  }
}
