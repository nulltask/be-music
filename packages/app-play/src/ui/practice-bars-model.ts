// What the PRACTICE bar picker (`practice-bars.ts`) works out without the page: the score it opens, the window a bar's audition sounds, the
// line describing the bars picked, and the bars each chart was last practised on.

import { resolveChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { ChartPreviewWindow } from '@be-music/player-browser/audio';
import {
  chartScoreRangeTimes,
  layoutChartScore,
  type ChartScoreBar,
  type ChartScoreBarRange,
  type ChartScoreLayout,
} from '@be-music/player-ui';
import { formatPracticeTime, resolveListedChart, type PracticeRange } from '@be-music/player-scene-model';
import { clampTempoPercent } from '../play-tempo-settings.ts';
import type { PlayerCopy } from '../player-copy.ts';

/**
 * The score of `chart` the picker opens, as the song list shows the chart (`resolveListedChart`): its bars' times are
 * those of a play on the `#DEFAULT` branches of its `#CONDITIONAL` blocks. `undefined` for a chart with no bar to pick or
 * one that does not resolve.
 */
export function layoutPracticeScore(chart: BeMusicJSON): ChartScoreLayout | undefined {
  try {
    const layout = layoutChartScore(resolveChart(resolveListedChart(chart)), { omitEmptyFirstBar: true });
    return layout.bars.length > 0 ? layout : undefined;
  } catch {
    return undefined;
  }
}

/** The chart seconds a bar's audition sounds: the bar, from its line up to the next one. */
export function practiceBarWindow(bar: Pick<ChartScoreBar, 'startMs' | 'endMs'>): ChartPreviewWindow {
  return { startSeconds: bar.startMs / 1000, endSeconds: Math.max(bar.startMs, bar.endMs) / 1000 };
}

/**
 * Whether a pick sounds its bar: a press always does, and a run picked (Shift, a drag, Shift + arrows) does when it took
 * the bar in, so a drag sounds each bar it reaches and a run drawn back sounds nothing new.
 */
export function shouldPreviewPickedBar(
  before: Pick<ChartScoreBarRange, 'first' | 'last'> | undefined,
  bar: number,
  extend: boolean,
): boolean {
  if (!extend || before === undefined) return true;
  return bar < before.first || bar > before.last;
}

/**
 * The BPM the bars `range` start at, at the chart's own tempo: the last tempo change at or before the head of its first
 * bar, or the chart's initial BPM; the head of the first bar with no bars picked.
 */
export function practiceBaseBPM(
  layout: Pick<ChartScoreLayout, 'bars' | 'initialBPM'>,
  range: Pick<ChartScoreBarRange, 'first' | 'last'> | undefined,
): number {
  const first = range === undefined ? 0 : Math.min(range.first, range.last);
  let bpm = layout.initialBPM;
  for (const bar of layout.bars) {
    if (bar.index > first) break;
    for (const change of bar.tempos) if (bar.index < first || change.position <= 0) bpm = change.bpm;
  }
  return bpm;
}

/**
 * The tempo slider's percent that plays `baseBPM` closest to `targetBPM`, within the slider's range (whole percents);
 * `undefined` for a BPM that is not a positive finite number.
 */
export function tempoPercentForBPM(targetBPM: number, baseBPM: number): number | undefined {
  if (!(Number.isFinite(targetBPM) && targetBPM > 0 && Number.isFinite(baseBPM) && baseBPM > 0)) return undefined;
  return clampTempoPercent((targetBPM / baseBPM - 1) * 100);
}

/** A measure number as BMS writes it (`012`), as the score labels its bars. */
function formatMeasure(measure: number): string {
  return String(measure).padStart(3, '0');
}

/** The line under the score: the bars picked, by measure number, and the chart times they span. */
export function describePracticeBars(
  layout: Pick<ChartScoreLayout, 'bars'> | undefined,
  range: ChartScoreBarRange | undefined,
  copy: PlayerCopy['practice'],
): string {
  if (layout === undefined) return copy.unreadable;
  const times = range === undefined ? undefined : chartScoreRangeTimes(layout, range);
  if (range === undefined || times === undefined) return copy.wholeChart;
  return copy.bars(
    formatMeasure(layout.bars[range.first]!.measure),
    formatMeasure(layout.bars[range.last]!.measure),
    formatPracticeTime(times.startMs),
    formatPracticeTime(times.endMs),
  );
}

/** The bars picked for a chart, and the PRACTICE range they make. */
export interface PracticeBarsPick {
  readonly bars: ChartScoreBarRange;
  readonly range: PracticeRange;
  /** The share of the chart's judged notes the bars hold ({@link practiceNoteShare}). */
  readonly noteShare: number;
}

/**
 * The share of the chart's judged notes (taps and long-note heads) that start in `bars`: what a best score is cut down
 * to for a PRACTICE play of them, as a pacemaker reads the share of notes judged. 1 for a chart with no notes.
 */
export function practiceNoteShare(layout: Pick<ChartScoreLayout, 'bars'>, bars: ChartScoreBarRange): number {
  let total = 0;
  let picked = 0;
  const first = Math.min(bars.first, bars.last);
  const last = Math.max(bars.first, bars.last);
  for (const bar of layout.bars) {
    total += bar.noteCount;
    if (bar.index >= first && bar.index <= last) picked += bar.noteCount;
  }
  return total > 0 ? picked / total : 1;
}

/**
 * The best EX score a PRACTICE play paces against: the best record's cut down to the share of the notes the play
 * loops (all of them when the whole chart loops), rounded as an EX score is.
 */
export function practiceBestEXScore(bestEXScore: number, noteShare: number): number {
  const share = Number.isFinite(noteShare) ? Math.min(1, Math.max(0, noteShare)) : 1;
  return Math.round(Math.max(0, bestEXScore) * share);
}

/**
 * The bars each chart was last practised on, for the page's life: the picker opens on them again, and a play of the
 * chart (its retry included) loops them. A chart started with no bars picked loops whole, and one started without
 * practice plays as a regular play.
 */
export class PracticeBarsMemory {
  private readonly picks = new Map<string, PracticeBarsPick>();
  /** Charts last started with "Play without practice": they play as regular plays until started with practice again. */
  private readonly skipped = new Set<string>();

  /** Starts the chart without practice: its plays (a retry included) are regular plays, its pick kept for later. */
  public skipPractice(chartId: string): void {
    this.skipped.add(chartId);
  }

  /** Whether the chart was last started without practice. */
  public skipsPractice(chartId: string): boolean {
    return this.skipped.has(chartId);
  }

  /** Keeps `bars` of `layout` as the chart's pick, or forgets it with no bars. Returns what is kept. */
  public remember(
    chartId: string,
    layout: Pick<ChartScoreLayout, 'bars'> | undefined,
    bars: ChartScoreBarRange | undefined,
  ): PracticeBarsPick | undefined {
    this.skipped.delete(chartId);
    const range = layout !== undefined && bars !== undefined ? chartScoreRangeTimes(layout, bars) : undefined;
    if (bars === undefined || range === undefined) {
      this.picks.delete(chartId);
      return undefined;
    }
    const pick = { bars, range, noteShare: practiceNoteShare(layout!, bars) };
    this.picks.set(chartId, pick);
    return pick;
  }

  /** The chart's last pick, if any. */
  public pickFor(chartId: string): PracticeBarsPick | undefined {
    return this.picks.get(chartId);
  }

  /** The share of the chart's notes a PRACTICE play of it loops: its last pick's, or 1 for the whole chart. */
  public noteShareFor(chartId: string): number {
    return this.picks.get(chartId)?.noteShare ?? 1;
  }

  /** The PRACTICE range a play of the chart loops: its last pick, or `undefined` for the whole chart. */
  public rangeFor(chartId: string): PracticeRange | undefined {
    return this.picks.get(chartId)?.range;
  }
}
