import type { ResolvedChart } from '@be-music/chart-model';
import type { BMSConditionalBlock } from '@be-music/chart-source';
import { isConditionalAlternative } from './conditional-branches.ts';
import type { LaneObjectList } from './conditional-shared-objects.ts';
import { withChartOverrides } from './resolved-chart-overrides.ts';

/*
 * Which `#CONDITIONAL` branches the objects of a prepared chart are of. The judge and the sample loaders need those of
 * every branch, because a play picks its branches as it runs; whoever counts, measures or draws a chart needs those of
 * one path through it. Both are lists of the same objects, so a prepared chart names them apart and keeps no list under
 * a name that does not tell.
 */

/** The objects of a chart by kind, as {@link ResolvedChart} lists them. */
export type ChartObjects = Pick<ResolvedChart, LaneObjectList>;

/**
 * What a chart is besides its objects: the source, the tempo map, the timelines, the BGA cues and the chart facts. It
 * does not take the place of a {@link ResolvedChart}, so what reads objects has to be given those of a named path.
 */
export type ChartWithoutObjects = Omit<ResolvedChart, LaneObjectList | 'lastNoteSeconds'>;

/** The objects of `chart`, each list resolved when it is first read. */
export function listChartObjects(chart: ChartObjects): ChartObjects {
  return {
    get notes() {
      return chart.notes;
    },
    get mines() {
      return chart.mines;
    },
    get potions() {
      return chart.potions;
    },
    get invisibleNotes() {
      return chart.invisibleNotes;
    },
    get dummyNotes() {
      return chart.dummyNotes;
    },
    get shadowedNotes() {
      return chart.shadowedNotes;
    },
    get sampleTriggers() {
      return chart.sampleTriggers;
    },
  };
}

/**
 * The chart of the `#DEFAULT` branches of `chart`, which holds the objects of every branch: what a play starts on, and
 * what its TOTAL, its gauge and its counts are of. `chart` itself without `blocks`.
 */
export function selectDefaultObjects(
  chart: ResolvedChart,
  blocks: readonly BMSConditionalBlock[] | undefined,
): ResolvedChart {
  if (blocks === undefined || blocks.length === 0) return chart;
  const select = <Item extends { readonly event: Parameters<typeof isConditionalAlternative>[0] }>(
    list: readonly Item[],
  ): readonly Item[] => list.filter(({ event }) => !isConditionalAlternative(event, blocks));
  const notes = select(chart.notes);
  const mines = select(chart.mines);
  const invisibleNotes = select(chart.invisibleNotes);
  return withChartOverrides(chart, {
    notes,
    mines,
    potions: select(chart.potions),
    invisibleNotes,
    dummyNotes: select(chart.dummyNotes),
    shadowedNotes: select(chart.shadowedNotes),
    sampleTriggers: select(chart.sampleTriggers),
    lastNoteSeconds: [...notes, ...mines, ...invisibleNotes].reduce(
      (last, { seconds, endSeconds }) => Math.max(last, seconds, endSeconds ?? 0),
      0,
    ),
  });
}

/**
 * The chart of `prepared` with the objects of every branch, for whoever loads or schedules what the play can come to
 * sound before it has picked its branches. Nothing may be counted or measured on it.
 */
export function chartOfEveryBranch(prepared: {
  readonly defaultChart: ResolvedChart;
  readonly everyBranch: ChartObjects;
}): ResolvedChart {
  return withChartOverrides(prepared.defaultChart, prepared.everyBranch);
}
