// Dragging a `#SRC_SLIDER`: where on its range the pointer holds the knob, and what the value there sets. LR2's rules
// are OpenLR2's `SliderByTime` and `SetObjectValue_Slider`; a skin of beatoraja's dialect takes `SkinSlider`'s.

import type { PlayOptions } from '@be-music/player-scene-model';
import { LR2_SLIDER } from '../ids/index.ts';
import { lr2VolumeSliderChannel, type LR2Volumes } from './host-settings.ts';

/** Whose rules a skin's sliders follow: LR2's, or beatoraja's on a skin of its dialect (`LR2Skin.dialect`). */
type SliderDialect = 'lr2' | 'beatoraja';

/** The columns of a `#SRC_SLIDER` that say how it is dragged (`LR2SliderElement`). */
export interface LR2SliderTrack {
  readonly type: number;
  /** The way the knob moves as its value grows. */
  readonly muki: 'up' | 'right' | 'down' | 'left';
  /** Travel range in design pixels. */
  readonly range: number;
  readonly disabled: boolean;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** LR2's hi-speeds on a slider: 0.10 to 9.90, in hundredths. */
const HISPEED_MIN_HUNDREDTHS = 10;
const HISPEED_MAX_HUNDREDTHS = 990;

const clampRatio = (value: number): number => Math.max(0, Math.min(1, value));

/**
 * Where along its range, 0..1, the pointer holds a slider whose knob rests at `rest`; `undefined` where it does not.
 *
 * LR2 takes a press on the whole track, the resting knob stretched by the range, and puts the middle of the knob under
 * the pointer; a slider `held` since such a press follows the pointer outside the track too. beatoraja measures the
 * range from the knob's lower left corner, and lets go outside it.
 */
export function resolveLR2SliderGrip(
  slider: LR2SliderTrack,
  rest: Rect,
  pointer: { readonly x: number; readonly y: number },
  options: { readonly dialect?: SliderDialect; readonly held?: boolean } = {},
): number | undefined {
  const { muki, range } = slider;
  if (slider.disabled || range < 1) return undefined;
  const vertical = muki === 'up' || muki === 'down';
  const forward = muki === 'right' || muki === 'down';
  const at = vertical ? pointer.y : pointer.x;
  const across = vertical ? pointer.x : pointer.y;
  const start = vertical ? rest.y : rest.x;
  const size = vertical ? rest.h : rest.w;
  const side = vertical ? rest.x : rest.y;
  const inWidth = across >= side && across <= side + (vertical ? rest.w : rest.h);

  if (options.dialect === 'beatoraja') {
    if (!inWidth || !hasBeatorajaWriter(slider.type)) return undefined;
    const origin = vertical ? rest.y + rest.h : rest.x;
    const travel = forward ? at - origin : origin - at;
    if (travel < 0 || travel > range) return undefined;
    // A pointer less than a pixel from an end is on it.
    return travel < 1 ? 0 : range - travel < 1 ? 1 : travel / range;
  }

  const from = forward ? start : start - range;
  if (options.held !== true && !(inWidth && at >= from && at <= from + range + size)) return undefined;
  const middle = start + size / 2;
  return clampRatio((forward ? at - middle : middle - at) / range);
}

/** The sliders beatoraja sets a value from (`FloatPropertyFactory.RateType`); a press goes through any other. */
function hasBeatorajaWriter(type: number): boolean {
  return (
    type === LR2_SLIDER.SELECT_POSITION ||
    type === LR2_SLIDER.SKIN_CUSTOMIZE_SCROLL ||
    type === LR2_SLIDER.RANKING_SCROLL ||
    (type >= LR2_SLIDER.EQ0 && type <= LR2_SLIDER.BGM_FX_P2)
  );
}

/** What a dragged slider sets. */
export type LR2SliderChange =
  /** The bar under the cursor, and where the list stands: LR2's list follows the pointer between two bars. */
  | { readonly kind: 'list'; readonly index: number; readonly position: number }
  | { readonly kind: 'option'; readonly key: 'hiSpeed' | 'shutter' | 'lift1P' | 'lift2P'; readonly value: number }
  /** One of the player's volumes, 0..1. */
  | { readonly kind: 'volume'; readonly channel: keyof LR2Volumes; readonly value: number };

/** The play options the option sliders set, and the switches that let them. */
export type LR2SliderOptions = Partial<Pick<PlayOptions, 'laneCover' | 'liftOn1P' | 'liftOn2P' | 'battleMode'>>;

/**
 * What a slider of `type` sets at `value` (0..1) of its range on a list of `count` bars. A lane cover or LIFT moves
 * only while it is on, and LR2 sets a volume in hundredths. `undefined` for a slider that sets nothing: of an option
 * that is off, of a readout, and of what Be-Music does not have (the equalizer, the effects, the pitch).
 */
export function resolveLR2SliderChange(
  type: number,
  value: number,
  options: LR2SliderOptions,
  count: number,
  dialect: SliderDialect = 'lr2',
): LR2SliderChange | undefined {
  if (type === LR2_SLIDER.SELECT_POSITION) {
    if (count < 1) return undefined;
    return dialect === 'beatoraja' ? beatorajaListPlace(value, count) : lr2ListPlace(value, count);
  }
  const channel = lr2VolumeSliderChannel(type);
  if (channel !== undefined) {
    return { kind: 'volume', channel, value: dialect === 'beatoraja' ? value : Math.trunc(value * 100) / 100 };
  }
  // beatoraja sets no play option from a slider.
  if (dialect === 'beatoraja') return undefined;
  const height = Math.trunc(value * 100) / 100;
  switch (type) {
    case LR2_SLIDER.HISPEED_1P:
    case LR2_SLIDER.HISPEED_2P: {
      const range = HISPEED_MAX_HUNDREDTHS - HISPEED_MIN_HUNDREDTHS;
      return { kind: 'option', key: 'hiSpeed', value: Math.trunc(HISPEED_MIN_HUNDREDTHS + value * range) / 100 };
    }
    case LR2_SLIDER.LANE_COVER_1P:
    case LR2_SLIDER.LANE_COVER_2P:
      return options.laneCover === true ? { kind: 'option', key: 'shutter', value: height } : undefined;
    case LR2_SLIDER.LIFT_1P:
      return options.liftOn1P === true ? { kind: 'option', key: 'lift1P', value: height } : undefined;
    case LR2_SLIDER.LIFT_2P:
      if (options.battleMode === 'TWO-PLAYER') {
        return options.liftOn2P === true ? { kind: 'option', key: 'lift2P', value: height } : undefined;
      }
      return options.liftOn1P === true ? { kind: 'option', key: 'lift1P', value: height } : undefined;
    default:
      return undefined;
  }
}

/** LR2 counts the list in thousandths of a bar and rests on the nearest one; past the last, that is the first again. */
function lr2ListPlace(value: number, count: number): LR2SliderChange {
  const thousandths = Math.trunc(value * (count * 1000 - 1));
  const nearest = Math.floor((thousandths + 500) / 1000);
  const index = nearest % count;
  return { kind: 'list', index, position: index + thousandths / 1000 - nearest };
}

/** beatoraja puts the cursor on a bar outright, and leaves it at the very end of the range. */
function beatorajaListPlace(value: number, count: number): LR2SliderChange | undefined {
  if (value >= 1) return undefined;
  const index = Math.trunc(value * count);
  return { kind: 'list', index, position: index };
}

/**
 * Where the list position slider (type 1) stands, 0..1, for a list of `count` bars at `position`, which has a fraction
 * while the list moves. The knob rests short of the end on the last bar, as both references draw it.
 */
export function resolveLR2ListSlider(position: number, count: number, dialect: SliderDialect = 'lr2'): number {
  if (count < 1) return 0;
  const place = ((position % count) + count) % count;
  return dialect === 'beatoraja' ? place / count : (place * 1000) / (count * 1000 - 1);
}
