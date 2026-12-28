/**
 * What the buttons of a beatoraja select skin ask for (`EventFactory`), the ones that start a play or act on the view
 * itself apart. A skin of beatoraja's LR2 dialect asks for the same.
 */

import { BEATORAJA_BUTTON } from '@be-music/skin-beatoraja';
import {
  BEATORAJA_KEYS_FILTER_CYCLE,
  BEATORAJA_SORTS,
  beatorajaReplayAutoSaveSlot,
  beatorajaReplayButtonSlot,
  resolveBeatorajaOptionButton,
  stepBeatorajaReplayAutoSave,
} from '@be-music/skin-beatoraja/scene';
import {
  DIFFICULTY_FILTER_CYCLE,
  nextChoice,
  resolveLibraryChartPlayVariant,
  type BrowseListOptions,
  type PlayOptions,
} from '@be-music/player-scene-model';
import type { SelectFrame, SelectIntent } from '../../types.ts';

/** How the song list is filtered and sorted, which the buttons step. */
export type BeatorajaListOptions = Pick<BrowseListOptions, 'keysFilter' | 'sort' | 'difficultyFilter'>;

const PANEL_COUNT = 7;

/**
 * What the list options are after button `act` stepped them, or `undefined` for a button of something else: MODE (11),
 * SORT (12, 312) and the difficulty filter (10), each in beatoraja's order. A choice beatoraja has not steps to the
 * first.
 */
export function steppedBeatorajaListOptions(
  act: number,
  step: 1 | -1,
  list: BeatorajaListOptions,
): Partial<BeatorajaListOptions> | undefined {
  switch (act) {
    case BEATORAJA_BUTTON.MODE:
      return { keysFilter: nextChoice(BEATORAJA_KEYS_FILTER_CYCLE, list.keysFilter, step) };
    case BEATORAJA_BUTTON.SORT:
    case BEATORAJA_BUTTON.SONGBAR_SORT:
      return { sort: nextChoice(BEATORAJA_SORTS, list.sort, step) };
    case BEATORAJA_BUTTON.DIFFICULTY_FILTER:
      return { difficultyFilter: nextChoice(DIFFICULTY_FILTER_CYCLE, list.difficultyFilter, step) };
    default:
      return undefined;
  }
}

/** The play option each button of one steps. */
const STEPPED_OPTIONS: Readonly<Record<number, keyof PlayOptions>> = {
  [BEATORAJA_BUTTON.HISPEED_1P]: 'hiSpeed',
  [BEATORAJA_BUTTON.HISPEED_2P]: 'hiSpeed',
  [BEATORAJA_BUTTON.DURATION]: 'noteDurationMs',
  [BEATORAJA_BUTTON.TARGET]: 'scoreTarget',
};

/**
 * What a click on button `act` asks for, stepping by `step`, or `undefined` for a button that is none of these: the
 * panels (1-7), the key and skin settings (13, 14), the replays (19, 316-318) and their auto-save rules (321-324), the
 * list's options ({@link steppedBeatorajaListOptions}) and the play options.
 */
export function resolveBeatorajaSelectButton(
  act: number,
  step: 1 | -1,
  frame: Pick<SelectFrame, 'entries' | 'cursor' | 'playOptions' | 'replayAutoSave'> & {
    readonly browse: { readonly list: BeatorajaListOptions };
  },
): readonly SelectIntent[] | undefined {
  const slot = beatorajaReplayButtonSlot(act);
  if (slot !== undefined) return [{ type: 'replay', slot }];
  const autoSaveSlot = beatorajaReplayAutoSaveSlot(act);
  if (autoSaveSlot !== undefined) {
    const rule = frame.replayAutoSave?.[autoSaveSlot];
    if (rule === undefined) return [];
    return [{ type: 'replay-auto-save', slot: autoSaveSlot, rule: stepBeatorajaReplayAutoSave(rule, step) }];
  }
  if (Number.isInteger(act) && act >= 1 && act <= PANEL_COUNT) return [{ type: 'panel', panel: act }];
  if (act === BEATORAJA_BUTTON.KEYCONFIG) return [{ type: 'key-config' }];
  if (act === BEATORAJA_BUTTON.SKINSELECT) return [{ type: 'skin-config' }];
  const options = steppedBeatorajaListOptions(act, step, frame.browse.list);
  if (options !== undefined) return [{ type: 'browse', command: { type: 'list', options } }];
  const stepped = STEPPED_OPTIONS[act];
  if (stepped !== undefined) return [{ type: 'play-option', key: stepped, step }];
  const focused = frame.entries[frame.cursor];
  const pms = focused?.kind === 'chart' && resolveLibraryChartPlayVariant(focused.chart) === '9';
  const changed = resolveBeatorajaOptionButton(act, frame.playOptions, step < 0, { pms });
  if (changed === undefined) return undefined;
  return (Object.keys(changed) as (keyof PlayOptions)[]).map((key) => ({
    type: 'set-play-option',
    key,
    value: changed[key],
  }));
}
