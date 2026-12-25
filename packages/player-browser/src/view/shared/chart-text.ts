import { CanvasTextMetrics, Container, Graphics, Text, TextStyle } from 'pixi.js';
import { DEFAULT_TEXT_FONT } from '@be-music/player-skin-sdk';
import {
  CHART_TEXT_PADDING_Y,
  layoutChartText,
  resolveChartTextArea,
  type ChartTextArea,
  type ChartTextLane,
  type ChartTextLayout,
  type ChartTextRect,
  type MeasureChartText,
} from './chart-text-layout.ts';
import { measureLayer } from './display-area-info.ts';
import { setHidden, setStyle } from './dom-style.ts';

const BAND_ALPHA = 0.72;
/** The most canvas pixels one design pixel of text rasterizes at. */
const MAX_RASTER_DENSITY = 4;

/** What the caption is drawn from each frame. The functions run only while the chart shows a text. */
export interface ChartTextFrame {
  readonly text: string;
  readonly stage: { readonly width: number; readonly height: number };
  readonly screen: { readonly width: number; readonly height: number };
  readonly opacity: number;
  /** The renderer's resolution (canvas pixels per screen pixel), for a Canvas skin's text to rasterize sharp. */
  readonly resolution: number;
  readonly lanes: readonly ChartTextLane[];
  /** The rects the skin shows the BGA in this frame. */
  readonly frames: () => readonly ChartTextRect[];
  /** What the skin draws over its BGA. Read once per text, so a moving readout does not move the caption. */
  readonly obstacles?: () => readonly ChartTextRect[];
}

let measureStyle: TextStyle | undefined;

/** Both paths wrap with Pixi's measurements, so a line breaks at the same letter on canvas and DOM skins. */
const measureChartText: MeasureChartText = (text, size, maxWidth) => {
  measureStyle ??= new TextStyle({ fontFamily: DEFAULT_TEXT_FONT, wordWrap: true, breakWords: true });
  measureStyle.fontSize = size;
  measureStyle.wordWrapWidth = maxWidth;
  const { lines, maxLineWidth } = CanvasTextMetrics.measureText(text, measureStyle);
  return { lines, width: maxLineWidth };
};

function sameArea(a: ChartTextArea, b: ChartTextArea): boolean {
  return (
    a.left === b.left &&
    a.right === b.right &&
    a.top === b.top &&
    a.bottom === b.bottom &&
    a.size === b.size &&
    a.comfortableHeight === b.comfortableHeight
  );
}

/**
 * The chart's `#TEXT` as a caption in the skin's BGA frame ({@link resolveChartTextArea}), shared by all play families.
 * Plain text: no HTML interpretation or pointer handling.
 */
export class ChartTextOverlay {
  private root: HTMLElement | undefined;
  private canvas: Container | undefined;
  private band: Graphics | undefined;
  private label: Text | undefined;
  private shown: { text: string; area: ChartTextArea; layout: ChartTextLayout } | undefined;
  private obstacles: { text: string; rects: readonly ChartTextRect[] } | undefined;
  /** The layout the canvas or the DOM holds now. */
  private drawn: ChartTextLayout | undefined;

  attach(parent: HTMLElement): void {
    this.canvas?.removeFromParent();
    this.root ??= parent.ownerDocument.createElement('div');
    this.root.dataset.chartText = '';
    Object.assign(this.root.style, {
      position: 'absolute',
      pointerEvents: 'none',
      whiteSpace: 'pre',
      textAlign: 'center',
      color: 'white',
      background: `rgb(0 0 0 / ${BAND_ALPHA})`,
      boxSizing: 'border-box',
      fontFamily: DEFAULT_TEXT_FONT,
      overflow: 'hidden',
    });
    this.drawn = undefined;
    parent.append(this.root);
  }

  attachCanvas(parent: Container): void {
    this.root?.remove();
    if (this.canvas?.destroyed) {
      this.canvas = undefined;
      this.band = undefined;
      this.label = undefined;
    }
    if (!this.canvas) {
      this.canvas = new Container({ label: 'chart-text', eventMode: 'none', visible: false });
      this.band = new Graphics({ label: 'chart-text/band' });
      this.label = new Text({
        text: '',
        anchor: { x: 0.5, y: 0 },
        style: { fontFamily: DEFAULT_TEXT_FONT, fill: 'white', align: 'center' },
      });
      this.canvas.addChild(this.band, this.label);
      this.drawn = undefined;
    }
    if (this.canvas.parent !== parent) parent.addChild(this.canvas);
  }

  show(frame: ChartTextFrame): void {
    const empty = frame.text.length === 0;
    if (empty) {
      this.shown = undefined;
      this.obstacles = undefined;
    }
    if (this.canvas?.parent) {
      this.canvas.visible = !empty;
      if (!empty) this.drawCanvas(frame, this.resolveLayout(frame));
      return;
    }
    const root = this.root;
    if (!root) return;
    setHidden(root, empty);
    // Nothing to show: skip the measure, which would force a layout every frame.
    if (!empty) this.drawDOM(root, frame, this.resolveLayout(frame));
  }

  private resolveLayout(frame: ChartTextFrame): ChartTextLayout {
    const { text, stage, lanes } = frame;
    if (this.obstacles?.text !== text) this.obstacles = { text, rects: frame.obstacles?.() ?? [] };
    const area = resolveChartTextArea({ stage, lanes, frames: frame.frames(), obstacles: this.obstacles.rects });
    if (this.shown?.text !== text || !sameArea(this.shown.area, area)) {
      this.shown = { text, area, layout: layoutChartText(text, area, measureChartText) };
    }
    return this.shown.layout;
  }

  private drawCanvas(frame: ChartTextFrame, layout: ChartTextLayout): void {
    const label = this.label!;
    const density = Math.min(frame.screen.width / frame.stage.width, frame.screen.height / frame.stage.height);
    // In half steps, so a resize does not rasterize the text again at every width.
    const resolution = Math.min(MAX_RASTER_DENSITY, Math.max(1, Math.ceil(density * frame.resolution * 2) / 2));
    if (Number.isFinite(resolution) && label.resolution !== resolution) label.resolution = resolution;
    if (this.drawn === layout) return;
    this.drawn = layout;
    this.band!.clear()
      .rect(layout.left, layout.top, layout.width, layout.height)
      .fill({ color: 0x000000, alpha: BAND_ALPHA });
    label.style.fontSize = layout.size;
    label.style.lineHeight = layout.lineHeight;
    label.text = layout.lines.join('\n');
    label.position.set(layout.left + layout.width / 2, layout.top + CHART_TEXT_PADDING_Y * layout.size);
  }

  private drawDOM(root: HTMLElement, frame: ChartTextFrame, layout: ChartTextLayout): void {
    if (this.drawn !== layout) {
      this.drawn = layout;
      root.replaceChildren(
        ...layout.lines.map((line) => {
          const row = root.ownerDocument.createElement('div');
          row.textContent = line;
          return row;
        }),
      );
    }
    const { stage } = frame;
    const { width, height } = measureLayer(root.parentElement ?? root, frame.screen);
    const scale = Math.min(width / stage.width, height / stage.height);
    setStyle(root, 'left', `${(width - stage.width * scale) / 2 + layout.left * scale}px`);
    setStyle(root, 'top', `${(height - stage.height * scale) / 2 + layout.top * scale}px`);
    setStyle(root, 'width', `${layout.width * scale}px`);
    setStyle(root, 'height', `${layout.height * scale}px`);
    setStyle(root, 'paddingTop', `${CHART_TEXT_PADDING_Y * layout.size * scale}px`);
    setStyle(root, 'fontSize', `${layout.size * scale}px`);
    setStyle(root, 'lineHeight', `${layout.lineHeight * scale}px`);
    setStyle(root, 'opacity', String(frame.opacity));
  }

  hide(): void {
    if (this.root) this.root.hidden = true;
    if (this.canvas) this.canvas.visible = false;
  }
  detach(): void {
    this.root?.remove();
    this.canvas?.removeFromParent();
  }
  dispose(): void {
    this.detach();
    if (this.canvas && !this.canvas.destroyed) this.canvas.destroy({ children: true });
    this.root = undefined;
    this.canvas = undefined;
    this.band = undefined;
    this.label = undefined;
    this.shown = undefined;
    this.obstacles = undefined;
    this.drawn = undefined;
  }
}
