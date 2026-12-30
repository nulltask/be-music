import { describeGauge, gaugePickType, LR2_GAUGE_TYPES } from '@be-music/player-engine/ruleset';
import { HS_FIX_CYCLE, nextChoice, type PlayOptions } from '@be-music/player-scene-model';
import type { LR2ButtonElement, LR2Skin } from '@be-music/skin-lr2';
import {
  LR2_BATTLE_CYCLE,
  LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE,
  LR2_SCORE_TARGET_CYCLE,
  resolveLR2ButtonStep,
  resolveLR2CourseMakerAction,
  resolveLR2SelectButton,
  stepLR2JudgeTiming,
  stepLR2LaneOption,
  stepLR2ReplaySave,
  stepLR2TargetRate,
  type LR2CycledOption,
} from '@be-music/skin-lr2/state';
import type { SelectFrame, SelectIntent, SelectText } from '../types.ts';
import { beatorajaButtonIntents } from './dialect-state.ts';

/** What the skin adds to its buttons: the reference it follows, and its help texts by number (`readLR2HelpFile`). */
export interface LR2ButtonSkin {
  readonly dialect?: LR2Skin['dialect'];
  helpText?(file: number): SelectText | undefined;
}

/**
 * What a click on a `#SRC_BUTTON` asks for: a course-maker button (`resolveLR2CourseMakerAction`), one of beatoraja's
 * own on a skin of its dialect, or LR2's action (`resolveLR2SelectButton`). A value button steps by its `plusOnly`
 * column or the `half` clicked. The replay save button (83) sets the first replay slot, the one LR2's replay is like.
 */
export function resolveLR2ButtonIntents(
  button: Pick<LR2ButtonElement, 'type' | 'plusOnly'>,
  half: 1 | -1,
  frame: SelectFrame,
  skin: LR2ButtonSkin = {},
): readonly SelectIntent[] {
  const step = resolveLR2ButtonStep(button.plusOnly, half);
  const maker = resolveLR2CourseMakerAction(button.type);
  if (maker !== undefined && frame.courseMaker !== undefined) {
    const stepped = maker.kind === 'connection' || maker.kind === 'default-connection' || maker.kind === 'random-mix';
    return [{ type: 'course-maker', action: stepped ? { ...maker, step } : maker }];
  }
  if (skin.dialect === 'beatoraja') {
    const intents = beatorajaButtonIntents(button.type, step, frame);
    if (intents !== undefined) return intents;
  }
  const { playOptions } = frame;
  const action = resolveLR2SelectButton(button.type);
  switch (action?.kind) {
    case 'panel':
      // Clickable without a focused chart: the LR2 default skin's OPTION launcher works before any is selected.
      return [{ type: 'panel', panel: action.panel }];
    case 'hi-speed':
      // Both sides step the one hi-speed.
      return [{ type: 'play-option', key: 'hiSpeed', step }];
    case 'judge-timing': {
      const current = playOptions?.judgeTimingMs ?? 0;
      const next = stepLR2JudgeTiming(current, step);
      return next === current ? [] : [setOption('judgeTimingMs', next)];
    }
    case 'target-rate':
      return [setOption('scoreTargetRate', stepLR2TargetRate(playOptions.scoreTargetRate, step))];
    case 'lift':
      return [setOption('liftOn1P', !playOptions.liftOn1P), setOption('liftOn2P', !playOptions.liftOn1P)];
    case 'cycle-option':
      return [cycleOption(action.option, playOptions, step)];
    case 'set-difficulty-filter':
      return [setOption('difficultyFilter', action.value)];
    case 'favorite':
      return frame.entries[frame.cursor]?.kind === 'chart'
        ? [{ type: 'browse', command: { type: 'favorite', list: 'charts' } }]
        : [];
    case 'play':
      return [{ type: 'start', autoPlay: false }];
    case 'autoplay':
      return [{ type: 'start', autoPlay: true }];
    case 'replay': {
      const slot = frame.replaySlots?.selected ?? -1;
      return slot < 0 ? [] : [{ type: 'replay', slot }];
    }
    case 'read-text':
      return [{ type: 'readtext' }];
    case 'help': {
      const file = skin.helpText?.(action.file);
      return file === undefined ? [] : [{ type: 'skin-text', file }];
    }
    case 'replay-save': {
      const rule = frame.replayAutoSave?.[0];
      return rule === undefined ? [] : [{ type: 'replay-auto-save', slot: 0, rule: stepLR2ReplaySave(rule, step) }];
    }
    case 'key-config':
      return [{ type: 'key-config' }];
    case 'skin-select':
      return [{ type: 'skin-config' }];
    case undefined:
      return [];
  }
}

function setOption<K extends keyof PlayOptions>(key: K, value: PlayOptions[K]): SelectIntent {
  return { type: 'set-play-option', key, value };
}

/** Steps an option through the values LR2's button has, where Be-Music's own choices go beyond them. */
function cycleOption(option: LR2CycledOption, options: PlayOptions, step: 1 | -1): SelectIntent {
  // Every other option steps through its own choices.
  // oxlint-disable-next-line typescript/switch-exhaustiveness-check
  switch (option) {
    case 'gauge1P':
    case 'gauge2P': {
      // The button steps LR2's own cells: a source-qualified pick steps on from its gauge type, to a bare gauge.
      // A gauge LR2 does not have, the corrected HAZARD among them, is drawn on the cell it is nearest to and steps from it.
      const { lr2: gauge } = describeGauge(gaugePickType(options[option] ?? 'GROOVE'));
      return setOption(option, nextChoice(LR2_GAUGE_TYPES, gauge, step));
    }
    case 'battleMode':
      return setOption(option, nextChoice(LR2_BATTLE_CYCLE, options.battleMode ?? 'OFF', step));
    case 'judgeTimingAutoAdjust':
      return setOption(
        option,
        nextChoice(LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE, options.judgeTimingAutoAdjust ?? 'OFF', step),
      );
    case 'random1P':
    case 'random2P':
      // LR2's RANDOM buttons step LR2's own lane options only (ADR 0019); the Options dialog offers every source's.
      return setOption(option, stepLR2LaneOption(options[option], step));
    case 'hsFix':
      return setOption(option, nextChoice(HS_FIX_CYCLE, options.hsFix ?? 'OFF', step));
    case 'scoreTarget':
      return setOption(option, nextChoice(LR2_SCORE_TARGET_CYCLE, options.scoreTarget, step));
    case 'difficultyFilter':
    case 'keysFilter':
    case 'sort':
      // LR2 moves the list's filters and sort on by one wherever the button is clicked.
      return { type: 'play-option', key: option, step: 1 };
    default:
      return { type: 'play-option', key: option, step };
  }
}
