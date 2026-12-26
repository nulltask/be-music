/**
 * The select policy a screen of a skin family runs by: the session's own (`SELECT_POLICIES`), and what the skin
 * package decides of it, which the session does not import.
 */

import {
  BEATORAJA_KEYS_FILTER_CYCLE,
  BEATORAJA_SORTS,
  resolveBeatorajaOptionButton,
} from '@be-music/skin-beatoraja/scene';
import { resolveLibraryChartPlayVariant, type PlayOptions } from '@be-music/player-scene-model';
import type { ControlScheme } from '../session/controls/control-buttons.ts';
import { SELECT_POLICIES, type SelectPolicy } from '../session/select/select-policy.ts';
import type { SceneFamily } from './family-kit.ts';

/**
 * beatoraja's event (`EventFactory`) of each play option its option panels' keys step. The keys of the others
 * (CUSTOM JUDGE, the judge area display, the BPM guide, the visible time and the judge timing) have no choices of
 * beatoraja's to follow: they switch, or go by 1 ms.
 */
const BEATORAJA_OPTION_EVENTS: Partial<Readonly<Record<keyof PlayOptions, number>>> = {
  gauge1P: 40,
  random1P: 42,
  random2P: 43,
  dpFlip: 54,
  hsFix: 55,
  bga: 72,
  judgeTimingAutoAdjust: 75,
  gaugeAutoShift: 78,
  longNoteMode: 308,
  mineModifier: 351,
  visualConstant: 400,
};

/**
 * Steps a play option from beatoraja's option panels as the skin's button of the same event does, so a key never
 * reaches a value the button cannot show, such as LR2's SILENT timing adjustment, which mutes the play.
 */
const stepBeatorajaPanelOption: SelectPolicy['stepPanelOption'] = (key, options, step, chart) => {
  const event = BEATORAJA_OPTION_EVENTS[key];
  if (event === undefined) return undefined;
  const pms = chart !== undefined && resolveLibraryChartPlayVariant(chart) === '9';
  return resolveBeatorajaOptionButton(event, options, step < 0, { pms });
};

/** The select policy of a screen of `family`'s skin that reads its keys by the key map `keys`. */
export function resolveSelectPolicy(family: SceneFamily, keys: ControlScheme): SelectPolicy {
  return {
    ...SELECT_POLICIES[family],
    keys,
    ...(family === 'beatoraja'
      ? { listCycles: { sort: BEATORAJA_SORTS, keysFilter: BEATORAJA_KEYS_FILTER_CYCLE } }
      : {}),
    ...(keys === 'beatoraja' ? { stepPanelOption: stepBeatorajaPanelOption } : {}),
  };
}
