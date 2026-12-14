import { setHidden, setStyle } from './dom-style.ts';
import { Container } from 'pixi.js';
import { resolveACCoverLength, resolveACGreenNumber, type PlaySide } from '@be-music/player-scene-model';
import { DEFAULT_TEXT_FONT, type BeMusicLaneCover } from '@be-music/player-skin-sdk';
import { addHUDNumber, measureHUDNumber, type HUDTextOptions } from '../../skins/pixi-kit/hud-text.ts';
import { ChildPool } from '../../skins/pixi-kit/pools.ts';
import { textResolution } from '../../skins/pixi-kit/resolution.ts';

export interface DisplayAreaLane {
  readonly side: PlaySide;
  readonly x: number;
  readonly w: number;
  readonly top: number;
  readonly bottom: number;
  readonly baseBottom?: number;
}
export interface DisplayAreaLabel {
  readonly side: PlaySide;
  readonly edge: 'sudden' | 'hidden' | 'lift';
  /** The centre of the side's lanes. */
  readonly x: number;
  /** The cover's edge: the box hangs above it for SUDDEN+ and below it for HIDDEN+ and LIFT, on the cover. */
  readonly y: number;
  /** The width of the side's lanes, which the box fits in. */
  readonly width: number;
  /** The white number, on AC's 0–999 scale ({@link resolveACCoverLength}). */
  readonly length: number;
  /** The green number ({@link resolveACGreenNumber}), or none while the visible time is unknown. */
  readonly green: number | undefined;
}

/**
 * AC 34's always-visible readouts: on each selected cover, its white number (0–999) and the green number, as AC 32
 * measures them (masaoblue, 2025-08-21). HIDDEN+ and LIFT each get their own box when both are on; AC 34's sources do
 * not show that case, so this is Be-Music's choice. A box sits on the cover as drawn (`covers`, sliding to a new
 * height) and shows the numbers of the setting (`settled`, where the slide ends), so they do not count through the
 * heights it passes; without `settled` both come from `covers`.
 */
export function resolveDisplayAreaLabels(input: {
  mode: 'OFF' | 'ON' | 'SUDDEN_ONLY' | 'HIDDEN_LIFT_ONLY';
  lanes: readonly DisplayAreaLane[];
  covers: readonly BeMusicLaneCover[];
  settled?: readonly BeMusicLaneCover[];
  visibleMs: (cover: BeMusicLaneCover) => number | undefined;
}): DisplayAreaLabel[] {
  if (input.mode === 'OFF') return [];
  const result: DisplayAreaLabel[] = [];
  for (const cover of input.covers) {
    const lanes = input.lanes.filter((lane) => lane.side === cover.side && lane.w > 0 && lane.bottom > lane.top);
    if (lanes.length === 0) continue;
    const left = Math.min(...lanes.map((lane) => lane.x));
    const right = Math.max(...lanes.map((lane) => lane.x + lane.w));
    const top = Math.min(...lanes.map((lane) => lane.top));
    const bottom = Math.max(...lanes.map((lane) => lane.baseBottom ?? lane.bottom));
    const settled = input.settled?.find((entry) => entry.side === cover.side) ?? cover;
    const visible = input.visibleMs(settled);
    const green = visible === undefined ? undefined : resolveACGreenNumber(visible);
    const add = (edge: DisplayAreaLabel['edge'], y: number) => {
      const fraction = settled[edge];
      if (!(fraction > 0)) return;
      result.push({
        side: cover.side,
        edge,
        x: (left + right) / 2,
        y,
        width: right - left,
        length: resolveACCoverLength(fraction),
        green,
      });
    };
    if (input.mode !== 'HIDDEN_LIFT_ONLY') add('sudden', top + (bottom - top) * cover.sudden);
    if (input.mode !== 'SUDDEN_ONLY') {
      add('hidden', bottom - (bottom - top) * (cover.lift + cover.hidden));
      add('lift', Math.max(...lanes.map((lane) => lane.bottom)));
    }
  }
  return result;
}

/**
 * The readouts' look: the skin's type and a frame like its panels' (a built-in skin's BPM-change warning style fits).
 * Lengths are in units of the figures' size.
 */
export interface DisplayAreaInfoStyle {
  /** A CSS font family list, used by Canvas and DOM skins alike. */
  readonly fontFamily: string;
  readonly fontWeight: '500' | '600' | '700' | '800' | '900';
  readonly letterSpacing: number;
  readonly background: number;
  readonly backgroundAlpha: number;
  readonly borderWidth: number;
  readonly radius: number;
}

/** The look on a skin that names none (LR2 and beatoraja skins): the player's sans-serif; the figures keep tabular cells. */
export const DEFAULT_DISPLAY_AREA_INFO_STYLE: DisplayAreaInfoStyle = {
  fontFamily: DEFAULT_TEXT_FONT,
  fontWeight: '700',
  letterSpacing: 0,
  background: 0x000000,
  backgroundAlpha: 0.7,
  borderWidth: 0.08,
  radius: 0.15,
};

const WHITE = 0xeeeeee;
const CAPTION = 0xb4b4b4;
const GREEN = 0x80ff55;
const FRAME = 0x9a9a9a;
/** The captions' size, the padding and the gaps, in units of the figures' size. */
const CAPTION_SIZE = 0.5;
const PADDING_X = 0.45;
const PADDING_Y = 0.2;
const CAPTION_GAP = 0.1;
const COLUMN_GAP = 0.9;
/** The figures' size: a fortieth of the stage height, as the readouts had, within this range of design pixels. */
const SIZE_MIN = 9;
const SIZE_MAX = 28;
/** The columns keep the width of the widest figures each shows (AC's 999 and 9999). */
const LENGTH_TEMPLATE = '000';
const GREEN_TEMPLATE = '0000';

/** A label's caption over its white number. */
export function displayAreaCaption(edge: DisplayAreaLabel['edge']): string {
  return edge === 'sudden' ? 'SUD-LENGTH' : edge === 'hidden' ? 'HID-LENGTH' : 'LIFT-LENGTH';
}
const GREEN_CAPTION = 'NOTES-TIME';

/** The box of one label, in design pixels: its size, the two columns' centres and the rows' middles. */
export interface DisplayAreaBox {
  readonly size: number;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly lengthX: number;
  readonly greenX: number;
  readonly captionY: number;
  readonly figureY: number;
}

/**
 * Where a label's box goes: `measure(text, size)` is the width of `text` at `size` (figures in tabular cells). The
 * figures are a fortieth of the stage height, made smaller until the box fits the lanes' width; the box hangs above a
 * SUDDEN+ edge and below a HIDDEN+ or LIFT edge, on the cover, as AC draws it.
 */
export function resolveDisplayAreaBox(
  label: Pick<DisplayAreaLabel, 'edge' | 'x' | 'y' | 'width'>,
  stageHeight: number,
  measure: (text: string, size: number) => number,
): DisplayAreaBox {
  const unit = (caption: string, template: string) =>
    Math.max(measure(caption, 100 * CAPTION_SIZE), measure(template, 100)) / 100;
  const lengthUnit = unit(displayAreaCaption(label.edge), LENGTH_TEMPLATE);
  const greenUnit = unit(GREEN_CAPTION, GREEN_TEMPLATE);
  const widthUnit = lengthUnit + greenUnit + COLUMN_GAP + PADDING_X * 2;
  const preferred = Math.max(SIZE_MIN, Math.min(SIZE_MAX, stageHeight / 40));
  const size = label.width > 0 ? Math.min(preferred, label.width / widthUnit) : preferred;
  const width = widthUnit * size;
  const height = (PADDING_Y * 2 + CAPTION_SIZE + CAPTION_GAP + 1) * size;
  const left = label.x - width / 2;
  const top = label.edge === 'sudden' ? label.y - height : label.y;
  const lengthX = left + (PADDING_X + lengthUnit / 2) * size;
  return {
    size,
    left,
    top,
    width,
    height,
    lengthX,
    greenX: lengthX + ((lengthUnit + greenUnit) / 2 + COLUMN_GAP) * size,
    captionY: top + (PADDING_Y + CAPTION_SIZE / 2) * size,
    figureY: top + (PADDING_Y + CAPTION_SIZE + CAPTION_GAP + 0.5) * size,
  };
}

function textOptions(style: DisplayAreaInfoStyle, size: number, fill: number): HUDTextOptions {
  return {
    size,
    weight: style.fontWeight,
    fontFamily: style.fontFamily,
    letterSpacing: style.letterSpacing * size,
    fill,
    anchorX: 0.5,
    anchorY: 0.5,
  };
}

/** How many times its size the Canvas text rasterizes at, so a magnified design canvas draws it sharp (at most 4). */
function rasterScale(density: number, resolution: number): number {
  if (!Number.isFinite(density) || !Number.isFinite(resolution) || resolution <= 0) return 1;
  return Math.min(4, Math.max(1, Math.ceil((density / resolution) * 2) / 2));
}

function cssColor(color: number, alpha = 1): string {
  const hex = `#${color.toString(16).padStart(6, '0')}`;
  return alpha >= 1
    ? hex
    : `${hex}${Math.round(alpha * 255)
        .toString(16)
        .padStart(2, '0')}`;
}

/**
 * The size of a DOM overlay layer in CSS pixels, which its labels are placed in: the layer's own box, or `fallback`
 * before it is laid out. The renderer's screen is not it: it is in the renderer's own units and keeps whatever size it
 * last resized to while a DOM skin shows.
 */
export function measureLayer(
  layer: HTMLElement,
  fallback: { width: number; height: number },
): { width: number; height: number } {
  return layer.clientWidth > 0 && layer.clientHeight > 0
    ? { width: layer.clientWidth, height: layer.clientHeight }
    : { width: fallback.width, height: fallback.height };
}

/** A pointer-transparent readout layer, shared by Canvas and DOM skins and removed with its play view. */
export class DisplayAreaInfoOverlay {
  private root: HTMLElement | undefined;
  private canvas: Container | undefined;
  private pool: ChildPool | undefined;
  private nodes: HTMLElement[] = [];

  attachCanvas(parent: Container): void {
    this.root?.remove();
    if (this.canvas?.destroyed) {
      this.canvas = undefined;
      this.pool = undefined;
    }
    if (!this.canvas) {
      this.canvas = new Container({ label: 'display-area-info', eventMode: 'none' });
      this.pool = new ChildPool(this.canvas);
    }
    if (this.canvas.parent !== parent) parent.addChild(this.canvas);
  }

  attach(parent: HTMLElement): void {
    this.canvas?.removeFromParent();
    this.root ??= parent.ownerDocument.createElement('div');
    this.root.dataset.displayAreaInfo = '';
    this.root.setAttribute('aria-hidden', 'true');
    Object.assign(this.root.style, { position: 'absolute', inset: '0', pointerEvents: 'none', overflow: 'hidden' });
    parent.append(this.root);
  }

  update(
    labels: readonly DisplayAreaLabel[],
    stage: { width: number; height: number },
    screen: { width: number; height: number },
    opacity = 1,
    style: DisplayAreaInfoStyle = DEFAULT_DISPLAY_AREA_INFO_STYLE,
    resolution = 1,
  ): void {
    const measure = (text: string, size: number) => measureHUDNumber(text, textOptions(style, size, WHITE));
    if (this.canvas?.parent) {
      this.updateCanvas(labels, stage.height, style, measure, resolution);
      return;
    }
    const root = this.root;
    if (!root) return;
    setHidden(root, labels.length === 0);
    // Nothing to place: skip the measure, which would force a layout every frame.
    if (labels.length === 0) return;
    const { width, height } = measureLayer(root, screen);
    setStyle(root, 'opacity', String(opacity));
    const scale = Math.min(width / stage.width, height / stage.height);
    const offsetX = (width - stage.width * scale) / 2;
    const offsetY = (height - stage.height * scale) / 2;
    labels.forEach((label, index) => {
      let node = this.nodes[index];
      if (!node) {
        node = createDOMLabel(root.ownerDocument);
        root.append(node);
        this.nodes[index] = node;
      }
      const box = resolveDisplayAreaBox(label, stage.height, measure);
      const size = box.size * scale;
      setHidden(node, false);
      if (node.dataset.side !== label.side) node.dataset.side = label.side;
      if (node.dataset.edge !== label.edge) node.dataset.edge = label.edge;
      const [lengthCaption, lengthFigure, greenCaption, greenFigure] = node.querySelectorAll('span');
      setText(lengthCaption!, displayAreaCaption(label.edge));
      setText(lengthFigure!, String(label.length));
      setText(greenCaption!, GREEN_CAPTION);
      setText(greenFigure!, label.green === undefined ? '—' : String(label.green));
      setStyle(node, 'fontFamily', style.fontFamily);
      setStyle(node, 'fontWeight', style.fontWeight);
      setStyle(node, 'letterSpacing', `${style.letterSpacing * size}px`);
      setStyle(node, 'fontSize', `${size}px`);
      setStyle(node, 'background', cssColor(style.background, style.backgroundAlpha));
      setStyle(node, 'borderRadius', `${style.radius * size}px`);
      setStyle(node, 'borderWidth', `${Math.max(1, style.borderWidth * size)}px`);
      setStyle(node, 'left', `${offsetX + box.left * scale}px`);
      setStyle(node, 'top', `${offsetY + box.top * scale}px`);
      setStyle(node, 'width', `${box.width * scale}px`);
      setStyle(node, 'height', `${box.height * scale}px`);
    });
    for (let index = labels.length; index < this.nodes.length; index++) setHidden(this.nodes[index]!, true);
  }

  private updateCanvas(
    labels: readonly DisplayAreaLabel[],
    stageHeight: number,
    style: DisplayAreaInfoStyle,
    measure: (text: string, size: number) => number,
    resolution: number,
  ): void {
    const canvas = this.canvas!;
    const pool = this.pool!;
    canvas.visible = labels.length > 0;
    if (labels.length === 0) return;
    // The design canvas is magnified onto the screen: rasterize the glyphs at the size they show at.
    const raster = rasterScale(Math.abs(canvas.worldTransform.a) * resolution, textResolution());
    pool.begin();
    for (const label of labels) {
      const box = resolveDisplayAreaBox(label, stageHeight, measure);
      const graphics = pool.acquireGraphics();
      graphics.label = `display-area-info:${label.side}:${label.edge}`;
      graphics
        .roundRect(box.left, box.top, box.width, box.height, box.size * style.radius)
        .fill({ color: style.background, alpha: style.backgroundAlpha })
        .stroke({ color: FRAME, width: Math.max(1, box.size * style.borderWidth) });
      // Each glyph its own text in a tabular cell (`addHUDNumber`), so the figures keep their places as they change.
      const draw = (text: string, x: number, y: number, size: number, fill: number) =>
        addHUDNumber(canvas, text, x, y, { ...textOptions(style, size * raster, fill), scale: 1 / raster }, pool);
      const captionSize = box.size * CAPTION_SIZE;
      draw(displayAreaCaption(label.edge), box.lengthX, box.captionY, captionSize, CAPTION);
      draw(String(label.length), box.lengthX, box.figureY, box.size, WHITE);
      draw(GREEN_CAPTION, box.greenX, box.captionY, captionSize, GREEN);
      draw(label.green === undefined ? '—' : String(label.green), box.greenX, box.figureY, box.size, GREEN);
    }
    pool.end();
  }

  hide(): void {
    if (this.canvas) this.canvas.visible = false;
    if (this.root) this.root.hidden = true;
  }

  detach(): void {
    this.root?.remove();
    this.canvas?.removeFromParent();
  }

  dispose(): void {
    this.detach();
    this.nodes = [];
    this.root = undefined;
    if (this.canvas && !this.canvas.destroyed) {
      this.pool?.destroy();
      this.canvas.destroy({ children: true });
    }
    this.canvas = undefined;
    this.pool = undefined;
  }
}

function setText(node: Element, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** A DOM label: a framed box of two columns, each a caption over its figures in tabular cells. */
function createDOMLabel(document: Document): HTMLElement {
  const node = document.createElement('div');
  Object.assign(node.style, {
    position: 'absolute',
    boxSizing: 'border-box',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'stretch',
    padding: `${PADDING_Y}em ${PADDING_X}em`,
    gap: `${COLUMN_GAP}em`,
    borderStyle: 'solid',
    borderColor: cssColor(FRAME),
    whiteSpace: 'nowrap',
    lineHeight: '1',
  });
  for (const [captionColor, figureColor, template] of [
    [CAPTION, WHITE, LENGTH_TEMPLATE],
    [GREEN, GREEN, GREEN_TEMPLATE],
  ] as const) {
    const column = document.createElement('div');
    Object.assign(column.style, {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: `${CAPTION_GAP}em`,
    });
    const caption = document.createElement('span');
    Object.assign(caption.style, { fontSize: `${CAPTION_SIZE}em`, color: cssColor(captionColor) });
    const figure = document.createElement('span');
    Object.assign(figure.style, {
      color: cssColor(figureColor),
      fontVariantNumeric: 'tabular-nums',
      minWidth: `${template.length}ch`,
      textAlign: 'center',
    });
    column.append(caption, figure);
    node.append(column);
  }
  return node;
}
