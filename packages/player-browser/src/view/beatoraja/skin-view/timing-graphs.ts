import type {
  BeatorajaDestinationGroup,
  BeatorajaHitErrorVisualizerElement,
  BeatorajaTimingDistributionGraphElement,
  BeatorajaTimingVisualizerElement,
} from '@be-music/skin-beatoraja';
import { Container, Graphics } from 'pixi.js';
import type { BeatorajaSpriteProps } from '../../../skin/beatoraja/render.ts';
import { paintGraphRects, placeGraph } from './graph-canvas.ts';
import type { BeatorajaPlaySkinViewOptions } from './options.ts';
import {
  hitErrorSize,
  layoutHitError,
  layoutTimingBands,
  layoutTimingDistribution,
  layoutTimingLines,
  nextHitErrorAverage,
  timingDistributionSize,
  type TimingDistribution,
  type TimingWindows,
} from './timing-layout.ts';

/** What the graphs of this renderer are drawn from. */
export type BeatorajaTimingGraphSources = Pick<
  BeatorajaPlaySkinViewOptions,
  'resolveTimingSamples' | 'resolveTimingJudgeWindows' | 'resolveTimingDistribution'
>;

/** The latest judgments' offsets as the host gives them: the same array until another judgment. */
type TimingSamples = readonly { readonly deltaMs: number }[];

export interface TimingVisualizerEntry {
  kind: 'timingvisualizer';
  group: BeatorajaDestinationGroup;
  element: BeatorajaTimingVisualizerElement;
  root: Container;
  /** The judge windows' bands, a pixel per ms wide and one high. */
  bands: Graphics;
  bandsSignature: string | undefined;
  /** The judgments' lines in skin pixels. */
  lines: Graphics;
  painted: { samples: TimingSamples; width: number; height: number } | undefined;
}

export interface HitErrorVisualizerEntry {
  kind: 'hiterrorvisualizer';
  group: BeatorajaDestinationGroup;
  element: BeatorajaHitErrorVisualizerElement;
  graphics: Graphics;
  /** The judgments the meter shows, and their moving average in beatoraja's sign. */
  samples: TimingSamples | undefined;
  average: number;
  windowsSignature: string;
}

export interface TimingDistributionEntry {
  kind: 'timingdistribution';
  group: BeatorajaDestinationGroup;
  element: BeatorajaTimingDistributionGraphElement;
  graphics: Graphics;
  /** The play the graph was painted for. */
  painted: TimingDistribution | undefined;
}

/**
 * Builds and updates the `timingvisualizer[]`, `hiterrorvisualizer[]` and `timingdistributiongraph[]` entries of a
 * {@link BeatorajaPlaySkinView}. The first two hide on a screen without judgments (beatoraja draws them in a play only),
 * the last on one without a finished play.
 */
export class BeatorajaTimingGraphRenderer {
  private readonly container: Container;
  private readonly resolveTimingSamples: () => TimingSamples | undefined;
  private readonly resolveTimingDistribution: NonNullable<BeatorajaPlaySkinViewOptions['resolveTimingDistribution']>;
  private readonly resolveTimingJudgeWindows: () => TimingWindows | undefined;

  constructor(container: Container, options: BeatorajaTimingGraphSources) {
    this.container = container;
    this.resolveTimingSamples = options.resolveTimingSamples ?? (() => undefined);
    this.resolveTimingDistribution = options.resolveTimingDistribution ?? (() => undefined);
    this.resolveTimingJudgeWindows = options.resolveTimingJudgeWindows ?? (() => undefined);
  }

  buildTimingVisualizerEntry(
    group: BeatorajaDestinationGroup,
    element: BeatorajaTimingVisualizerElement,
  ): TimingVisualizerEntry {
    const root = this.container.addChild(new Container());
    root.alpha = 0;
    const bands = root.addChild(new Graphics());
    const lines = root.addChild(new Graphics());
    const painted = undefined;
    return { kind: 'timingvisualizer', group, element, root, bands, bandsSignature: undefined, lines, painted };
  }

  buildHitErrorVisualizerEntry(
    group: BeatorajaDestinationGroup,
    element: BeatorajaHitErrorVisualizerElement,
  ): HitErrorVisualizerEntry {
    const graphics = this.buildGraphics();
    const samples = undefined;
    return { kind: 'hiterrorvisualizer', group, element, graphics, samples, average: 0, windowsSignature: '' };
  }

  buildTimingDistributionEntry(
    group: BeatorajaDestinationGroup,
    element: BeatorajaTimingDistributionGraphElement,
  ): TimingDistributionEntry {
    return { kind: 'timingdistribution', group, element, graphics: this.buildGraphics(), painted: undefined };
  }

  private buildGraphics(): Graphics {
    const graphics = this.container.addChild(new Graphics());
    graphics.alpha = 0;
    return graphics;
  }

  updateTimingVisualizerEntry(entry: TimingVisualizerEntry, props: BeatorajaSpriteProps): void {
    const { root, element, painted } = entry;
    const samples = props.visible ? this.resolveTimingSamples() : undefined;
    const { width, height } = props;
    root.visible = samples !== undefined && width > 0 && height > 0;
    if (samples === undefined || !root.visible) return;
    const windows = this.resolveTimingJudgeWindows();
    const bandsSignature = timingWindowsSignature(windows);
    const reach = element.judgeWidthMillis;
    if (entry.bandsSignature !== bandsSignature) {
      paintGraphRects(entry.bands, layoutTimingBands(windows, element.judgeColors, element.centerColor, reach, 1, 1));
      entry.bandsSignature = bandsSignature;
    }
    entry.bands.scale.set(width / (reach * 2 + 1), height);
    if (painted?.samples !== samples || painted.width !== width || painted.height !== height) {
      paintGraphRects(entry.lines, layoutTimingLines(samples.map(deltaOf), element, width, height));
      entry.painted = { samples, width, height };
    }
    placeGraph(root, { width, height }, entry.group.center, props);
  }

  updateHitErrorVisualizerEntry(entry: HitErrorVisualizerEntry, props: BeatorajaSpriteProps): void {
    const { graphics, element } = entry;
    const samples = props.visible ? this.resolveTimingSamples() : undefined;
    graphics.visible = samples !== undefined;
    if (samples === undefined) return;
    const windows = this.resolveTimingJudgeWindows();
    const windowsSignature = timingWindowsSignature(windows);
    if (entry.samples !== samples || entry.windowsSignature !== windowsSignature) {
      // Another chart or judge starts the average over; a judgment moves it.
      if (entry.windowsSignature !== windowsSignature || samples.length === 0) entry.average = 0;
      const latest = samples.at(-1);
      if (latest !== undefined) {
        entry.average = nextHitErrorAverage(entry.average, latest.deltaMs, element.alpha, windows);
      }
      const { rects, triangle } = layoutHitError(samples.map(deltaOf), entry.average, windows, element);
      paintGraphRects(graphics, rects);
      if (triangle !== undefined) graphics.poly([...triangle]).fill(element.emaColor);
      entry.samples = samples;
      entry.windowsSignature = windowsSignature;
    }
    placeGraph(graphics, hitErrorSize(element), entry.group.center, props);
  }

  updateTimingDistributionEntry(entry: TimingDistributionEntry, props: BeatorajaSpriteProps): void {
    const { graphics, element } = entry;
    const play = props.visible ? this.resolveTimingDistribution() : undefined;
    graphics.visible = play !== undefined;
    if (play === undefined) return;
    const { distribution, windows } = play;
    if (entry.painted !== distribution) {
      paintGraphRects(graphics, layoutTimingDistribution(distribution, windows, element));
      entry.painted = distribution;
    }
    placeGraph(graphics, timingDistributionSize(distribution, element), entry.group.center, props);
  }
}

function deltaOf({ deltaMs }: { readonly deltaMs: number }): number {
  return deltaMs;
}

function timingWindowsSignature(windows: TimingWindows | undefined): string {
  if (windows === undefined) return '-';
  const { perfect, great, good, bad, emptyPoor } = windows;
  return [perfect, great, good, bad, emptyPoor].map((window) => `${window?.earlyMs}/${window?.lateMs}`).join(',');
}
