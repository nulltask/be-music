import type { ParseContext, PerSide } from './parse-context.ts';
import type { LR2DestinationRect } from './types.ts';

/**
 * Swaps the two players' halves of a skin that declares `#FLIPSIDE`: the gauge, judgments, combo, notes, lines and
 * scratch sides, and the ids that stand for one player in the images, numbers, bar graphs, sliders and texts. LR2 does
 * this once it has read the whole skin, so that one layout serves both sides.
 */
export function applyFlipSide(context: ParseContext): void {
  swapFirstTwo(context.grooveGauges);
  swapFirstTwo(context.measureLines);
  swapSides(context.nowJudges);
  swapSides(context.nowCombos);

  // LR2 leaves the mine and autoplay pictures where they are. They would then disagree with the notes around them, so
  // they move too.
  for (const sources of context.noteSources.values()) {
    swapHalves(sources);
  }
  swapHalves(context.laneRects);

  for (const source of context.imageSources) {
    source.timer = flipTimer(source.timer);
  }
  for (const group of context.imageDstGroups) {
    for (const row of group) {
      row.timer = flipTimer(row.timer);
    }
  }
  for (const entry of context.numberSources) {
    entry.num = flipNumber(entry.num);
  }
  for (const entry of context.bargraphSources) {
    entry.type = swapIds(entry.type, 10, 14);
  }
  for (const entry of context.textSources) {
    entry.st = swapIds(entry.st, 1, 2);
  }
  for (const entry of context.sliderSources) {
    entry.type = swapIds(entry.type, 4, 5);
  }
  const { scratchSide1P, scratchSide2P } = context.scratchFlip;
  context.scratchFlip.scratchSide1P = scratchSide2P;
  context.scratchFlip.scratchSide2P = scratchSide1P;
}

/**
 * Drops the draw conditions LR2 never reads. It checks a destination's ops for images, buttons, numbers, texts, bar
 * graphs, sliders, mouse-over images and the BGA. A judgment, a gauge, a line, a graph of the result or a part of the
 * bar list draws whatever its op columns say, and skins do leave stray values there.
 */
export function dropUnreadConditions(context: ParseContext): void {
  const conditional = new Set<readonly LR2DestinationRect[]>(
    [
      context.imageDstGroups,
      context.buttonDstGroups,
      context.numberDstGroups,
      context.textDstGroups,
      context.bargraphDstGroups,
      context.sliderDstGroups,
      context.onMouseDstGroups,
      context.bgaDstGroups,
    ].flat(),
  );
  for (const group of context.destinationOrders.keys()) {
    if (conditional.has(group)) continue;
    for (const row of group) {
      row.ops = [];
    }
  }
}

/**
 * Applies beatoraja's reading of the columns it shares with LR2: blend 0 still honors the alpha, and column 21 names an
 * offset instead of LR2's fourth op.
 */
export function applyBeatorajaDialect(context: ParseContext): void {
  for (const group of [...context.destinationOrders.keys(), context.laneRects]) {
    for (const row of group) {
      if (row === undefined) {
        continue;
      }
      if (row.blend === 0) {
        row.blend = 1;
      }
      row.op4 = 0;
    }
  }
}

/** The timer of the other player, for a timer that belongs to one. */
export function flipTimer(timer: number): number {
  for (const [first, second] of [
    [42, 43],
    [44, 45],
    [46, 47],
    [48, 49],
    [143, 144],
  ] as const) {
    if (timer === first || timer === second) {
      return swapIds(timer, first, second);
    }
  }
  // Bombs, held long notes, key presses and key releases: ten lanes of 1P, then ten of 2P.
  for (const base of [50, 70, 100, 120]) {
    if (timer >= base && timer < base + 20) {
      return timer < base + 10 ? timer + 10 : timer - 10;
    }
  }
  return timer;
}

function flipNumber(num: number): number {
  if (num < 100) {
    return swapIds(num, 10, 12);
  }
  if (num < 120) {
    return num + 20;
  }
  return num < 140 ? num - 20 : num;
}

function swapIds(id: number, first: number, second: number): number {
  if (id === first) return second;
  return id === second ? first : id;
}

function swapSides<T>(sides: PerSide<T>): void {
  [sides['1P'], sides['2P']] = [sides['2P'], sides['1P']];
}

function swapFirstTwo<T>(slots: T[]): void {
  const [first, second] = slots;
  slots.length = 0;
  if (second !== undefined) slots[0] = second;
  if (first !== undefined) slots[1] = first;
}

function swapHalves<T>(lanes: T[]): void {
  const copy = Array.from({ length: 20 }, (_, lane) => lanes[lane]);
  lanes.length = 0;
  copy.forEach((entry, lane) => {
    if (entry !== undefined) lanes[(lane + 10) % 20] = entry;
  });
}
