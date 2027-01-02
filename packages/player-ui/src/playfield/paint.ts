import {
  backSpinChevron,
  BUTTON_NOTE_LOOKS,
  buttonLaneColor,
  buttonNoteBody,
  fillButtonNote,
  fillRoundBar,
  fillTailMark,
  FREE_ZONE_LOOK,
  hellChargeZigzag,
  layoutTabularRun,
  longNoteCentreLineAlpha,
  releaseTriangle,
  resolveButtonNoteHeight,
  resolveNoteHeight,
  resolveHellChargeLook,
  resolveLongNoteMarks,
  type BeMusicLaneKind,
  type BeMusicNote,
  type BeMusicRect,
} from '@be-music/player-skin-sdk';
import type {
  BeMusicBGAData,
  BeMusicBombsData,
  BeMusicJudgeLineData,
  BeMusicJudgmentDisplayData,
  BeMusicLaneCoversData,
  BeMusicLanesData,
  BeMusicNotesData,
  BeMusicPlayfieldParts,
} from '../models.ts';

/** The Canvas 2D calls the playfield painters make; a `CanvasRenderingContext2D` satisfies it. */
export type BeMusicPlayfieldPaintContext = Pick<
  CanvasRenderingContext2D,
  | 'fillStyle'
  | 'strokeStyle'
  | 'globalAlpha'
  | 'lineWidth'
  | 'lineJoin'
  | 'font'
  | 'textAlign'
  | 'fillRect'
  | 'fillText'
  | 'measureText'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'closePath'
  | 'fill'
  | 'arc'
  | 'rect'
  | 'stroke'
  | 'clip'
  | 'save'
  | 'restore'
  | 'drawImage'
>;

/** The green the player's own overlay marks invisible notes with. */
const INVISIBLE_NOTE_COLOR = '#33dd66';
const NOTE_COLORS: Record<BeMusicLaneKind, string> = {
  white: '#e5efff',
  black: '#88b9ff',
  scratch: '#ffa8b3',
  'wheel-up': '#ffa8b3',
  'wheel-down': '#ffa8b3',
  pedal: '#c3f27a',
};
const BOMB_LIFETIME_MS = 300;

/** The BMS BGA canvas the BGA rect stands for. */
const BGA_CANVAS_SIZE = 256;

/**
 * The BGA as BMS players composite it: the POOR image in place of the base and layer while a POOR shows, the base
 * opaque over black, the layer over it, and a chart's `#VIDEOFILE` under them all. A still image whose long edge fits the 256x256 BGA canvas keeps its size there,
 * centered horizontally against the top edge; a larger image fills the rect. A video keeps its aspect, centered in the
 * rect over black, as the built-in view draws it (`preserveVideoAspect`): a 16:9 or 4:3 video is not squeezed square.
 */
export function paintBGA(ctx: BeMusicPlayfieldPaintContext, data: BeMusicBGAData, rect: BeMusicRect): void {
  if (!data.shown) return;
  ctx.fillStyle = '#000000';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  const frame = data.frame;
  if (!frame) return;
  const inheritedAlpha = ctx.globalAlpha;
  for (const stack of frame.stacks ?? [frame]) {
    const alpha = inheritedAlpha * ('alpha' in stack ? stack.alpha : 1);
    if (stack.videoFile) {
      ctx.globalAlpha = alpha;
      drawBGAImage(ctx, stack.videoFile, rect, frame.stacks !== undefined, undefined, stack.bgaMode);
    }
    const draw = (track: 'base' | 'layer' | 'layer2' | 'poor'): void => {
      const image = stack[track];
      if (!image) return;
      ctx.globalAlpha = alpha * (stack.opacity?.[track] ?? 1);
      drawBGAImage(
        ctx,
        image,
        rect,
        frame.stacks !== undefined &&
          !stack.videoFile &&
          (track === 'base' || (track === 'poor' && !stack.poorOverlays)),
        stack.origins?.[track],
        stack.bgaMode,
      );
    };
    if (stack.poorActive && !stack.poorOverlays) draw('poor');
    else {
      draw('base');
      draw('layer');
      draw('layer2');
      if (stack.poorActive && stack.poorOverlays) draw('poor');
    }
  }
  ctx.globalAlpha = inheritedAlpha;
}

/** Where `image` of `width` x `height` goes in the BGA `rect` (see {@link paintBGA}). */
export function placeBGAImage(
  width: number,
  height: number,
  isVideo: boolean,
  rect: BeMusicRect,
  origin?: { x: number; y: number },
  bgaMode?: 0 | 1 | 2,
): BeMusicRect {
  if (bgaMode === 0) return { ...rect };
  if (bgaMode !== undefined && width > 0 && height > 0) {
    const scale = bgaMode === 2 ? 0.8 : 1;
    const w = (width * scale * rect.w) / BGA_CANVAS_SIZE;
    const h = (height * scale * rect.h) / BGA_CANVAS_SIZE;
    return { x: rect.x + (rect.w - w) / 2, y: rect.y, w, h };
  }
  if (!(width > 0) || !(height > 0)) return { ...rect };
  if (isVideo) {
    const scale = Math.min(rect.w / width, rect.h / height);
    const w = width * scale;
    const h = height * scale;
    return { x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h };
  }
  if (Math.max(width, height) > BGA_CANVAS_SIZE) return { ...rect };
  const scaleX = rect.w / BGA_CANVAS_SIZE;
  const scaleY = rect.h / BGA_CANVAS_SIZE;
  return {
    x: rect.x + (origin?.x ?? Math.floor((BGA_CANVAS_SIZE - width) / 2)) * scaleX,
    y: rect.y + (origin?.y ?? 0) * scaleY,
    w: width * scaleX,
    h: height * scaleY,
  };
}

function drawBGAImage(
  ctx: BeMusicPlayfieldPaintContext,
  image: CanvasImageSource,
  rect: BeMusicRect,
  fillCanvas = false,
  origin?: { x: number; y: number },
  bgaMode?: 0 | 1 | 2,
): void {
  const { width, height, isVideo } = imageSize(image);
  const placed = placeBGAImage(width, height, isVideo, rect, origin, bgaMode);
  if (fillCanvas && (placed.w < rect.w || placed.h < rect.h)) ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  if (bgaMode === undefined) {
    ctx.drawImage(image, placed.x, placed.y, placed.w, placed.h);
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  ctx.drawImage(image, placed.x, placed.y, placed.w, placed.h);
  ctx.restore();
}

function imageSize(image: CanvasImageSource): { width: number; height: number; isVideo: boolean } {
  if ('videoWidth' in image) return { width: image.videoWidth, height: image.videoHeight, isVideo: true };
  if ('displayWidth' in image) return { width: image.displayWidth, height: image.displayHeight, isVideo: true };
  if ('naturalWidth' in image) return { width: image.naturalWidth, height: image.naturalHeight, isVideo: false };
  const { width, height } = image as { width: unknown; height: unknown };
  return {
    width: typeof width === 'number' ? width : 0,
    height: typeof height === 'number' ? height : 0,
    isVideo: false,
  };
}

export function paintLanes(ctx: BeMusicPlayfieldPaintContext, { lanes, dividers }: BeMusicLanesData): void {
  for (const lane of lanes) {
    const height = lane.bottom - lane.top;
    // In 9 KEY the lane, its beam and its hold take the colour of the lane's button, as its notes do.
    const face = lane.button && hexColor(BUTTON_NOTE_LOOKS[lane.button].face);
    ctx.fillStyle = lane.button
      ? hexColor(buttonLaneColor(lane.button, 0x152031))
      : lane.kind === 'white'
        ? '#202d40'
        : '#152031';
    ctx.fillRect(lane.x, lane.top, lane.w, height);
    if (lane.beam > 0) {
      ctx.fillStyle = face ?? NOTE_COLORS[lane.kind];
      ctx.globalAlpha = lane.beam * 0.3;
      ctx.fillRect(lane.x, lane.top, lane.w, height);
      ctx.globalAlpha = 1;
    }
    if (dividers && lane.x !== lanes[0]?.x) {
      ctx.fillStyle = '#536177';
      ctx.fillRect(lane.x, lane.top, 1, height);
    }
    if (lane.holding) {
      ctx.fillStyle = face ?? '#abcaff';
      ctx.fillRect(lane.x, lane.bottom - 4, lane.w, 4);
    }
  }
}

/** A mine's edge and core. */
const MINE_COLORS = { edge: '#ff5c6c', core: '#10151f' } as const;
/** A KaleidBeat potion: the mine's colours inverted (`#ff5c6c` → `#00a393`, `#10151f` → `#efeae0`). */
const POTION_COLORS = { edge: '#00a393', core: '#efeae0' } as const;

export function paintNotes(ctx: BeMusicPlayfieldPaintContext, data: BeMusicNotesData): void {
  ctx.fillStyle = '#e5efff';
  for (const line of data.measureLines) {
    ctx.globalAlpha = 0.25 * (line.alpha ?? 1);
    ctx.fillRect(line.x, line.y - 1, line.w, 1);
  }
  ctx.globalAlpha = 1;
  // FREE ZONEs under the notes: a band (`FREE_ZONE_LOOK`), not a long note.
  ctx.fillStyle = hexColor(FREE_ZONE_LOOK.color);
  for (const zone of data.freeZones ?? []) {
    const height = zone.bottom - zone.top;
    if (height <= 0) continue;
    ctx.globalAlpha = FREE_ZONE_LOOK.fillAlpha * (zone.alpha ?? 1);
    ctx.fillRect(zone.x, zone.top, zone.w, height);
  }
  ctx.globalAlpha = 1;
  for (const note of data.longNotes) {
    const { button } = note;
    const noteHeight = data.previewHeight ?? capHeight(note, data.whiteLaneWidth);
    // A round cap is centred on its judgement position, a flat one stands on it. The body runs between two round caps
    // along their curves, and the centre line only between them.
    const capBottom = button ? noteHeight / 2 : 0;
    const bodyTop = button ? note.top : note.top - noteHeight;
    const bodyHeight = Math.max(1, note.bottom - note.top);
    const lineTop = bodyTop + capBottom;
    const lineHeight = button ? Math.max(0, bodyHeight - noteHeight) : bodyHeight;
    const fillBody = (): void => {
      if (button) fillPolygon(ctx, buttonNoteBody(note.x, note.w, note.top, note.bottom, noteHeight));
      else ctx.fillRect(note.x, bodyTop, note.w, bodyHeight);
    };
    // The kinds apart by shape (`resolveLongNoteMarks`): an HCN's centre line zigzags, a BSS's tail carries a chevron and
    // a tail judged on the release a solid triangle.
    const marks = resolveLongNoteMarks(note);
    const capAlpha = (note.state === 'dropped' ? 0.5 : 1) * (note.alpha ?? 1);
    // A hell charge note shows how it stands: colour, glow and zigzag motion change together (`resolveHellChargeLook`).
    const look = marks.hellCharge ? resolveHellChargeLook(note.state, data.nowMs) : undefined;
    if (look) {
      ctx.fillStyle = hexColor(look.color);
      if (look.glow > 0) {
        ctx.globalAlpha = 0.3 * look.glow * capAlpha;
        ctx.fillRect(note.x - 3, bodyTop, note.w + 6, bodyHeight);
        const glow = [note.x - 3, note.bottom + capBottom - noteHeight - 3, note.w + 6, noteHeight + 6] as const;
        if (button) fillRoundBar(ctx, ...glow);
        else ctx.fillRect(...glow);
      }
      ctx.globalAlpha = (0.2 + 0.3 * look.glow) * capAlpha;
      fillBody();
    } else {
      ctx.fillStyle = button ? hexColor(BUTTON_NOTE_LOOKS[button].face) : NOTE_COLORS[note.kind];
      ctx.globalAlpha = (note.state === 'dropped' ? 0.15 : 0.35) * (note.alpha ?? 1);
      fillBody();
    }
    // A centre line down the body, the long-note shape every built-in skin shares; let go early, it fades out. An HCN's
    // zigzags, flowing into the judgement line while it charges, back up while it drains, and still otherwise.
    const line =
      (note.state === 'dropped' ? 0.3 : 0.6) * (note.alpha ?? 1) * longNoteCentreLineAlpha(note.releasedElapsedMs);
    if (look) {
      const points = hellChargeZigzag(note.x, note.w, lineTop, lineTop + lineHeight, {
        nowMs: data.nowMs,
        flow: look.flow,
      });
      if (points.length >= 4) {
        ctx.strokeStyle = hexColor(look.lineColor);
        ctx.lineWidth = 2;
        ctx.globalAlpha = line * (0.9 + 0.75 * look.glow);
        ctx.beginPath();
        ctx.moveTo(points[0]!, points[1]!);
        for (let index = 2; index < points.length; index += 2) ctx.lineTo(points[index]!, points[index + 1]!);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = line;
      ctx.fillRect(note.x + note.w / 2 - 1, lineTop, 2, lineHeight);
    }
    paintCap(ctx, note, note.bottom, noteHeight, capAlpha);
    paintCap(ctx, note, note.top, noteHeight, marks.judgedTail ? capAlpha : capAlpha * 0.4);
    if (marks.backSpin || marks.release) {
      ctx.globalAlpha = capAlpha;
      const points = marks.backSpin
        ? backSpinChevron(note.x, note.w, note.top, noteHeight)
        : releaseTriangle(note.x, note.w, note.top + capBottom, noteHeight, data.whiteLaneWidth);
      fillTailMark(ctx, points);
    }
    ctx.globalAlpha = 1;
  }
  // Under the notes to hit: hollow green bars, since nothing is judged there.
  for (const note of data.invisibleNotes ?? []) {
    const noteHeight = data.previewHeight ?? resolveNoteHeight(note.w, data.whiteLaneWidth);
    ctx.fillStyle = INVISIBLE_NOTE_COLOR;
    ctx.globalAlpha = 0.35 * (note.alpha ?? 1);
    const y = data.previewHeight ? note.y : barBottom(note, noteHeight);
    ctx.fillRect(note.x, y - noteHeight, note.w, noteHeight);
    ctx.globalAlpha = note.alpha ?? 1;
    ctx.fillRect(note.x, y - noteHeight, note.w, 1);
    ctx.fillRect(note.x, y - 1, note.w, 1);
  }
  for (const note of data.notes) {
    const height = data.previewHeight ?? capHeight(note, data.whiteLaneWidth);
    paintCap(ctx, note, note.y, height, note.alpha ?? 1);
  }
  // A mine reads as something to avoid: a red bar with a dark core, unlike any playable note. A KaleidBeat potion is
  // the same bar in inverted colours, as KaleidBeat draws a potion with no image of its own.
  for (const mine of data.mines) {
    const noteHeight = data.previewHeight ?? resolveNoteHeight(mine.w, data.whiteLaneWidth);
    const colors = mine.potion ? POTION_COLORS : MINE_COLORS;
    ctx.globalAlpha = mine.alpha ?? 1;
    ctx.fillStyle = colors.edge;
    const y = data.previewHeight ? mine.y : barBottom(mine, noteHeight);
    ctx.fillRect(mine.x, y - noteHeight, mine.w, noteHeight);
    ctx.fillStyle = colors.core;
    ctx.fillRect(mine.x + 2, y - noteHeight + 2, Math.max(0, mine.w - 4), Math.max(0, noteHeight - 4));
  }
  ctx.globalAlpha = 1;
}

/** Fills the polygon `[x0, y0, x1, y1, ...]` in the context's own fill style. */
function fillPolygon(ctx: BeMusicPlayfieldPaintContext, points: readonly number[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0]!, points[1]!);
  for (let index = 2; index < points.length; index += 2) ctx.lineTo(points[index]!, points[index + 1]!);
  ctx.closePath();
  ctx.fill();
}

/** The height of a note's bar: a 9 KEY note's round one is taller than the flat bar of the other modes. */
function capHeight({ button, w }: Pick<BeMusicNote, 'button' | 'w'>, whiteLaneWidth: number | undefined): number {
  return button ? resolveButtonNoteHeight(w, whiteLaneWidth) : resolveNoteHeight(w, whiteLaneWidth);
}

/** The bottom edge of a flat bar for a mine or an invisible note: `y`, or in 9 KEY centred on it like the notes. */
function barBottom({ button, y }: Pick<BeMusicNote, 'button' | 'y'>, noteHeight: number): number {
  return button ? y + Math.round(noteHeight / 2) : y;
}

/** One note, or one end of a long note: a flat bar standing on `y`, or in 9 KEY a round one centred on it. */
function paintCap(
  ctx: BeMusicPlayfieldPaintContext,
  { button, kind, x, w }: Pick<BeMusicNote, 'button' | 'kind' | 'x' | 'w'>,
  y: number,
  noteHeight: number,
  alpha: number,
): void {
  if (button) {
    fillButtonNote(ctx, button, x, w, y, noteHeight, alpha);
    return;
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = NOTE_COLORS[kind];
  ctx.fillRect(x, y - noteHeight, w, noteHeight);
}

/** The lane covers' fill, their faint stripes and the line along the edge the notes come from. */
const COVER_FILL = '#0b0f17';
const COVER_STRIPE = '#88b9ff';
const COVER_STRIPE_ALPHA = 0.08;
const COVER_EDGE = '#3a4d6b';
/** The distance between two stripes and a stripe's width, along a horizontal edge. */
const COVER_STRIPE_SPACING = 12;
const COVER_STRIPE_WIDTH = 4;

/**
 * Each side's SUDDEN+, HIDDEN+ and LIFT covers, opaque, with rising diagonal stripes that move with the cover's inner
 * edge (the one facing the notes) and a line along that edge.
 */
export function paintLaneCovers(ctx: BeMusicPlayfieldPaintContext, { areas }: BeMusicLaneCoversData): void {
  for (const area of areas) {
    const width = area.right - area.left;
    const height = area.bottom - area.top;
    const lift = area.lift ?? 0;
    if (area.sudden > 0) paintCover(ctx, area.left, area.top, width, height * area.sudden, 'bottom');
    if (area.hidden > 0)
      paintCover(ctx, area.left, area.bottom - height * (lift + area.hidden), width, height * area.hidden, 'top');
    if (lift > 0) paintCover(ctx, area.left, area.bottom - height * lift, width, height * lift, 'top');
  }
}

function paintCover(
  ctx: BeMusicPlayfieldPaintContext,
  x: number,
  y: number,
  w: number,
  h: number,
  inner: 'top' | 'bottom',
): void {
  if (!(w > 0) || !(h > 0)) return;
  ctx.globalAlpha = 1;
  ctx.fillStyle = COVER_FILL;
  ctx.fillRect(x, y, w, h);
  const anchorY = inner === 'top' ? y : y + h;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.globalAlpha = COVER_STRIPE_ALPHA;
  ctx.fillStyle = COVER_STRIPE;
  ctx.beginPath();
  // A point's place across the stripes is `u = (px - x) + (py - anchorY)`; a stripe holds u in [k·spacing, +width).
  const top = y - anchorY;
  const bottom = y + h - anchorY;
  for (
    let k = Math.floor((top - COVER_STRIPE_WIDTH) / COVER_STRIPE_SPACING) + 1;
    k * COVER_STRIPE_SPACING < w + bottom;
    k++
  ) {
    const from = k * COVER_STRIPE_SPACING;
    const to = from + COVER_STRIPE_WIDTH;
    ctx.moveTo(x + from - top, y);
    ctx.lineTo(x + to - top, y);
    ctx.lineTo(x + to - bottom, y + h);
    ctx.lineTo(x + from - bottom, y + h);
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.fillStyle = COVER_EDGE;
  ctx.fillRect(x, inner === 'top' ? y : y + h - 1, w, 1);
}

export function paintJudgeLine(
  ctx: BeMusicPlayfieldPaintContext,
  { runs, y, previewHeight }: BeMusicJudgeLineData,
): void {
  ctx.fillStyle = previewHeight ? '#ff0000' : '#ffa8b3';
  for (const run of runs) ctx.fillRect(run.left, run.y ?? y, run.right - run.left, previewHeight ?? 2);
}

export function paintBombs(ctx: BeMusicPlayfieldPaintContext, { bombs }: BeMusicBombsData): void {
  ctx.strokeStyle = '#e5efff';
  ctx.lineWidth = 2;
  for (const bomb of bombs) {
    const age = Math.min(1, bomb.elapsedMs / BOMB_LIFETIME_MS);
    ctx.globalAlpha = 1 - age;
    ctx.beginPath();
    ctx.arc(bomb.x + bomb.w / 2, bomb.y, 5 + age * 20, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

const JUDGMENT_FONT = 'bold 20px system-ui';
const DETAIL_FONT = 'bold 10px sans-serif';
const COMBO_FONT = '600 16px system-ui';
const COMBO_OFFSET = 24;
const COMBO_COLOR = '#e5efff';
/** How far apart the keys' and the scratch's judge details sit when they are shown apart. */
const JUDGE_DETAIL_SPREAD = 84;

export function paintJudgmentDisplay(
  ctx: BeMusicPlayfieldPaintContext,
  { words, y }: BeMusicJudgmentDisplayData,
): void {
  ctx.textAlign = 'center';
  // Setting `font` parses the CSS string every time: set each font only when the next text needs another.
  let font: string | undefined;
  const useFont = (next: string): void => {
    if (font === next) return;
    ctx.font = next;
    font = next;
  };
  for (const word of words) {
    if (word.mode) {
      useFont(DETAIL_FONT);
      ctx.fillStyle = COMBO_COLOR;
      ctx.fillText(word.mode, word.x, (word.y ?? y) - 28);
    }
    // The judge detail sits above the word, and above the play label when the side has one.
    const details = word.details ?? [];
    details.forEach((detail, index) => {
      useFont(DETAIL_FONT);
      ctx.fillStyle = detail.color;
      const spread = details.length > 1 ? (index - (details.length - 1) / 2) * JUDGE_DETAIL_SPREAD : 0;
      // Tabular figures: the milliseconds keep their place as they change from hit to hit.
      paintTabular(ctx, DETAIL_FONT, detail.text, word.x + spread, (word.y ?? y) - (word.mode ? 40 : 24));
    });
    useFont(JUDGMENT_FONT);
    ctx.fillStyle = word.color;
    ctx.fillText(word.text, word.x, word.y ?? y);
    if (word.combo !== undefined && word.combo > 0) {
      useFont(COMBO_FONT);
      ctx.fillStyle = COMBO_COLOR;
      paintTabular(ctx, COMBO_FONT, String(word.combo), word.x, (word.y ?? y) + COMBO_OFFSET);
    }
  }
}

/**
 * Digits in fixed-width cells, the run centred on `x`, in `font` (the context's font, set by the caller) with the text
 * centred. Canvas 2D exposes no `font-feature-settings`, so OpenType `tnum` cannot be turned on; each digit takes the
 * widest digit's advance instead.
 */
function paintTabular(ctx: BeMusicPlayfieldPaintContext, font: string, text: string, x: number, y: number): void {
  const run = layoutTabularRun(text, (char) => measureChar(ctx, font, char));
  const left = x - run.width / 2;
  for (const glyph of run.glyphs) ctx.fillText(glyph.char, left + glyph.x + glyph.w / 2, y);
}

/** Advances of the characters {@link paintTabular} has measured, by font: the combo redraws them every frame. */
const CHAR_WIDTHS = new Map<string, Map<string, number>>();

function measureChar(ctx: BeMusicPlayfieldPaintContext, font: string, char: string): number {
  let widths = CHAR_WIDTHS.get(font);
  if (!widths) CHAR_WIDTHS.set(font, (widths = new Map()));
  let width = widths.get(char);
  if (width === undefined) {
    width = ctx.measureText(char).width;
    widths.set(char, width);
  }
  return width;
}

/** Paints every part on one stage-sized surface, each clipped to its rect as its own canvas would clip it. */
export function paintPlayfieldParts(ctx: BeMusicPlayfieldPaintContext, parts: BeMusicPlayfieldParts): void {
  clipped(ctx, parts.bga.rect, () => paintBGA(ctx, parts.bga.data, parts.bga.rect));
  clipped(ctx, parts.lanes.rect, () => paintLanes(ctx, parts.lanes.data));
  const drawLine = () => clipped(ctx, parts.judgeLine.rect, () => paintJudgeLine(ctx, parts.judgeLine.data));
  if (parts.judgeLine.data.previewHeight) drawLine();
  clipped(ctx, parts.notes.rect, () => paintNotes(ctx, parts.notes.data));
  clipped(ctx, parts.laneCovers.rect, () => paintLaneCovers(ctx, parts.laneCovers.data));
  if (!parts.judgeLine.data.previewHeight) drawLine();
  clipped(ctx, parts.bombs.rect, () => paintBombs(ctx, parts.bombs.data));
  clipped(ctx, parts.judgmentDisplay.rect, () => paintJudgmentDisplay(ctx, parts.judgmentDisplay.data));
}

function clipped(ctx: BeMusicPlayfieldPaintContext, rect: BeMusicRect, paint: () => void): void {
  if (rect.w <= 0 || rect.h <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  paint();
  ctx.restore();
}

/** `0xrrggbb` → `#rrggbb`, for colours the skin SDK hands out as numbers. */
function hexColor(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}
