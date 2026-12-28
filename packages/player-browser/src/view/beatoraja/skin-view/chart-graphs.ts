import {
  TIMER_PLAY,
  type BeatorajaBPMGraphElement,
  type BeatorajaDestinationGroup,
  type BeatorajaJudgeGraphElement,
} from '@be-music/skin-beatoraja';
import type { BeatorajaNoteGraph } from '@be-music/skin-beatoraja/scene';
import { Container, Graphics } from 'pixi.js';
import type { BeatorajaBPMGraph } from '../../../chart/beatoraja/bpm-graph.ts';
import type { BeatorajaRenderContext, BeatorajaSpriteProps } from '../../../skin/beatoraja/render.ts';
import { paintGraphRects, placeGraph } from './graph-canvas.ts';
import {
  clipGraphRects,
  graphOpening,
  layoutBPMGraph,
  layoutNoteGraphBackdrop,
  layoutNoteGraphStacks,
  NOTE_GRAPH_CELL,
  noteGraphColors,
  recordNoteGraphCounts,
} from './graph-layout.ts';
import type { BeatorajaPlaySkinViewOptions } from './options.ts';

/** What the graphs of this renderer are drawn from. */
export type BeatorajaChartGraphSources = Pick<
  BeatorajaPlaySkinViewOptions,
  'resolveNoteDistribution' | 'resolveBPMGraphData' | 'resolveJudgeStateBuckets' | 'resolveCurrentTimeMs'
>;

/** How many seconds of a note graph share a `Graphics`, so a judgment repaints only those around it. */
const SECONDS_PER_CHUNK = 10;

export interface BPMGraphEntry {
  kind: 'bpmgraph';
  group: BeatorajaDestinationGroup;
  element: BeatorajaBPMGraphElement;
  /** The lines, painted again for another chart, another size or while the graph opens. */
  graphics: Graphics;
  painted: { graph: BeatorajaBPMGraph; width: number; height: number; limit: number } | undefined;
}

/** The part of a note graph that holds {@link SECONDS_PER_CHUNK} seconds. */
interface NoteGraphChunk {
  readonly graphics: Graphics;
  /** The counts painted last (`recordNoteGraphCounts`). */
  readonly counts: number[];
  /** The rest of what was painted last: the height in notes, how far the graph had opened and the colours. */
  max: number;
  opened: number;
  colors: readonly number[] | undefined;
}

export interface JudgeGraphEntry {
  kind: 'judgegraph';
  group: BeatorajaDestinationGroup;
  element: BeatorajaJudgeGraphElement;
  /** Holds the backdrop, the chunks and the playhead in the graph's own pixels, stretched over the destination. */
  root: Container;
  backdrop: Graphics;
  /** The seconds and notes the backdrop was painted for. */
  backdropSize: string;
  stacks: Container;
  chunks: NoteGraphChunk[];
  cursor: Graphics;
}

/**
 * Builds and updates the `bpmgraph[]` and `judgegraph[]` entries of a {@link BeatorajaPlaySkinView}: the graphs over a
 * chart's time (`SkinBPMGraph`, `SkinNoteDistributionGraph`). Each opens from the left over its `delay`, and hides
 * while the screen has nothing to show in it.
 */
export class BeatorajaChartGraphRenderer {
  private readonly container: Container;
  private readonly resolveNoteDistribution: () => BeatorajaNoteGraph | undefined;
  private readonly resolveBPMGraphData: () => BeatorajaBPMGraph | undefined;
  private readonly resolveJudgeStateBuckets: (type: number) => BeatorajaNoteGraph | undefined;
  private readonly resolveCurrentTimeMs: () => number | undefined;

  constructor(container: Container, options: BeatorajaChartGraphSources) {
    this.container = container;
    this.resolveBPMGraphData = options.resolveBPMGraphData ?? (() => undefined);
    this.resolveNoteDistribution = options.resolveNoteDistribution ?? (() => undefined);
    this.resolveJudgeStateBuckets = options.resolveJudgeStateBuckets ?? (() => undefined);
    this.resolveCurrentTimeMs = options.resolveCurrentTimeMs ?? (() => undefined);
  }

  buildBPMGraphEntry(group: BeatorajaDestinationGroup, element: BeatorajaBPMGraphElement): BPMGraphEntry {
    const graphics = this.container.addChild(new Graphics());
    graphics.alpha = 0;
    return { kind: 'bpmgraph', group, element, graphics, painted: undefined };
  }

  buildJudgeGraphEntry(group: BeatorajaDestinationGroup, element: BeatorajaJudgeGraphElement): JudgeGraphEntry {
    const root = this.container.addChild(new Container());
    root.alpha = 0;
    const backdrop = root.addChild(new Graphics());
    const stacks = root.addChild(new Container());
    const cursor = root.addChild(new Graphics());
    // The playhead is one pixel high here and stretched to the graph's height.
    cursor.rect(0, 0, 3, 1).fill({ color: 0xffffff });
    cursor.visible = false;
    return { kind: 'judgegraph', group, element, root, backdrop, backdropSize: '', stacks, chunks: [], cursor };
  }

  updateBPMGraphEntry(entry: BPMGraphEntry, props: BeatorajaSpriteProps, context: BeatorajaRenderContext): void {
    const { graphics, element, painted } = entry;
    const graph = props.visible ? this.resolveBPMGraphData() : undefined;
    const width = Math.trunc(props.width);
    const height = Math.trunc(props.height);
    graphics.visible = graph !== undefined && width > 0 && height > 0;
    if (graph === undefined || !graphics.visible) return;
    const limit = Math.trunc(width * graphOpening(context.nowMs, element.delay));
    const isPainted = painted?.graph === graph && painted.width === width && painted.height === height;
    if (!isPainted || painted.limit !== limit) {
      paintGraphRects(graphics, clipGraphRects(layoutBPMGraph(graph, element, width, height), limit));
      entry.painted = { graph, width, height, limit };
    }
    placeGraph(graphics, { width, height }, entry.group.center, props);
  }

  updateJudgeGraphEntry(entry: JudgeGraphEntry, props: BeatorajaSpriteProps, context: BeatorajaRenderContext): void {
    const { root, element } = entry;
    const { type } = element;
    const graph = props.visible
      ? type === 0
        ? this.resolveNoteDistribution()
        : this.resolveJudgeStateBuckets(type)
      : undefined;
    root.visible = graph !== undefined && graph.buckets.length > 0;
    if (graph === undefined || !root.visible) return;
    const { buckets, maxCount: max } = graph;
    const width = buckets.length * NOTE_GRAPH_CELL;
    const height = max * NOTE_GRAPH_CELL;
    const backdropSize = `${buckets.length}x${max}`;
    if (entry.backdropSize !== backdropSize) {
      paintGraphRects(entry.backdrop, element.backTexOff === 1 ? [] : layoutNoteGraphBackdrop(buckets.length, max));
      entry.backdropSize = backdropSize;
    }
    this.paintStacks(entry, graph, Math.trunc(width * graphOpening(context.nowMs, element.delay)));
    const timeMs = context.getTimerStart(TIMER_PLAY) === undefined ? undefined : this.resolveCurrentTimeMs();
    entry.cursor.visible = timeMs !== undefined;
    if (timeMs !== undefined) {
      entry.cursor.x = Math.trunc((timeMs * NOTE_GRAPH_CELL) / 1000);
      // Past the graph's end beatoraja's playhead leaves its texture.
      if (entry.cursor.x >= width) entry.cursor.visible = false;
      entry.cursor.scale.y = height;
    }
    placeGraph(root, { width, height }, entry.group.center, props);
  }

  private paintStacks(entry: JudgeGraphEntry, graph: BeatorajaNoteGraph, limit: number): void {
    const { element, chunks, stacks } = entry;
    const { buckets, maxCount: max } = graph;
    const colors = noteGraphColors(element.type, graph.popn === true);
    const count = Math.ceil(buckets.length / SECONDS_PER_CHUNK);
    while (chunks.length < count) {
      const graphics = stacks.addChild(new Graphics());
      chunks.push({ graphics, counts: [], max: -1, opened: -1, colors: undefined });
    }
    for (const [index, chunk] of chunks.entries()) {
      const from = index * SECONDS_PER_CHUNK;
      chunk.graphics.visible = index < count && from * NOTE_GRAPH_CELL < limit;
      if (!chunk.graphics.visible) continue;
      const to = Math.min(from + SECONDS_PER_CHUNK, buckets.length);
      const opened = Math.min(limit, to * NOTE_GRAPH_CELL);
      const counted = recordNoteGraphCounts(chunk.counts, buckets, { from, to });
      if (!counted && chunk.max === max && chunk.opened === opened && chunk.colors === colors) continue;
      const rects = layoutNoteGraphStacks(buckets, { from, to }, max, colors, element);
      paintGraphRects(chunk.graphics, clipGraphRects(rects, opened));
      chunk.max = max;
      chunk.opened = opened;
      chunk.colors = colors;
    }
  }
}
