import { LR2_GR } from '../ids/graphics.ts';
import { LR2_SPECIAL_GRAPHIC, type LR2SpecialGraphic } from '../special-graphic.ts';
import {
  resolveBeatorajaComboAlignment,
  resolveBeatorajaDigits,
  resolveBeatorajaGauge,
  type BeatorajaDigitUse,
} from './beatoraja-dialect.ts';
import type {
  DigitsSourceEntry,
  IndexedSlot,
  ParseContext,
  PerJudgeRegion,
  PerSide,
  SourceRect,
} from './parse-context.ts';
import type {
  LR2BarGraphElement,
  LR2BeatorajaChartElement,
  LR2BeatorajaDigits,
  LR2BGAElement,
  LR2ButtonElement,
  LR2DestinationRect,
  LR2GaugeChartElement,
  LR2GrooveGaugeElement,
  LR2ImageElement,
  LR2ImageRect,
  LR2JudgeElements,
  LR2JudgeLineElement,
  LR2MeasureLineElement,
  LR2MouseCursorElement,
  LR2NowComboElement,
  LR2NowComboKind,
  LR2NumberAlignment,
  LR2NumberElement,
  LR2OnMouseElement,
  LR2ReadmeElement,
  LR2ScoreChartElement,
  LR2SliderElement,
  LR2TextElement,
} from './types.ts';

// LR2 NOWJUDGE index mapping (per the LR2skin spec): 0 = early POOR (empty-press / kara-poor), 1 = POOR
// (miss / minogashi-poor), 2 = BAD, 3 = GOOD, 4 = GREAT, 5 = PERFECT (= JUST GREAT).
// beatoraja's dialect adds 6, the PERFECT of a full gauge.
const NOW_JUDGE_KINDS: readonly (keyof LR2JudgeElements)[] = [
  'emptyPoor',
  'poor',
  'bad',
  'good',
  'great',
  'perfect',
  'maxPerfect',
];
// LR2 NOWCOMBO index mapping. BAD or worse breaks the combo, so only GOOD/GREAT/PERFECT have meaningful entries.
const NOW_COMBO_KINDS: readonly (LR2NowComboKind | undefined)[] = [
  undefined,
  undefined,
  undefined,
  'good',
  'great',
  'perfect',
  'maxPerfect',
];

const SIDES: readonly (keyof PerSide<unknown>)[] = ['1P', '2P'];
const JUDGE_REGIONS: readonly (keyof PerJudgeRegion<unknown>)[] = ['1P', '2P', '3P'];

/** What LR2 has no index or command for shows on a skin of beatoraja's dialect alone. */
function isJudgePlaceShown(context: ParseContext, region: keyof PerJudgeRegion<unknown>, kind: string): boolean {
  return context.dialect === 'beatoraja' || (region !== '3P' && kind !== 'maxPerfect');
}

/**
 * The path of the picture at `gr`, or `undefined` when the skin has none there. LR2 reserves a few special gr indices
 * for textures that are resolved at runtime instead of from `#IMAGE` declarations: 100 = STAGEFILE, 101 = BACKBMP,
 * 102 = BANNER, 105 = skin-select thumbnail, 110 = solid black, 111 = solid white. They get a sentinel path so the
 * renderer can swap in the appropriate texture without needing to pre-register them in the `#IMAGE` table.
 */
export function resolveImagePath(context: ParseContext, gr: number): string | undefined {
  return specialGraphicPath(gr) ?? (context.imagePaths[gr] || undefined);
}

function specialGraphicPath(gr: number): LR2SpecialGraphic | undefined {
  switch (gr) {
    case LR2_GR.STAGEFILE:
      return LR2_SPECIAL_GRAPHIC.STAGEFILE;
    case LR2_GR.BACKBMP:
      return LR2_SPECIAL_GRAPHIC.BACKBMP;
    case LR2_GR.BANNER:
      return LR2_SPECIAL_GRAPHIC.BANNER;
    case LR2_GR.SKIN_THUMBNAIL:
      return LR2_SPECIAL_GRAPHIC.SKIN_THUMBNAIL;
    case LR2_GR.BLACK:
      return LR2_SPECIAL_GRAPHIC.BLACK;
    case LR2_GR.WHITE:
      return LR2_SPECIAL_GRAPHIC.WHITE;
    default:
      return undefined;
  }
}

export interface ElementPlacement {
  /** The final (latest-`time`) keyframe, used for visibility checks and as the fallback for static elements. */
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
  declarationOrder: number;
}

/** An element's destination chain, or `undefined` for a source without one, which LR2 never draws. */
export function placementOf(
  context: ParseContext,
  group: readonly LR2DestinationRect[] | undefined,
): ElementPlacement | undefined {
  const destination = group?.at(-1);
  if (group === undefined || destination === undefined) {
    return undefined;
  }
  return { destination, keyframes: [...group], declarationOrder: context.destinationOrders.get(group) ?? 0 };
}

/** A source with its picture, or `undefined` when the skin declares no picture at its `gr`. */
export function imageRectOf(context: ParseContext, source: SourceRect): LR2ImageRect | undefined {
  const imagePath = resolveImagePath(context, source.gr);
  return imagePath === undefined ? undefined : withPath(source, imagePath);
}

/** Written out rather than spread: a large skin makes thousands, and leaving `gr` out of a spread is slow. */
function withPath({ x, y, w, h, divx, divy, cycle, timer }: SourceRect, imagePath: string): LR2ImageRect {
  return { x, y, w, h, divx, divy, cycle, timer, imagePath };
}

/** Joins each source of a paired list with its destination chain and picture; an incomplete one is dropped. */
function pairElements<Entry extends { source: SourceRect }, Element>(
  context: ParseContext,
  entries: readonly Entry[],
  groups: readonly (readonly LR2DestinationRect[])[],
  build: (entry: Entry, source: LR2ImageRect, placement: ElementPlacement) => Element,
): Element[] {
  const elements: Element[] = [];
  for (const [index, entry] of entries.entries()) {
    const placement = placementOf(context, groups[index]);
    const source = placement ? imageRectOf(context, entry.source) : undefined;
    if (placement && source) elements.push(build(entry, source, placement));
  }
  return elements;
}

/** The same for the slots of an indexed command. */
export function slotElements<Entry, Element>(
  context: ParseContext,
  slots: readonly (IndexedSlot<Entry> | undefined)[],
  sourceOf: (entry: Entry) => SourceRect,
  build: (entry: Entry, source: LR2ImageRect, placement: ElementPlacement, index: number) => Element | undefined,
): Element[] {
  const elements: Element[] = [];
  // Slots are sparse, so walk the indices rather than the array's own entries.
  for (let index = 0; index < slots.length; index += 1) {
    const slot = slots[index];
    const placement = placementOf(context, slot?.destinations);
    if (slot?.source === undefined || placement === undefined) {
      continue;
    }
    const source = imageRectOf(context, sourceOf(slot.source));
    const element = source ? build(slot.source, source, placement, index) : undefined;
    if (element !== undefined) {
      elements.push(element);
    }
  }
  return elements;
}

export function createImageElements(context: ParseContext): LR2ImageElement[] {
  return pairElements(
    context,
    context.imageSources.map((source) => ({ source })),
    context.imageDstGroups,
    (_entry, source, placement) => ({ source, ...placement }),
  );
}

export function createNumberElements(context: ParseContext): LR2NumberElement[] {
  return pairElements(context, context.numberSources, context.numberDstGroups, (entry, source, placement) => ({
    source: { ...source, num: entry.num, ...digitsOf(context, 'number', entry) },
    ...placement,
  }));
}

/** How a digit sheet is laid out: its alignment and digit count, and beatoraja's own layout on a skin of its dialect. */
export function digitsOf(
  context: ParseContext,
  use: BeatorajaDigitUse,
  entry: DigitsSourceEntry,
): { alignment: LR2NumberAlignment; padding: number; beatorajaDigits?: LR2BeatorajaDigits } {
  const { alignment, padding } = entry;
  const digits =
    context.dialect === 'beatoraja'
      ? resolveBeatorajaDigits(use, entry.source, padding, entry.beatorajaColumns)
      : undefined;
  if (digits === undefined) return { alignment, padding };
  return {
    alignment: use === 'combo' ? resolveBeatorajaComboAlignment(alignment) : alignment,
    padding,
    beatorajaDigits: digits,
  };
}

export function createNowComboElements(context: ParseContext): LR2NowComboElement[] {
  return JUDGE_REGIONS.flatMap((side) =>
    slotElements(
      context,
      context.nowCombos[side],
      (entry) => entry.source,
      (entry, source, placement, index) => {
        const kind = NOW_COMBO_KINDS[index];
        return kind === undefined || !isJudgePlaceShown(context, side, kind)
          ? undefined
          : { source: { ...source, ...digitsOf(context, 'combo', entry) }, ...placement, kind, side };
      },
    ),
  );
}

export function createJudgeLineElements(context: ParseContext): LR2JudgeLineElement[] {
  return slotElements(
    context,
    context.judgeLines,
    (source) => source,
    (_entry, source, placement, index) => ({ source, ...placement, index }),
  );
}

export function createMeasureLineElements(context: ParseContext): LR2MeasureLineElement[] {
  return slotElements(
    context,
    context.measureLines,
    (source) => source,
    (_entry, source, placement, index) => ({ source, ...placement, index }),
  );
}

export function createBGAElements(context: ParseContext): LR2BGAElement[] {
  return context.bgaSources.flatMap((entry, index) => {
    const placement = placementOf(context, context.bgaDstGroups[index]);
    return placement ? [{ ...placement, ...entry }] : [];
  });
}

export function createGrooveGaugeElements(context: ParseContext, nineKeys: boolean): LR2GrooveGaugeElement[] {
  if (context.dialect === 'beatoraja') return createBeatorajaGaugeElements(context, nineKeys);
  return slotElements(
    context,
    context.grooveGauges,
    (entry) => entry.source,
    (entry, source, placement, index) => ({
      source,
      ...placement,
      index,
      addX: entry.addX,
      addY: entry.addY,
    }),
  );
}

export function createTextElements(context: ParseContext): LR2TextElement[] {
  return context.textSources.flatMap((entry, index) => {
    const placement = placementOf(context, context.textDstGroups[index]);
    return placement ? [{ ...entry, ...placement }] : [];
  });
}

export function createBarGraphElements(context: ParseContext): LR2BarGraphElement[] {
  return pairElements(context, context.bargraphSources, context.bargraphDstGroups, (entry, source, placement) => ({
    source,
    ...placement,
    type: entry.type,
    muki: entry.muki,
    ...(entry.numberRange !== undefined ? { numberRange: entry.numberRange } : {}),
  }));
}

/**
 * Finalizes `#SRC_GAUGECHART_*` / `#DST_*` pairs into the runtime-friendly element shape.
 *
 * Gauge-chart SRCs in real LR2 default skins use `gr = 0` (the main atlas), but the **tint** drives the line color
 * rather than the sampled pixel — even so we still pin a path for `loadSkinAssetTexture` fallback consumers, falling
 * back to the first declared `#IMAGE` when `gr` indexes outside the table.
 */
export function createGaugeChartElements(context: ParseContext): LR2GaugeChartElement[] {
  return SIDES.flatMap((side) => createChartElements(context, context.gaugeCharts[side]).map((e) => ({ ...e, side })));
}

export function createScoreChartElements(context: ParseContext): LR2ScoreChartElement[] {
  return createChartElements(context, context.scoreCharts);
}

export function createBeatorajaChartElements(context: ParseContext): LR2BeatorajaChartElement[] {
  return context.beatorajaCharts.flatMap(({ kind, style, destinations }) => {
    const placement = placementOf(context, destinations);
    return placement === undefined ? [] : [{ kind, style, ...placement }];
  });
}

function createChartElements(context: ParseContext, slots: ParseContext['scoreCharts']): LR2ScoreChartElement[] {
  const elements: LR2ScoreChartElement[] = [];
  for (let index = 0; index < slots.length; index += 1) {
    const slot = slots[index];
    const placement = placementOf(context, slot?.destinations);
    if (slot?.source === undefined || placement === undefined) {
      continue;
    }
    const { source, ...chart } = slot.source;
    const imagePath = resolveImagePath(context, source.gr) ?? context.imagePaths[0] ?? '';
    elements.push({ source: { ...withPath(source, imagePath), index, ...chart }, ...placement });
  }
  return elements;
}

/** The sliders a view draws. LR2 draws none whose range is below 1; beatoraja leaves such a knob where it stands. */
export function createSliderElements(context: ParseContext): LR2SliderElement[] {
  const sliders = pairElements(context, context.sliderSources, context.sliderDstGroups, (entry, source, placement) => ({
    source,
    ...placement,
    type: entry.type,
    muki: entry.muki,
    range: entry.range,
    disabled: entry.disabled,
    ...(entry.numberRange !== undefined ? { numberRange: entry.numberRange } : {}),
  }));
  return context.dialect === 'lr2' ? sliders.filter((slider) => slider.range >= 1) : sliders;
}

export function createButtonElements(context: ParseContext): LR2ButtonElement[] {
  return pairElements(context, context.buttonSources, context.buttonDstGroups, (entry, source, placement) => {
    const { length, ...button } = entry;
    // More states than cells leaves beatoraja a button without a picture; the cells are as many states then.
    const split = context.dialect === 'beatoraja' && length > 0 && length <= source.divx * source.divy;
    return { ...button, source, ...placement, ...(split ? { states: length } : {}) };
  });
}

export function createOnMouseElements(context: ParseContext): LR2OnMouseElement[] {
  return pairElements(context, context.onMouseSources, context.onMouseDstGroups, (entry, source, placement) => ({
    ...entry,
    source,
    ...placement,
  }));
}

export function createReadmeElements(context: ParseContext): LR2ReadmeElement[] {
  return context.readmes.flatMap((slot) => {
    const placement = placementOf(context, slot.destinations);
    return slot.source && placement
      ? [{ ...slot.source, destination: placement.destination, keyframes: placement.keyframes }]
      : [];
  });
}

export function createMouseCursorElements(context: ParseContext): LR2MouseCursorElement[] {
  return pairElements(
    context,
    context.mouseCursorSources.map((source) => ({ source })),
    context.mouseCursorDstGroups,
    (_entry, source, placement) => ({ source, ...placement }),
  );
}

/** The judgment plates of one side, by verdict; a verdict the skin omits on that side has no entry. */
/** The gauges of a skin of beatoraja's dialect: one for each `#SRC_GROOVEGAUGE(_EX)`, where LR2 keeps one a player. */
function createBeatorajaGaugeElements(context: ParseContext, nineKeys: boolean): LR2GrooveGaugeElement[] {
  return context.beatorajaGauges.flatMap((entry) => {
    const placement = placementOf(context, entry.destinations);
    const source = placement ? imageRectOf(context, entry.source) : undefined;
    const beatoraja = resolveBeatorajaGauge(entry, nineKeys);
    return placement && source && beatoraja
      ? [{ source, ...placement, index: entry.index, addX: entry.addX, addY: entry.addY, beatoraja }]
      : [];
  });
}

export function createJudgeElements(context: ParseContext, side: keyof PerJudgeRegion<unknown>): LR2JudgeElements {
  const judges: LR2JudgeElements = {};
  slotElements(
    context,
    context.nowJudges[side],
    (entry) => entry.source,
    (entry, source, placement, index) => {
      const kind = NOW_JUDGE_KINDS[index]!;
      if (isJudgePlaceShown(context, side, kind)) judges[kind] = { source, ...placement, noShift: entry.noShift };
      return undefined;
    },
  );
  return judges;
}
