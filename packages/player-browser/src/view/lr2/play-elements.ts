/**
 * The elements of an LR2 play skin, drawn for one frame in the order the skin declares them, as LR2 draws them: images
 * (with the scratch turntable and the key-beam and long-note-hold release fades), buttons, judgement lines, numbers,
 * the groove gauge, bar graphs, sliders, texts, and each side's judge plate and combo. The chart's BGA and the notes
 * are drawn by the shared playfield, so the elements go into three layers around them. Here are also the parts the LR2
 * view gives that playfield (lane rects, note cells, measure lines, BGA rects). The values come from the frame's LR2
 * state (`resolveLR2PlayState`) and the LR2 timers (`LR2PlayTimers`), which gate each element's destination.
 *
 * The functions read the view through {@link LR2PlayElementsContext}; the LR2 play view passes itself.
 */

import {
  LR2_SPECIAL_GRAPHIC,
  listLR2LongNoteSourceKinds,
  type LR2NoteSourceKind,
  type LR2BarGraphElement,
  type LR2BeatorajaChartElement,
  type LR2ButtonElement,
  type LR2DestinationRect,
  type LR2GrooveGaugeElement,
  type LR2ImageElement,
  type LR2ImageRect,
  type LR2ImageSetElement,
  type LR2JudgeElement,
  type LR2JudgeElements,
  type LR2JudgeLineElement,
  type LR2JudgeRegion,
  type LR2MeasureLineElement,
  type LR2NowComboElement,
  type LR2NumberElement,
  type LR2Skin,
  type LR2SliderElement,
  type LR2TextElement,
} from '@be-music/skin-lr2';
import { resolveBeatorajaGaugeState } from '@be-music/skin-beatoraja/scene';
import { LR2_OP, LR2_TIMER } from '@be-music/skin-lr2/ids';
import { isLR2AutoLane, resolveLR2JudgeCombo, type LR2PlayState } from '@be-music/skin-lr2/state';
import type { CourseView } from '@be-music/player-scene-model';
import { PLAYFIELD } from '@be-music/player-skin-sdk';
import type { Container, Texture } from 'pixi.js';
import { drawLabel } from '../../stage/draw-label.ts';
import type { ChildPool } from '../../stage/pixi-utils.ts';
import { resolveInvertedTexture } from '../../stage/inverted-texture.ts';
import { pickLR2ImageSetSource, resolveLR2RateValue } from '../../skin/lr2/dialect-elements.ts';
import { evaluateElementDestination } from '../../skin/lr2/keyframes.ts';
import { applyLR2Offsets, resizeByLR2Offsets, type LR2OffsetResolver } from '../../skin/lr2/offsets.ts';
import {
  applyDestinationToSprite,
  createCroppedTexture,
  filterLR2Texture,
  normalizeRect,
  pickAnimatedCell,
  renderNumberElement,
  resolveLR2BargraphRect,
  resolveLR2CellTexture,
  resolveLR2SliderShift,
  resolveSourceCell,
  resolveLR2ButtonCell,
  resolveSourceElapsed,
} from '../../skin/lr2/render.ts';
import type { PlayfieldRuntime } from '../shared/playfield/context.ts';
import type {
  PlayfieldBGATarget,
  PlayfieldCell,
  PlayfieldLaneRect,
  PlayfieldMeasureLine,
  PlayfieldLongNoteLook,
  PlayfieldNoteKind,
  PlayfieldStage,
} from '../types.ts';
import type { LR2DialectCharts } from './dialect-charts.ts';
import { resolveBeatorajaLaneTop } from './dialect-geometry.ts';
import type { LR2DialectPlay } from './dialect-play.ts';
import type { LR2DrawSlice } from './draw-slice.ts';
import {
  layoutBeatorajaJudge,
  layoutLR2Judge,
  renderBeatorajaGaugeElement,
  renderGrooveGaugeElement,
  resolveJudgeSkinKind,
  resolveLR2GaugeFlicker,
} from './play-hud.ts';
import type { LR2JudgeRegionState } from './judge-regions.ts';
import type { LR2PlayText } from './play-text.ts';
import type { JudgeTimingAutoAdjust } from '@be-music/player-engine/display';
import type { LR2PlayTimers } from './play-timers.ts';
import type { LR2Turntable } from './play-turntable.ts';
import { resolveLoadScreenImage } from '../../chart/load-screen-images.ts';

/** What the elements read and draw into: the LR2 play view's members of these names. */
export interface LR2PlayElementsContext {
  readonly skin: LR2Skin;
  /** The 9-keys play skin whose `notes.note[3]` draws invisible notes. */
  readonly invisibleNoteSkin: LR2Skin | undefined;
  readonly play: PlayfieldRuntime;
  /** The play's automatic judge timing: LR2's SILENT draws no NOWJUDGE / NOWCOMBO. */
  readonly options: { readonly judgeTimingAutoAdjust?: JudgeTimingAutoAdjust };
  /** The frame's play options: `judgeDisplay` OFF draws no NOWJUDGE / NOWCOMBO either. */
  readonly playOptions?: Pick<import('@be-music/player-scene-model').PlayOptions, 'judgeDisplay'> | undefined;
  /** The skin's images by path, and the chart's `#STAGEFILE` / `#BACKBMP` / `#BANNER` under LR2's special paths. */
  readonly textures: ReadonlyMap<string, Texture>;
  readonly timers: LR2PlayTimers;
  readonly turntable: LR2Turntable;
  /** The frame's LR2 state: its ops gate the skin's `#DST_*`, its values fill it. */
  readonly lr2State: LR2PlayState | undefined;
  /** The last judgment of a place the skin shows judgments in, or `undefined` before one. */
  judgeStateOf(region: LR2JudgeRegion): LR2JudgeRegionState | undefined;
  /** The course's kind, for the combo an expert or grade course shows. */
  readonly courseKind: CourseView['kind'] | undefined;
  /** The layers the skin draws in, bottom first: under the BGA, between it and the notes, and over the notes. */
  readonly backLayer: Container;
  readonly skinLayer: Container;
  readonly overlayLayer: Container;
  readonly bgaLayer: Container;
  readonly backSlice: LR2DrawSlice;
  readonly skinSlice: LR2DrawSlice;
  readonly overlaySlice: LR2DrawSlice;
  readonly textLayerPool: ChildPool;
  readonly text: LR2PlayText;
  /** The graphs of a skin of beatoraja's dialect, once the chart is there. */
  readonly dialectCharts: LR2DialectCharts | undefined;
  /** What only a skin of beatoraja's dialect draws and moves; absent on an LR2 skin. */
  readonly dialect?: LR2DialectPlay | undefined;
}

/** Whether `op` holds this frame: op 0 always; op 999 is a `#CUSTOMOPTION` op like 900-998 (OpenLR2 `GetOptionFlag_dst`). */
function isOpActive(ctx: LR2PlayElementsContext, op: number): boolean {
  if (op === 0) return true;
  return ctx.lr2State?.ops.has(op) === true;
}

function evaluateOps(ctx: LR2PlayElementsContext, ops: ReadonlyArray<number>): boolean {
  for (const op of ops) {
    if (op > 0) {
      if (!isOpActive(ctx, op)) return false;
    } else if (isOpActive(ctx, -op)) {
      return false;
    }
  }
  return true;
}

/** Whether a destination shows this frame: its timer runs and its ops hold. */
export function isLR2DestinationVisible(ctx: LR2PlayElementsContext, destination: LR2DestinationRect): boolean {
  if (!ctx.timers.isActive(destination.timer)) return false;
  return evaluateOps(ctx, destination.ops);
}

/**
 * Where an element stands this frame, or `undefined` when it does not show: its timer, ops and rows (`#DST_*`), and on
 * a skin of beatoraja's dialect the `offsets` it names.
 */
export function evaluateLR2ElementDst(
  ctx: LR2PlayElementsContext,
  element: { destination: LR2DestinationRect; keyframes: LR2DestinationRect[] },
  offsets: LR2OffsetResolver | undefined = ctx.dialect?.offsetOf,
): LR2DestinationRect | undefined {
  if (!isLR2DestinationVisible(ctx, element.destination)) return undefined;
  const dst = evaluateElementDestination(element, ctx.timers.elapsedSince);
  return dst === undefined || offsets === undefined ? dst : applyLR2Offsets(element, dst, offsets);
}

/**
 * `#DST_NOTE`'s rect of the lane at LR2 lane index `laneIndex` on a stage of `stage` (the skin scaled to fit it,
 * centred), or `undefined` when the skin places no note there. 1P lanes are indices 0-9 and 2P lanes 10-19, so a DP
 * chart's 2P notes land on the 2P rects the skin authored. `y` is the top of the judgement-line bar; the judgement line
 * a note lands on is its bottom edge (`y + h`: y = 321 in the LR2 default 7-keys skin, where the keys begin). The lane
 * begins at the top of the stage, or on a skin of beatoraja's dialect under its lane cover.
 */
export function resolveLR2LaneRect(
  skin: LR2Skin,
  laneIndex: number,
  stage: PlayfieldStage,
): PlayfieldLaneRect | undefined {
  const lane = skin.laneRects[laneIndex];
  if (!lane) return undefined;
  const scale = Math.min(stage.width / skin.width, stage.height / skin.height);
  const skinX = (stage.width - skin.width * scale) / 2;
  const skinY = (stage.height - skin.height * scale) / 2;
  const judgeBottom = lane.y + Math.abs(lane.h);
  const laneTop = skin.dialect === 'beatoraja' ? resolveBeatorajaLaneTop(skin) : 0;
  return {
    x: skinX + lane.x * scale,
    w: Math.max(4, lane.w * scale),
    top: skinY + laneTop * scale,
    bottom: skinY + judgeBottom * scale,
  };
}

/**
 * The skin's cell for one part of a note on LR2 lane index `laneIndex`, or `undefined` for the playfield's own shape.
 * An invisible note is the 9-keys play skin's `notes.note[3]` (the Pop'n green wide note of LR2's POP layout). Animated
 * notes pick their cell from `divx * divy / cycle`; an LN cap whose image is still loading has no texture (the cap is
 * skipped), as a missing image leaves a tap note or mine to the playfield.
 */
export function resolveLR2NoteCell(
  ctx: LR2PlayElementsContext,
  kind: PlayfieldNoteKind,
  laneIndex: number,
  look?: PlayfieldLongNoteLook,
): PlayfieldCell | undefined {
  if (kind === 'invisible') {
    const greenNoteSrc = ctx.invisibleNoteSkin?.notes.note?.[3];
    const greenBaseTexture = greenNoteSrc ? ctx.textures.get(greenNoteSrc.imagePath) : undefined;
    if (!greenNoteSrc || !greenBaseTexture) return undefined;
    return cellOf(ctx, greenNoteSrc, greenBaseTexture);
  }
  if (kind === 'potion') {
    // KaleidBeat draws a potion with `#SRC_POTION`, else with the mine image inverted.
    const potionSrc = resolveNoteSource(ctx, 'potion', laneIndex);
    if (potionSrc) return cellOf(ctx, potionSrc, ctx.textures.get(potionSrc.imagePath));
    const mineSrc = resolveNoteSource(ctx, 'mine', laneIndex);
    if (!mineSrc) return undefined;
    const mineTexture = ctx.textures.get(mineSrc.imagePath);
    if (!mineTexture) return undefined;
    return cellOf(ctx, mineSrc, resolveInvertedTexture(mineTexture) ?? mineTexture);
  }
  const longNote = kind === 'lnstart' || kind === 'lnend' || kind === 'lnbody';
  const src =
    look !== undefined && longNote
      ? resolveLongNoteSource(ctx, kind, laneIndex, look)
      : resolveNoteSource(ctx, kind, laneIndex);
  if (!src) return undefined;
  const baseTexture = ctx.textures.get(src.imagePath);
  // A cap whose image is still loading has no texture; any other part is the playfield's to draw.
  if (!baseTexture) return kind === 'lnstart' || kind === 'lnend' ? cellOf(ctx, src, undefined) : undefined;
  // beatoraja keeps the body it was given for both states still until it is held.
  const isStill =
    ctx.dialect !== undefined &&
    look?.body === 'inactive' &&
    HELD_BODY_KINDS.some((body) => ctx.skin.notes[body]?.[laneIndex] === src);
  const cell = isStill ? cellOf(ctx, src, baseTexture, 0) : cellOf(ctx, src, baseTexture);
  // LR2 filters long notes only (`AddDrawingBuffer_LN` against `AddDrawingBuffer_PlayArea`), and beatoraja no notes.
  const lane = longNote && ctx.skin.dialect === 'lr2' ? ctx.skin.laneRects[laneIndex] : undefined;
  if (lane === undefined || cell.texture === undefined) return cell;
  return { ...cell, texture: filterLR2Texture(cell.texture, lane) };
}

/** The long-note bodies a skin gives for a held note, which an unheld one falls back on. */
const HELD_BODY_KINDS = ['lnbody', 'cnbody', 'hcnbody'] as const;

/**
 * {@link resolveLR2NoteCell} on a skin of beatoraja's dialect: a note takes the whole of its `#DST_NOTE`, moved and
 * grown by the offsets and the beat, and `isMissed` one on its way down only the beat. A plain long note has no picture
 * at its end, and the body of one nobody holds stands still on its first cell.
 */
export function resolveBeatorajaDialectNoteCell(
  ctx: LR2PlayElementsContext,
  kind: PlayfieldNoteKind,
  laneIndex: number,
  look?: PlayfieldLongNoteLook,
  isMissed = false,
): PlayfieldCell | undefined {
  const cell = resolveLR2NoteCell(ctx, kind, laneIndex, look);
  const box = kind === 'invisible' ? undefined : ctx.dialect?.noteBox(laneIndex, isMissed);
  if (cell === undefined || box === undefined) return cell;
  if (kind === 'lnend' && look?.family === 'ln') return { ...cell, texture: undefined };
  return { texture: cell.texture, ...box, ...(kind === 'lnbody' ? { headInset: box.height } : {}) };
}

/** The size a source reads its cells from while its image is still loading. */
const NO_TEXTURE_SIZE = { width: 0, height: 0 } as const;

function cellOf(
  ctx: LR2PlayElementsContext,
  src: LR2ImageRect,
  texture: Texture | undefined,
  elapsedMs = ctx.timers.elapsed(src.timer),
): PlayfieldCell {
  const cell = pickAnimatedCell(src, elapsedMs, texture ?? NO_TEXTURE_SIZE);
  return { texture: createCroppedTexture(texture, cell), width: cell.w, height: cell.h };
}

/**
 * The note SRC for a part on a lane. LR2's `#SRC_AUTO_*` are not an AUTO override: they draw only on the lanes the auto
 * scratch plays by itself (`isLR2AutoLane`), whatever options the skin has (its AUTOPLAY LANE only lays a cover over
 * the lane). Full AUTO (op 33) keeps the regular note, as on LR2. A lane without one of its own keeps its regular note
 * too, where LR2 draws none.
 */
function resolveNoteSource(
  ctx: LR2PlayElementsContext,
  kind: 'note' | 'lnstart' | 'lnend' | 'lnbody' | 'mine' | 'potion',
  laneIndex: number,
): LR2ImageRect | undefined {
  const autoSrc = kind === 'potion' ? undefined : resolveAutoNoteSource(ctx, kind, laneIndex);
  return autoSrc ?? ctx.skin.notes[kind]?.[laneIndex];
}

function resolveAutoNoteSource(
  ctx: LR2PlayElementsContext,
  kind: 'note' | 'lnstart' | 'lnend' | 'lnbody' | 'mine',
  laneIndex: number,
): LR2ImageRect | undefined {
  // beatoraja reads no `#SRC_AUTO_*`.
  if (ctx.skin.dialect === 'beatoraja' || !isLR2AutoLane(laneIndex, ctx.lr2State?.ops ?? NO_OPS)) return undefined;
  return ctx.skin.notes[('auto' + kind) as keyof LR2Skin['notes']]?.[laneIndex];
}

/**
 * A long-note part's SRC by the note's mode and body state (KaleidBeat's extension, {@link listLR2LongNoteSourceKinds}).
 * The auto scratch's `#SRC_AUTO_LN_*` come first, as they do over the LN images.
 */
function resolveLongNoteSource(
  ctx: LR2PlayElementsContext,
  kind: 'lnstart' | 'lnend' | 'lnbody',
  laneIndex: number,
  look: PlayfieldLongNoteLook,
): LR2ImageRect | undefined {
  const autoSrc = resolveAutoNoteSource(ctx, kind, laneIndex);
  if (autoSrc) return autoSrc;
  const part = kind === 'lnstart' ? 'start' : kind === 'lnend' ? 'end' : 'body';
  const kinds: readonly LR2NoteSourceKind[] = listLR2LongNoteSourceKinds(part, look.family, look.body);
  for (const sourceKind of kinds) {
    const src = ctx.skin.notes[sourceKind]?.[laneIndex];
    if (src) return src;
  }
  return undefined;
}

const NO_OPS: ReadonlySet<number> = new Set<number>();

/**
 * The skin's `#DST_LINE` measure lines (the LR2 default 7-keys skin's 1-px white strip at y = 320), each to repeat at
 * every measure: SP charts have `index` 0, DP charts add `index` 1 for the 2P strip. `undefined` when the skin has none
 * whose image loaded, so the playfield draws its own.
 */
export function resolveLR2MeasureLines(ctx: LR2PlayElementsContext): readonly PlayfieldMeasureLine[] | undefined {
  const skinLines = ctx.skin.measureLines.filter((entry) => ctx.textures.has(entry.source.imagePath));
  if (skinLines.length === 0) return undefined;
  return skinLines.map((line) => resolveScrolledLine(ctx, line)).filter((line) => line !== undefined);
}

/**
 * A line of the skin (`#SRC_LINE` / `#DST_LINE`) as it scrolls over its side's lanes, or `undefined` while it does not
 * show.
 */
export function resolveScrolledLine(
  ctx: LR2PlayElementsContext,
  line: Pick<LR2MeasureLineElement, 'index' | 'source' | 'destination' | 'keyframes'>,
): PlayfieldMeasureLine | undefined {
  const baseTexture = ctx.textures.get(line.source.imagePath);
  // The lanes it scrolls over have moved with LIFT already.
  const lineDst = evaluateLR2ElementDst(ctx, line, ctx.dialect?.laneOffsetOf);
  if (!baseTexture || !lineDst) return undefined;
  const cell = pickAnimatedCell(line.source, ctx.timers.elapsed(line.source.timer), baseTexture);
  const cropped = createCroppedTexture(baseTexture, cell);
  if (!cropped) return undefined;
  const lane = ctx.skin.laneRects.slice(line.index * 10, line.index * 10 + 10).find(Boolean);
  const timingY = lane ? lane.y + Math.abs(lane.h) : lineDst.y + Math.abs(lineDst.h);
  // LR2 draws a line as it does the notes: opaque and blended over the lanes, whatever its `#DST_LINE` says.
  const style = ctx.skin.dialect === 'lr2' ? { ...lineDst, alpha: 1, blend: 1 } : lineDst;
  return {
    cell: {
      // LR2 leaves the line unfiltered, as it does the notes.
      texture: ctx.skin.dialect === 'lr2' ? cropped : filterLR2Texture(cropped, lineDst),
      width: cell.w,
      height: cell.h,
    },
    x: lineDst.x,
    width: lineDst.w,
    height: Math.max(1, Math.abs(lineDst.h)),
    // DST_LINE and DST_NOTE specify their own top edges; both scroll from the note's bottom edge.
    yOffset: lineDst.y - timingY,
    applyToSprite: (sprite) => applyDestinationToSprite(sprite, style),
  };
}

/**
 * Every `#DST_BGA` rect whose ops hold this frame. SP skins author op 30 (BGA NORMAL) and op 31 (BGA EXTEND), one at a
 * time; DP skins (`14keys/14_LR0.csv`) author a big op-31 square and two op-30 panels stacked on the right, all drawn.
 * A `#NOBGA` skin shows none.
 */
export function collectLR2BGATargets(ctx: LR2PlayElementsContext, out: PlayfieldBGATarget[]): void {
  if (ctx.skin.noBGA) return;
  for (const entry of ctx.skin.bgas) {
    const dst = evaluateLR2ElementDst(ctx, entry);
    if (!dst) continue;
    const { x, y, w, h } = normalizeRect(dst);
    out.push({
      x,
      y,
      w,
      h,
      noBase: entry.noBase,
      noLayer: entry.noLayer,
      noPoor: entry.noPoor,
      smooth: dst.filter !== 0,
      applyToSprite: (sprite) => applyDestinationToSprite(sprite, dst),
    });
  }
}

/**
 * The rects of the texts, numbers and bar graphs the skin shows this frame, in skin pixels. The chart's text keeps clear
 * of those over the BGA. A number takes its whole field and a text its longest width, so the rects do not depend on the
 * values.
 */
export function collectLR2BGAReadouts(ctx: LR2PlayElementsContext): { x: number; y: number; w: number; h: number }[] {
  const { skin, lr2State } = ctx;
  const rects: { x: number; y: number; w: number; h: number }[] = [];
  const add = (element: Parameters<typeof evaluateLR2ElementDst>[1], cells = 1, anchor = 0) => {
    const dst = evaluateLR2ElementDst(ctx, element);
    // A title shown while the chart loads fades out and stays, transparent.
    if (!dst || !(dst.alpha > 0)) return;
    const { x, y, w, h } = normalizeRect(dst);
    rects.push({ x: x - w * anchor, y, w: w * cells, h });
  };
  for (const number of skin.numbers) {
    if (lr2State?.number(number.source.num) !== undefined) add(number, Math.max(1, number.source.padding));
  }
  for (const bargraph of skin.bargraphs) add(bargraph);
  for (const text of skin.texts) {
    if (lr2State?.text(text.st)) add(text, 1, text.alignment === 'center' ? 0.5 : text.alignment === 'right' ? 1 : 0);
  }
  return rects;
}

/** One element of the skin with the function that draws it into a slice. */
interface LR2PlayDrawEntry {
  readonly order: number;
  readonly draw: (ctx: LR2PlayElementsContext, slice: LR2DrawSlice) => void;
}

const DRAW_LISTS = new WeakMap<LR2Skin, readonly LR2PlayDrawEntry[]>();

/** The skin's elements in the order it declares them, whatever their kind, listed once per skin. */
function drawListOf(skin: LR2Skin): readonly LR2PlayDrawEntry[] {
  let list = DRAW_LISTS.get(skin);
  if (list === undefined) {
    list = createDrawList(skin);
    DRAW_LISTS.set(skin, list);
  }
  return list;
}

function createDrawList(skin: LR2Skin): LR2PlayDrawEntry[] {
  const entries: LR2PlayDrawEntry[] = [];
  const add = <T extends { readonly declarationOrder: number }>(
    elements: readonly T[],
    draw: (ctx: LR2PlayElementsContext, slice: LR2DrawSlice, element: T) => void,
  ): void => {
    for (const element of elements) {
      entries.push({ order: element.declarationOrder, draw: (ctx, slice) => draw(ctx, slice, element) });
    }
  };
  add(skin.images, drawImage);
  add(skin.buttons, drawButton);
  add(skin.judgeLines, drawJudgeLine);
  add(skin.numbers, drawNumber);
  add(skin.grooveGauges, drawGrooveGauge);
  add(skin.bargraphs, drawBarGraph);
  add(skin.sliders, drawSlider);
  add(skin.texts, drawText);
  add(skin.beatorajaCharts ?? [], drawDialectChart);
  add(skin.dialectElements?.imageSets ?? [], drawImageSet);
  add(skin.dialectElements?.covers ?? [], (ctx, slice, cover) => ctx.dialect?.drawCover(ctx, slice, cover));
  add(skin.dialectElements?.characters ?? [], (ctx, slice, element) => ctx.dialect?.drawCharacter(ctx, slice, element));
  const regions = { '1P': skin.judges, '2P': skin.judges2P, '3P': skin.judges3P ?? {} };
  for (const [side, judges] of Object.entries(regions) as [LR2JudgeRegion, LR2JudgeElements][]) {
    for (const [kind, judge] of Object.entries(judges) as [keyof LR2JudgeElements, LR2JudgeElement][]) {
      const comboOf = (comboKind: string) =>
        skin.nowCombos.find((element) => element.side === side && element.kind === comboKind);
      const nowCombo = comboOf(kind) ?? (kind === 'maxPerfect' ? comboOf('perfect') : undefined);
      add([judge], (ctx, slice) => drawJudgePlate(ctx, slice, side, kind, judge, nowCombo));
      if (nowCombo) add([nowCombo], (ctx, slice) => drawNowCombo(ctx, slice, side, kind, judge, nowCombo));
    }
    const orders = Object.values(judges).map((judge) => judge.declarationOrder);
    if (skin.dialect === 'beatoraja' && orders.length > 0) {
      const order = Math.min(...orders);
      entries.push({ order, draw: (ctx, slice) => ctx.dialect?.drawJudgeDetail(ctx, slice, side) });
    }
  }
  return entries.sort((a, b) => a.order - b.order);
}

/**
 * Draws the skin for this frame, scaled to fit a stage of `width` x `height`, and puts the BGA layer on the same
 * transform. An element the skin declares before the BGA it shows goes under it, one it declares before its lanes
 * (`#DST_NOTE`) between the BGA and the notes, and the others over the notes.
 */
export function drawLR2PlaySkin(ctx: LR2PlayElementsContext, width: number, height: number): void {
  const { skin } = ctx;
  const scale = Math.min(width / skin.width, height / skin.height);
  const x = (width - skin.width * scale) / 2;
  const y = (height - skin.height * scale) / 2;
  for (const layer of [ctx.backLayer, ctx.bgaLayer, ctx.skinLayer, ctx.overlayLayer]) {
    layer.scale.set(scale);
    layer.position.set(x, y);
  }
  const bga = skin.noBGA ? undefined : skin.bgas.find((entry) => isLR2DestinationVisible(ctx, entry.destination));
  const bgaOrder = bga?.declarationOrder ?? Number.NEGATIVE_INFINITY;
  const noteOrder = skin.noteDeclarationOrder ?? Number.POSITIVE_INFINITY;
  const slices = [ctx.backSlice, ctx.skinSlice, ctx.overlaySlice];
  for (const slice of slices) slice.begin();
  for (const { order, draw } of drawListOf(skin)) {
    draw(ctx, order < bgaOrder ? ctx.backSlice : order < noteOrder ? ctx.skinSlice : ctx.overlaySlice);
  }
  for (const slice of slices) slice.end();
}

/** LR2's SILENT automatic judge timing, a chart's HIDJUDGE (#931) and the player's own switch draw no judgment or combo. */
export function hidesLR2Judge(ctx: Pick<LR2PlayElementsContext, 'options' | 'play' | 'playOptions'>): boolean {
  return (
    ctx.options.judgeTimingAutoAdjust === 'LR2-SILENT' ||
    ctx.play.engineFrame?.chartOptions?.crazyJudge === 'HIDJUDGE' ||
    ctx.playOptions?.judgeDisplay === 'OFF'
  );
}

/**
 * The late text pass, after the bombs: the judgement as text when the skin draws none for it, where LR2's
 * `#DST_NOWJUDGE_1P,...,73,230,...` parks the judge graphic (91 px above the judgement line).
 */
export function drawLR2FallbackJudge(ctx: LR2PlayElementsContext, seconds: number): void {
  const play = ctx.play;
  if (hidesLR2Judge(ctx)) return;
  if (!play.lastJudge || seconds > play.lastJudgeUntil || hasSkinnedJudge(ctx.skin, play.lastJudge)) return;
  const style = ctx.text.fallbackJudgeStyle();
  const judge = ctx.textLayerPool.acquireText(play.lastJudge, style);
  if (judge.style !== style) judge.style = style;
  judge.text = play.lastJudge;
  judge.label = `fallback-judge[${play.lastJudge}]`;
  judge.anchor.set(0.5);
  judge.position.set(PLAYFIELD.x + PLAYFIELD.w / 2, 230);
}

/** Whether the skin draws `judge` on either side. */
function hasSkinnedJudge(skin: LR2Skin, judge: string): boolean {
  const kind = resolveJudgeSkinKind(judge);
  return kind !== undefined && (skin.judges[kind] ?? skin.judges2P[kind]) !== undefined;
}

/** The texture key of KaleidBeat's `#LOADINGFILE` in an LR2 play view. */
export const LR2_LOADING_FILE_KEY = `${LR2_SPECIAL_GRAPHIC.STAGEFILE}:loading`;
/** The texture key of KaleidBeat's `#READYFILE` in an LR2 play view. */
export const LR2_READY_FILE_KEY = `${LR2_SPECIAL_GRAPHIC.STAGEFILE}:ready`;

/**
 * The texture an image's `path` draws with: the stage file's place takes the chart's load-screen image for the phase
 * (op 80 while the play loads), when the chart has one.
 */
function resolveLR2ImageTextureKey(ctx: LR2PlayElementsContext, path: string): string {
  if (path !== LR2_SPECIAL_GRAPHIC.STAGEFILE) return path;
  const textures = ctx.textures;
  return (
    resolveLoadScreenImage(
      {
        stageFile: path,
        ...(textures.has(LR2_LOADING_FILE_KEY) ? { loadingFile: LR2_LOADING_FILE_KEY } : {}),
        ...(textures.has(LR2_READY_FILE_KEY) ? { readyFile: LR2_READY_FILE_KEY } : {}),
      },
      isOpActive(ctx, LR2_OP.LOADING) ? 'loading' : 'ready',
    ) ?? path
  );
}

/** One `#SRC_IMAGE` + `#DST_IMAGE` element. */
function drawImage(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, image: LR2ImageElement): void {
  const path = image.source.imagePath;
  const baseTexture = ctx.textures.get(resolveLR2ImageTextureKey(ctx, path));
  const dst = evaluateLR2ElementDst(ctx, image);
  if (!baseTexture || !dst) return;
  const sprite = drawCell(slice, dst, dst, cellTexture(ctx, image, baseTexture));
  if (!sprite) return;
  sprite.label = drawLabel(image, 'image', path);
  // op4 = 1 / 2 mark the 1P / 2P scratch turntable: the sprite spins about its centre with the turntable's angle.
  if (dst.op4 === 1 || dst.op4 === 2) {
    const { x, y, w, h } = normalizeRect(dst);
    sprite.anchor.set(0.5, 0.5);
    sprite.position.set(x + w / 2, y + h / 2);
    sprite.rotation = ctx.turntable.angleOf(dst.op4 === 1 ? '1' : '2');
  }
  // A key beam (100-119) or long-note hold (70-89) fading out after its release tapers to nothing.
  const fadeAlpha = ctx.timers.releaseFadeAlpha(image.destination.timer);
  if (fadeAlpha !== undefined) sprite.alpha = fadeAlpha;
}

/** A `#SRC_IMAGESET`: the picture its value picks. */
function drawImageSet(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, imageSet: LR2ImageSetElement): void {
  const source = pickLR2ImageSetSource(imageSet, ctx.lr2State?.button(imageSet.ref));
  const texture = source && ctx.textures.get(source.imagePath);
  const dst = texture && evaluateLR2ElementDst(ctx, imageSet);
  if (!dst) return;
  const cell = pickAnimatedCell(source, ctx.timers.elapsed(source.timer), texture);
  const sprite = drawCell(slice, dst, dst, resolveLR2CellTexture(source.imagePath, texture, cell));
  if (!sprite) return;
  sprite.label = drawLabel(imageSet, 'imageset', imageSet.ref);
  const fadeAlpha = ctx.timers.releaseFadeAlpha(imageSet.destination.timer);
  if (fadeAlpha !== undefined) sprite.alpha = fadeAlpha;
}

/** The current cell of an element whose picture is `texture`. */
function cellTexture(
  ctx: LR2PlayElementsContext,
  element: Parameters<typeof resolveSourceElapsed>[0] & { readonly source: LR2ImageRect },
  texture: Texture,
): Texture | undefined {
  const elapsed = resolveSourceElapsed(element, ctx.timers.elapsedSince);
  return resolveLR2CellTexture(element.source.imagePath, texture, pickAnimatedCell(element.source, elapsed, texture));
}

/** Draws `texture` over `rect` with the colour, blend and angle of `dst`; a rect without a width or height is nothing. */
function drawCell(
  slice: LR2DrawSlice,
  rect: { x: number; y: number; w: number; h: number },
  dst: LR2DestinationRect,
  texture: Texture | undefined,
): ReturnType<LR2DrawSlice['acquireSprite']> | undefined {
  const { x, y, w, h } = normalizeRect(rect);
  if (!texture || w === 0 || h === 0) return undefined;
  const sprite = slice.acquireSprite();
  sprite.texture = filterLR2Texture(texture, dst);
  sprite.position.set(x, y);
  sprite.width = w;
  sprite.height = h;
  applyDestinationToSprite(sprite, dst);
  return sprite;
}

/** A `#SRC_BUTTON` on the cell of the option it shows, the last one for a value past its cells. */
function drawButton(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, button: LR2ButtonElement): void {
  const { source } = button;
  const texture = ctx.textures.get(source.imagePath);
  const dst = evaluateLR2ElementDst(ctx, button);
  if (!texture || !dst) return;
  const value = ctx.lr2State?.button(button.type) ?? 0;
  const index = resolveLR2ButtonCell(button, value, ctx.timers.elapsedSince(source.timer));
  const cell = resolveLR2CellTexture(source.imagePath, texture, resolveSourceCell(source, index, texture));
  const sprite = drawCell(slice, dst, dst, cell);
  if (sprite) sprite.label = drawLabel(button, 'button', button.type);
}

/** The `#DST_JUDGELINE` bar; its source cell carries the colour. A DP skin has one per side. */
function drawJudgeLine(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, judgeLine: LR2JudgeLineElement): void {
  const baseTexture = ctx.textures.get(judgeLine.source.imagePath);
  const dst = evaluateLR2ElementDst(ctx, judgeLine);
  if (!baseTexture || !dst) return;
  // LR2 leaves the bar unfiltered, as it does the notes.
  const look = ctx.skin.dialect === 'lr2' ? { ...dst, filter: 0 } : dst;
  const sprite = drawCell(slice, dst, look, cellTexture(ctx, judgeLine, baseTexture));
  if (sprite) sprite.label = drawLabel(judgeLine, 'judgeline', judgeLine.index);
}

/** A `#SRC_NUMBER`; in an expert or grade course the combo numbers count the whole course. */
function drawNumber(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, number: LR2NumberElement): void {
  const value = ctx.lr2State?.number(number.source.num);
  if (value === undefined) return;
  const dst = evaluateLR2ElementDst(ctx, number);
  if (dst) renderNumberElement(slice, number, value, dst, spriteOptions(ctx));
}

/** One side's groove gauge: the 2P gauge (index 1) is a two-player BATTLE's 2P player's, so only one draws it. */
function drawGrooveGauge(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, gauge: LR2GrooveGaugeElement): void {
  // beatoraja's 2P gauge shows the 1P player's outside a two-player play; LR2's shows nothing.
  const gaugeState =
    gauge.index === 0
      ? ctx.play.gaugeState
      : (ctx.play.secondPlayer?.gauge ?? (gauge.beatoraja === undefined ? undefined : ctx.play.gaugeState));
  if (gauge.index > 1 || gaugeState === undefined) return;
  const dst = evaluateLR2ElementDst(ctx, gauge);
  if (!dst) return;
  if (gauge.beatoraja !== undefined) {
    const state = resolveBeatorajaGaugeState(gaugeState);
    if (state === undefined) return;
    renderBeatorajaGaugeElement(slice, gauge, gauge.beatoraja, state, ctx.textures, dst, {
      elapsedMs: ctx.timers.elapsed(gauge.source.timer),
      clockMs: ctx.play.playClock(),
    });
    return;
  }
  renderGrooveGaugeElement(slice, gauge, gaugeState.current, ctx.textures, dst, {
    // Survival gauges (HARD / DEATH) and a course's have no 80 % clear border in LR2: the whole bar is red.
    survivalGauge: gaugeState.survival === true || ctx.courseKind !== undefined,
    flicker: resolveLR2GaugeFlicker(ctx.play.playClock()),
    elapsedMs: ctx.timers.elapsed(gauge.source.timer),
  });
}

/** A `#DST_TEXT`: its string from the LR2 state. */
function drawText(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, text: LR2TextElement): void {
  const value = ctx.lr2State?.text(text.st);
  if (!value) return;
  const dst = evaluateLR2ElementDst(ctx, text);
  if (dst) ctx.text.draw(slice, text, value, dst);
}

/** A `#SRC_BARGRAPH` filled to its value (0..1) from the LR2 state. */
function drawDialectChart(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, chart: LR2BeatorajaChartElement): void {
  const dst = ctx.dialectCharts !== undefined ? evaluateLR2ElementDst(ctx, chart) : undefined;
  if (dst === undefined) return;
  const clock = { nowMs: ctx.timers.elapsed(LR2_TIMER.SCENE_START), playing: ctx.timers.isActive(LR2_TIMER.PLAY) };
  const node = ctx.dialectCharts?.draw(chart, dst, clock);
  if (node !== undefined) slice.addNode(node);
}

function drawBarGraph(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, bargraph: LR2BarGraphElement): void {
  const baseTexture = ctx.textures.get(bargraph.source.imagePath);
  const dst = evaluateLR2ElementDst(ctx, bargraph);
  const rate = resolveLR2RateValue(
    bargraph,
    (num) => ctx.lr2State?.number(num),
    (type) => ctx.lr2State?.bargraph(type) ?? 0,
  );
  const bar = dst && rate !== undefined && resolveLR2BargraphRect(bargraph, dst, rate);
  if (!baseTexture || !bar) return;
  const cell = pickAnimatedCell(bargraph.source, ctx.timers.elapsed(bargraph.source.timer), baseTexture);
  const sprite = drawCell(slice, bar, dst, resolveLR2CellTexture(bargraph.source.imagePath, baseTexture, cell));
  if (sprite) sprite.label = drawLabel(bargraph, 'bargraph', bargraph.type);
}

/** A `#SRC_SLIDER`: its knob moved along its `range` by its value (0..1) from the LR2 state. */
function drawSlider(ctx: LR2PlayElementsContext, slice: LR2DrawSlice, slider: LR2SliderElement): void {
  // LR2 draws no slider without a range; beatoraja leaves its knob where it stands.
  if (slider.range < 1 && ctx.skin.dialect === undefined) return;
  const baseTexture = ctx.textures.get(slider.source.imagePath);
  const dst = evaluateLR2ElementDst(ctx, slider);
  const rate = resolveLR2RateValue(
    slider,
    (num) => ctx.lr2State?.number(num),
    (type) => ctx.lr2State?.slider(type) ?? 0,
  );
  if (!baseTexture || !dst || rate === undefined) return;
  const shift = resolveLR2SliderShift(slider, rate);
  const knob = { x: dst.x + shift.x, y: dst.y + shift.y, w: dst.w, h: dst.h };
  const sprite = drawCell(slice, knob, dst, cellTexture(ctx, slider, baseTexture));
  if (sprite) sprite.label = drawLabel(slider, 'slider', slider.type);
}

/**
 * How far one side's plate and combo of judgment `kind` move, with the combo shown, or `undefined` while that side's
 * last judgment is another one. Each side reads its own judgment and combo as of its last hit, so a DP play's sides
 * tick independently.
 */
function resolveJudgeLayout(
  ctx: LR2PlayElementsContext,
  side: LR2JudgeRegion,
  kind: keyof LR2JudgeElements,
  judge: LR2JudgeElement,
  nowCombo: LR2NowComboElement | undefined,
): { plate: number; comboShift: number; combo: number } | undefined {
  const state = ctx.judgeStateOf(side);
  if (state === undefined || shownJudgeKind(ctx, side, state) !== kind || hidesLR2Judge(ctx)) return undefined;
  // During an expert or grade course LR2 shows the course combo here, as numbers 104 / 105 do. No combo stands by a POOR
  // or BAD: LR2's skins have no `#SRC_NOWCOMBO` for them either.
  const combo = nowCombo ? resolveLR2JudgeCombo(state.combo, state.courseCombo, ctx.courseKind) : 0;
  const digits = nowCombo && evaluateElementDestination(nowCombo, () => ctx.timers.elapsed(judge.destination.timer));
  const digitWidth = digits?.w ?? 0;
  const layout =
    nowCombo?.source.beatorajaDigits === undefined
      ? layoutLR2Judge(combo, digitWidth, judge.noShift)
      : layoutBeatorajaJudge(
          combo,
          digitWidth,
          nowCombo.source.beatorajaDigits,
          nowCombo.source.alignment,
          judge.noShift,
        );
  return { plate: layout.plate, comboShift: layout.combo, combo };
}

/** The plate a place shows for its last judgment: a skin may have one of its own for a PERFECT at a full gauge. */
function shownJudgeKind(
  ctx: LR2PlayElementsContext,
  side: LR2JudgeRegion,
  state: LR2JudgeRegionState,
): keyof LR2JudgeElements | undefined {
  const kind = resolveJudgeSkinKind(state.judge, state.emptyPoor);
  if (kind !== 'perfect') return kind;
  const { judges, judges2P, judges3P } = ctx.skin;
  const plates = side === '1P' ? judges : side === '2P' ? judges2P : judges3P;
  if (plates?.maxPerfect === undefined) return kind;
  const gauge = (side === '2P' ? ctx.play.secondPlayer?.gauge : undefined) ?? ctx.play.gaugeState;
  return gauge.current >= gauge.max ? 'maxPerfect' : kind;
}

/** One side's `#DST_NOWJUDGE` plate for judgment `kind`. It animates on its side's judge timer (46 / 47). */
function drawJudgePlate(
  ctx: LR2PlayElementsContext,
  slice: LR2DrawSlice,
  side: LR2JudgeRegion,
  kind: keyof LR2JudgeElements,
  judge: LR2JudgeElement,
  nowCombo: LR2NowComboElement | undefined,
): void {
  const layout = resolveJudgeLayout(ctx, side, kind, judge, nowCombo);
  const baseTexture = ctx.textures.get(judge.source.imagePath);
  const dst = layout && evaluateLR2ElementDst(ctx, judge);
  if (!baseTexture || !dst) return;
  const plate = { x: dst.x + layout.plate, y: dst.y, w: dst.w, h: dst.h };
  const sprite = drawCell(slice, plate, dst, cellTexture(ctx, judge, baseTexture));
  if (sprite) sprite.label = `nowjudge[side=${side},kind=${kind}]`;
}

/** The combo beside one side's plate: a number whose destination counts from the plate's. */
function drawNowCombo(
  ctx: LR2PlayElementsContext,
  slice: LR2DrawSlice,
  side: LR2JudgeRegion,
  kind: keyof LR2JudgeElements,
  judge: LR2JudgeElement,
  nowCombo: LR2NowComboElement,
): void {
  const layout = resolveJudgeLayout(ctx, side, kind, judge, nowCombo);
  if (!layout || layout.combo <= 0) return;
  const offsets = ctx.dialect?.offsetOf;
  const row = evaluateElementDestination(judge, ctx.timers.elapsedSince);
  const plate = row && offsets !== undefined ? applyLR2Offsets(judge, row, offsets) : row;
  // The combo stands from its plate, which has moved by the offsets: they only change its size.
  const comboRow =
    plate && isLR2DestinationVisible(ctx, nowCombo.destination)
      ? evaluateElementDestination(nowCombo, ctx.timers.elapsedSince)
      : undefined;
  const dst = comboRow && offsets !== undefined ? resizeByLR2Offsets(nowCombo, comboRow, offsets) : comboRow;
  if (!plate || !dst) return;
  const shift = { x: plate.x + layout.comboShift, y: plate.y };
  renderNumberElement(slice, nowCombo, layout.combo, dst, spriteOptions(ctx), shift);
}

function spriteOptions(ctx: LR2PlayElementsContext): Parameters<typeof renderNumberElement>[4] {
  return { textures: ctx.textures, elapsedSinceTimer: ctx.timers.elapsedSince };
}
