import type { BeMusicJSON } from '@be-music/chart-source';
import type { PlayOptions } from '@be-music/player-scene-model';
import {
  resolveBeatorajaOptionIndex,
  resolveBeatorajaPlayOptionIndex,
  type BeatorajaOptionIndexInput,
} from '@be-music/skin-beatoraja/scene';
import { chartOwnLongNoteMode } from '../../chart/beatoraja/bmz-chart.ts';

/**
 * Whether `ref` is a gauge image that shows the gauge run on, by its class: `gauge1p` (40) and `gauge2p` (41) during a
 * play (`sides` 2), `gauge1p` alone on a result, where the other one shows the option.
 */
export function isGaugeRef(ref: number, sides: 1 | 2): boolean {
  return ref === 40 || (sides === 2 && ref === 41);
}

/**
 * The image index of an option image on beatoraja's decide, play and result screens: the LNMODE image shows the
 * chart's own mode (`chart`), else the player's LN MODE, and the option buttons' labels read the play options.
 * `undefined` for a ref that is no option image.
 */
export function resolveBeatorajaOptionRef(
  ref: number,
  input: { chart?: BeMusicJSON; playOptions?: Partial<PlayOptions> } & Omit<
    BeatorajaOptionIndexInput,
    'lnMode' | 'longNoteMode' | 'hsFix'
  >,
): number | undefined {
  const playOptions = input.playOptions ?? {};
  const lnMode = input.chart === undefined ? undefined : chartOwnLongNoteMode(input.chart);
  return (
    resolveBeatorajaOptionIndex(ref, {
      ...(lnMode !== undefined ? { lnMode } : {}),
      ...(playOptions.longNoteMode !== undefined ? { longNoteMode: playOptions.longNoteMode } : {}),
      ...(playOptions.hsFix !== undefined ? { hsFix: playOptions.hsFix } : {}),
      ...(input.lamp !== undefined ? { lamp: input.lamp } : {}),
      ...(input.lampOp !== undefined ? { lampOp: input.lampOp } : {}),
      ...(input.previousLamp !== undefined ? { previousLamp: input.previousLamp } : {}),
    }) ?? resolveBeatorajaPlayOptionIndex(ref, playOptions)
  );
}
