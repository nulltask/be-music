/**
 * The graphs of LR2's result screen: `#SRC_GAUGECHART_*` and `#SRC_SCORECHART`. LR2 paints one with the source's cell,
 * stamped at every step along the field and at every height between two steps, so a graph has the colour of its
 * picture. {@link layoutLR2ResultGraph} says where the cells go; the result view draws them.
 */

import { clamp } from '@be-music/shared-utils/core';

/** A point of a graph: how far along the field it is, 0..1, and how high, 0..1. */
export interface LR2GraphPoint {
  readonly x: number;
  readonly y: number;
}

/** A run of cells over one step of a graph, in the skin's pixels. */
export interface LR2GraphRun {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface LR2ResultGraphInput {
  /** The graph's points by `x`; the height of one holds until the next, as LR2 samples the running play. */
  readonly points: readonly LR2GraphPoint[];
  /** The bottom-left corner of the field, and the size of the cell stamped (the destination's rect). */
  readonly cell: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly fieldWidth: number;
  readonly fieldHeight: number;
  /** How much of the field's width shows, 0..1. */
  readonly reveal: number;
  /** The heights the graph draws, 0..1: at least `from`, and below `below`. All of them when absent. */
  readonly band?: { readonly from: number; readonly below: number };
}

/**
 * Where the cells of a result graph go: at each step of the cell's width, a run from the height before it to its own.
 * The gauge graph's two lines share one field, one drawing the gauge below the clear border and the other from it on:
 * `band` keeps a line to its heights, cutting a run that crosses the border.
 */
export function layoutLR2ResultGraph(input: LR2ResultGraphInput): LR2GraphRun[] {
  const { points, cell, fieldWidth, fieldHeight, band } = input;
  const width = Math.max(1, Math.abs(cell.w));
  const thickness = Math.max(1, Math.abs(cell.h));
  const length = fieldWidth * clamp(input.reveal, 0, 1);
  if (points.length === 0 || fieldWidth <= 0 || fieldHeight <= 0) return [];
  const runs: LR2GraphRun[] = [];
  let index = 0;
  let previous = clamp(points[0]!.y, 0, 1);
  for (let step = 0; step < length; step += width) {
    while (index + 1 < points.length && points[index + 1]!.x * fieldWidth <= step) index += 1;
    const height = clamp(points[index]!.y, 0, 1);
    const run = cutToBand(Math.min(previous, height), Math.max(previous, height), height, band);
    previous = height;
    if (run === undefined) continue;
    const top = cell.y - run.high * fieldHeight;
    const last = runs.at(-1);
    const next = {
      x: cell.x + step,
      y: top,
      width,
      height: (run.high - run.low) * fieldHeight + thickness,
    };
    // A level stretch is one run, not a cell per step.
    if (last !== undefined && last.y === next.y && last.height === next.height && last.x + last.width === next.x) {
      runs[runs.length - 1] = { ...last, width: last.width + width };
    } else {
      runs.push(next);
    }
  }
  return runs;
}

/** The part of the run from `low` to `high` a line draws, or `undefined` for none; `height` is where the run ends. */
function cutToBand(
  low: number,
  high: number,
  height: number,
  band: LR2ResultGraphInput['band'],
): { readonly low: number; readonly high: number } | undefined {
  if (band === undefined) return { low, high };
  if (low === high) return height >= band.from && height < band.below ? { low, high } : undefined;
  if (high < band.from || low >= band.below) return undefined;
  return { low: Math.max(low, band.from), high: Math.min(high, band.below) };
}

/**
 * The EX score a fixed score paces at over a play, as the play screen paces it: its share of the notes judged by then.
 * The play's own EX-score graph has a sample per judgment, so a sample's place in it is that share.
 */
export function paceLR2ScoreGraph(
  history: readonly { readonly progress: number }[],
  exScore: number,
  exMax: number,
): LR2GraphPoint[] {
  if (history.length === 0 || exMax <= 0) return [];
  const last = Math.max(1, history.length - 1);
  return history.map((sample, index) => ({ x: sample.progress, y: (exScore * (index / last)) / exMax }));
}
