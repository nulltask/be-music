// The graphs a beatoraja skin draws of a chart outside its play, each worked out the first time the skin asks: most
// skins draw one or none of them, and every one walks the whole chart.

import type { ResolvedChart } from '@be-music/chart-model';
import type { PlayResult } from '@be-music/player-scene-model';
import type { BeatorajaJudgeStateTracker } from '@be-music/skin-beatoraja/scene';
import { computeBeatorajaBPMGraph, type BeatorajaBPMGraph, type BeatorajaPlayedScroll } from './bpm-graph.ts';
import {
  computeBeatorajaChartNoteDistribution,
  trackBeatorajaJudgeStates,
  type BeatorajaChartNoteDistribution,
} from './note-distribution.ts';

export interface BeatorajaChartGraphsOptions {
  /** The scroll modifier of the play the BPM graph is of; the chart's own BPM × SCROLL without one. */
  readonly played?: BeatorajaPlayedScroll;
  /** The judgments the judge graphs follow; nothing has judged the notes without them. */
  readonly judgments?: PlayResult['judgments'];
}

/** One chart's graphs. Each reads `undefined` for a chart that does not resolve. */
export class BeatorajaChartGraphs {
  private readonly resolve: () => ResolvedChart | undefined;
  private readonly options: BeatorajaChartGraphsOptions;
  // Kept in a box, since a graph worked out as `undefined` is not worked out again either.
  private keptChart: { readonly value: ResolvedChart | undefined } | undefined;
  private keptBPMGraph: { readonly value: BeatorajaBPMGraph | undefined } | undefined;
  private keptDistribution: BeatorajaChartNoteDistribution | undefined;
  private keptJudgeStates: BeatorajaJudgeStateTracker | undefined;

  /** `resolve` resolves the chart; it runs once, when the first graph is asked for. */
  public constructor(resolve: () => ResolvedChart | undefined, options: BeatorajaChartGraphsOptions = {}) {
    this.resolve = resolve;
    this.options = options;
  }

  /** The chart the graphs are of. */
  public get chart(): ResolvedChart | undefined {
    this.keptChart ??= { value: this.resolve() };
    return this.keptChart.value;
  }

  /** Its BPM × SCROLL over its length ({@link computeBeatorajaBPMGraph}). */
  public get bpmGraph(): BeatorajaBPMGraph | undefined {
    if (this.keptBPMGraph === undefined) {
      const { chart } = this;
      this.keptBPMGraph = {
        value: chart !== undefined ? computeBeatorajaBPMGraph(chart, this.options.played) : undefined,
      };
    }
    return this.keptBPMGraph.value;
  }

  /** Its notes per second. */
  public get distribution(): BeatorajaChartNoteDistribution | undefined {
    const { chart } = this;
    if (chart === undefined) return undefined;
    this.keptDistribution ??= computeBeatorajaChartNoteDistribution(chart);
    return this.keptDistribution;
  }

  /** The judge graphs of its notes. */
  public get judgeStates(): BeatorajaJudgeStateTracker | undefined {
    const { distribution } = this;
    if (distribution === undefined) return undefined;
    if (this.keptJudgeStates === undefined) {
      this.keptJudgeStates = trackBeatorajaJudgeStates(distribution);
      if (this.options.judgments !== undefined) this.keptJudgeStates.follow(this.options.judgments);
    }
    return this.keptJudgeStates;
  }
}
