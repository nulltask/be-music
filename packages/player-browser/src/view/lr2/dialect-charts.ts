/**
 * The graphs of a skin of beatoraja's LR2 dialect (`LR2Skin.beatorajaCharts`): the notes and the tempo over the chart's
 * time, the timing of the judgments, and a result's gauge. The renderers of the beatoraja screens draw them, from the same data, where
 * the skin's `#DST_*` rows place them.
 *
 * A graph is kept from one frame to the next and painted again only when what it shows changes, while the scene views
 * build their other sprites anew every frame: {@link LR2DialectCharts.release} takes the graphs out before those go.
 */

import {
  normalizeBeatorajaBPMGraphs,
  normalizeBeatorajaDestinations,
  normalizeBeatorajaGaugeGraphs,
  normalizeBeatorajaJudgeGraphs,
  normalizeBeatorajaTimingDistributionGraphs,
  normalizeBeatorajaTimingVisualizers,
  TIMER_PLAY,
  type BeatorajaDestinationGroup,
} from '@be-music/skin-beatoraja';
import type { BeatorajaGaugeGraph } from '@be-music/skin-beatoraja/scene';
import type { LR2BeatorajaChartElement, LR2DestinationRect, LR2Skin } from '@be-music/skin-lr2';
import { Container } from 'pixi.js';
import type { BeatorajaRenderContext, BeatorajaSpriteProps } from '../../skin/beatoraja/render.ts';
import { mapLR2BlendMode, resolveLR2DrawAlpha } from '../../skin/lr2/blend.ts';
import { toLR2SceneElements, type LR2SceneContext, type LR2SceneElement } from '../../skin/lr2/scene-elements.ts';
import { BeatorajaChartGraphRenderer, type BeatorajaChartGraphSources } from '../beatoraja/skin-view/chart-graphs.ts';
import { BeatorajaGraphRenderer } from '../beatoraja/skin-view/graphs.ts';
import {
  BeatorajaTimingGraphRenderer,
  type BeatorajaTimingGraphSources,
} from '../beatoraja/skin-view/timing-graphs.ts';

/** What a screen has to show in the graphs; one without data stays hidden. */
export type LR2DialectChartSources = BeatorajaChartGraphSources &
  BeatorajaTimingGraphSources & {
    /** A player's gauge over the play; the 2P player has one in a two-player play alone. */
    readonly resolveGaugeGraph?: (side: '1P' | '2P') => BeatorajaGaugeGraph | undefined;
  };

/** When a frame is drawn: the time since the scene opened, over which a graph opens, and whether a play runs. */
export interface LR2DialectChartClock {
  readonly nowMs: number;
  readonly playing: boolean;
}

/** One graph on the screen. */
interface DrawnChart {
  readonly node: Container;
  readonly update: (props: BeatorajaSpriteProps, context: BeatorajaRenderContext) => void;
}

/** See the module comment. */
export class LR2DialectCharts {
  /** Holds the graphs no layer shows. */
  private readonly holder = new Container();
  private readonly charts = new Map<LR2BeatorajaChartElement, DrawnChart | undefined>();
  private readonly chartGraphs: BeatorajaChartGraphRenderer;
  private readonly timingGraphs: BeatorajaTimingGraphRenderer;
  private readonly sources: LR2DialectChartSources;

  public constructor(sources: LR2DialectChartSources) {
    this.sources = sources;
    this.chartGraphs = new BeatorajaChartGraphRenderer(this.holder, sources);
    this.timingGraphs = new BeatorajaTimingGraphRenderer(this.holder, sources);
  }

  /** `chart` as it stands at `dst` this frame, for the caller to put on a layer; `undefined` with nothing to show. */
  public draw(
    chart: LR2BeatorajaChartElement,
    dst: LR2DestinationRect,
    { nowMs, playing }: LR2DialectChartClock,
  ): Container | undefined {
    if (!this.charts.has(chart)) this.charts.set(chart, this.build(chart));
    const drawn = this.charts.get(chart);
    if (drawn === undefined) return undefined;
    drawn.update(resolveLR2ChartProps(dst), {
      activeOps: NO_OPS,
      getTimerStart: (timer) => (timer === TIMER_PLAY && playing ? 0 : undefined),
      nowMs,
    });
    return drawn.node.visible ? drawn.node : undefined;
  }

  /** Takes the graphs off the layers they were put on. */
  public release(): void {
    for (const drawn of this.charts.values()) if (drawn !== undefined) this.holder.addChild(drawn.node);
  }

  public destroy(): void {
    this.release();
    this.charts.clear();
    this.holder.destroy({ children: true, context: true });
  }

  private build({ kind, style, destination }: LR2BeatorajaChartElement): DrawnChart | undefined {
    const declared = { ...style, id: kind };
    const group = destinationGroup(destination.center);
    if (group === undefined) return undefined;
    if (kind === 'note') {
      const entry = this.chartGraphs.buildJudgeGraphEntry(group, normalizeBeatorajaJudgeGraphs([declared])[0]!);
      return {
        node: entry.root,
        update: (props, context) => this.chartGraphs.updateJudgeGraphEntry(entry, props, context),
      };
    }
    if (kind === 'bpm') {
      const entry = this.chartGraphs.buildBPMGraphEntry(group, normalizeBeatorajaBPMGraphs([declared])[0]!);
      return {
        node: entry.graphics,
        update: (props, context) => this.chartGraphs.updateBPMGraphEntry(entry, props, context),
      };
    }
    if (kind === 'gauge') {
      const { lineWidth = 0, delay = 0, player } = style;
      const side = player === 1 ? '2P' : '1P';
      const graphs = new BeatorajaGraphRenderer(
        this.holder,
        { resolveGaugeGraph: () => this.sources.resolveGaugeGraph?.(side) },
        () => undefined,
      );
      const entry = graphs.buildGaugeGraphEntry(group, normalizeBeatorajaGaugeGraphs([declared])[0]!, {
        lineWidth: Math.max(0, Number(lineWidth)),
        delayMs: Number(delay),
      });
      return { node: entry.root, update: (props, context) => graphs.updateGaugeGraphEntry(entry, props, context) };
    }
    if (kind === 'timing') {
      const element = normalizeBeatorajaTimingVisualizers([declared])[0]!;
      const entry = this.timingGraphs.buildTimingVisualizerEntry(group, element);
      return { node: entry.root, update: (props) => this.timingGraphs.updateTimingVisualizerEntry(entry, props) };
    }
    const element = normalizeBeatorajaTimingDistributionGraphs([declared])[0]!;
    const entry = this.timingGraphs.buildTimingDistributionEntry(group, element);
    return { node: entry.graphics, update: (props) => this.timingGraphs.updateTimingDistributionEntry(entry, props) };
  }
}

const NO_OPS: ReadonlySet<number> = new Set();

/** The graphs as elements of a scene view, which `charts` draws on its frames. */
export function listLR2DialectCharts<Context extends LR2SceneContext>(
  skin: Pick<LR2Skin, 'beatorajaCharts'>,
  charts: () => LR2DialectCharts | undefined,
): LR2SceneElement<Context>[] {
  return toLR2SceneElements<Context, LR2BeatorajaChartElement>(
    skin.beatorajaCharts ?? [],
    (ctx, layer, element, dst) => {
      const node = charts()?.draw(element, dst, { nowMs: ctx.elapsedSinceTimer(0), playing: false });
      if (node !== undefined) layer.addChild(node);
    },
  );
}

/** A destination of an LR2 skin as the beatoraja renderers take it. A negative size mirrors the graph. */
export function resolveLR2ChartProps(dst: LR2DestinationRect): BeatorajaSpriteProps {
  const width = Math.abs(dst.w);
  const height = Math.abs(dst.h);
  return {
    visible: width > 0 && height > 0,
    x: dst.w < 0 ? dst.x - width : dst.x,
    y: dst.h < 0 ? dst.y - height : dst.y,
    width,
    height,
    mirrorX: dst.w < 0,
    mirrorY: dst.h < 0,
    alpha: resolveLR2DrawAlpha(dst),
    tint: (dst.r << 16) | (dst.g << 8) | dst.b,
    angle: dst.angle,
    blendMode: mapLR2BlendMode(dst.blend),
  };
}

/** The renderers read a graph's rotation centre from its destination, and its rect from {@link resolveLR2ChartProps}. */
function destinationGroup(center: number): BeatorajaDestinationGroup | undefined {
  return normalizeBeatorajaDestinations([{ id: 'chart', center, dst: [{ x: 0, y: 0, w: 1, h: 1 }] }])[0];
}
