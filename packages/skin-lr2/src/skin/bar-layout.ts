import { LR2_BAR_LAMP_KINDS } from '../ids/bar.ts';
import { digitsOf, imageRectOf, placementOf, slotElements } from './elements.ts';
import type { IndexedSlot, ParseContext, SourceRect } from './parse-context.ts';
import type {
  LR2BarBodySlot,
  LR2BarBodySource,
  LR2BarFlashElement,
  LR2BarLampKind,
  LR2BarLayout,
  LR2BarLevelKind,
  LR2BarPart,
  LR2BarRankKind,
  LR2BarRivalKind,
  LR2BarTitleElement,
} from './types.ts';

const BAR_LEVEL_KINDS: readonly LR2BarLevelKind[] = [
  'undefined',
  'beginner',
  'normal',
  'hyper',
  'another',
  'insane',
  'irRanking',
];

const BAR_RANK_KINDS: readonly LR2BarRankKind[] = ['noplay', 'F', 'E', 'D', 'C', 'B', 'A', 'AA', 'AAA'];

const BAR_RIVAL_KINDS: readonly LR2BarRivalKind[] = ['win', 'lose', 'draw', 'noplay'];

/** beatoraja's reading of a lamp index in an LR2 skin (its `LR2SelectSkinLoader`). */
const BEATORAJA_BAR_LAMP_KINDS: readonly LR2BarLampKind[] = [
  'noplay',
  'failed',
  'easy',
  'clear',
  'hard',
  'exhard',
  'fullcombo',
  'perfect',
  'max',
  'assist',
  'lightassist',
];

export function createBarLayout(context: ParseContext): LR2BarLayout {
  const bodies: LR2BarBodySource[] = context.barBodySources.flatMap((entry) => {
    const source = imageRectOf(context, entry.source);
    return source ? [{ kind: entry.kind, source }] : [];
  });

  const slotCount = Math.max(context.barBodyOffDstGroups.length, context.barBodyOnDstGroups.length);
  const slots: LR2BarBodySlot[] = [];
  for (let index = 0; index < slotCount; index += 1) {
    const off = placementOf(context, context.barBodyOffDstGroups[index]);
    const on = placementOf(context, context.barBodyOnDstGroups[index]);
    if (!off && !on) {
      continue;
    }
    slots.push({ index, ...(off ? { off } : {}), ...(on ? { on } : {}) });
  }

  const lampKinds = context.dialect === 'beatoraja' ? BEATORAJA_BAR_LAMP_KINDS : LR2_BAR_LAMP_KINDS;

  return {
    bodies,
    slots,
    center: context.barCenter,
    available: context.barAvailable,
    title: createTitle(context, 0),
    newTitle: createTitle(context, 1),
    levels: slotElements(
      context,
      context.barLevels,
      (entry) => entry.source,
      (entry, source, placement, index) => {
        const kind = BAR_LEVEL_KINDS[index];
        return kind === undefined
          ? undefined
          : {
              kind,
              // `num` is unused — BAR_LEVEL pulls its value from the song, not the LR2 num field.
              source: { ...source, num: 0, ...digitsOf(context, 'bar-level', entry) },
              ...placement,
            };
      },
    ),
    lamps: createParts(context, context.barLamps, lampKinds),
    ranks: createParts(context, context.barRanks, BAR_RANK_KINDS),
    flash: createFlash(context),
    rivalIndicators: createParts(context, context.barRivals, BAR_RIVAL_KINDS),
    myLamps: createParts(context, context.barMyLamps, lampKinds),
    rivalLamps: createParts(context, context.barRivalLamps, lampKinds),
  };
}

function createParts<Kind extends string>(
  context: ParseContext,
  slots: readonly IndexedSlot<SourceRect>[],
  kinds: readonly Kind[],
): LR2BarPart<Kind>[] {
  return slotElements(
    context,
    slots,
    (source) => source,
    (_entry, source, placement, index) => {
      const kind = kinds[index];
      return kind === undefined ? undefined : { kind, source, ...placement };
    },
  );
}

function createTitle(context: ParseContext, index: number): LR2BarTitleElement | undefined {
  const slot = context.barTitles[index];
  const placement = placementOf(context, slot?.destinations);
  if (!slot?.source || !placement) {
    return undefined;
  }
  return { ...slot.source, ...placement };
}

function createFlash(context: ParseContext): LR2BarFlashElement | undefined {
  const { source, destinations } = context.barFlash;
  const placement = placementOf(context, destinations);
  const image = source ? imageRectOf(context, source) : undefined;
  return image && placement ? { source: image, ...placement } : undefined;
}
