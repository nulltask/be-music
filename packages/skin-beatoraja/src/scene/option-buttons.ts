import { gaugePickType, optionValueName, type GaugePick } from '@be-music/player-engine/ruleset';
import {
  HIDDEN_SUDDEN_CYCLE,
  laneCoversFromPlayOptions,
  nextChoice,
  type HiddenSuddenMode,
  type PlayOptions,
  type RandomMode,
} from '@be-music/player-scene-model';
import { BEATORAJA_GAUGE_MODE, beatorajaGaugeModeFromString } from '../elements/gauge.ts';

/**
 * beatoraja's select-screen option buttons (`EventFactory`) and the image indices of their labels
 * (`IntegerPropertyFactory`), over the play options they change. Each choice list follows beatoraja's own numbering,
 * so its index is the label's image index.
 */
const CYCLE_BUTTONS: Readonly<Record<number, { key: keyof PlayOptions; choices: readonly unknown[] }>> = {
  /** `bga`: ON, AUTO (in AUTO PLAY only), OFF. */
  72: { key: 'bga', choices: ['ON', 'AUTOPLAY_ONLY', 'OFF'] },
  /** `notesdisplaytimingautoadjust`: off, or beatoraja's calibration (LR2's modes read as off). */
  75: { key: 'judgeTimingAutoAdjust', choices: ['OFF', 'BEATORAJA'] },
  /** `gaugeautoshift`: NONE, CONTINUE, SURVIVAL TO GROOVE, BEST CLEAR, SELECT TO UNDER. */
  78: { key: 'gaugeAutoShift', choices: ['NONE', 'CONTINUE', 'SURVIVAL_TO_GROOVE', 'BEST_CLEAR', 'SELECT_TO_UNDER'] },
  /** `lnmode`: the mode of a chart that leaves its long notes undefined. */
  308: { key: 'longNoteMode', choices: ['LN', 'CN', 'HCN'] },
  /** `judgealgorithm`: `JudgeAlgorithm.defaultAlgorithm`. */
  340: { key: 'judgeAlgorithm', choices: ['combo', 'duration', 'lowest'] },
  /** `bottomshiftablegauge`. */
  341: { key: 'bottomShiftableGauge', choices: ['ASSIST-EASY', 'EASY', 'GROOVE'] },
  /** `minemode`: OFF, then `MineNoteModifier.Mode`. */
  351: { key: 'mineModifier', choices: ['OFF', 'REMOVE', 'ADD_RANDOM', 'ADD_NEAR', 'ADD_BLANK'] },
  /** `scrollmode`: OFF, then `ScrollSpeedModifier.Mode`. */
  352: { key: 'scrollModifier', choices: ['OFF', 'REMOVE', 'ADD'] },
  /** `longnotemode`: OFF, then `LongNoteModifier.Mode` (AC LEGACY NOTE is no beatoraja mode). */
  353: { key: 'longNoteModifier', choices: ['OFF', 'REMOVE', 'ADD_LN', 'ADD_CN', 'ADD_HCN', 'ADD_ALL'] },
  /** `guidese`. */
  343: { key: 'guideSE', choices: [false, true] },
  /** `constant`. */
  400: { key: 'visualConstant', choices: [false, true] },
  /** `seventonine_type`. */
  361: { key: 'sevenToNineType', choices: [0, 1, 2] },
};

/**
 * The labels of the options beatoraja's select screen steps with a key and not with a button: the event table has no
 * event 301-307, so a click on one changes nothing.
 */
const LABELS: Readonly<Record<number, { key: keyof PlayOptions; on: unknown }>> = {
  /** `customjudge`. */
  301: { key: 'customJudge', on: true },
  /** The old CONSTANT assist: `scrollmode` 1. */
  302: { key: 'scrollModifier', on: 'REMOVE' },
  /** `showjudgearea`. */
  303: { key: 'showJudgeArea', on: true },
  /** The old LEGACY NOTE assist: `longnotemode` 1. */
  304: { key: 'longNoteModifier', on: 'REMOVE' },
  /** `markprocessednote`. */
  305: { key: 'markProcessedNotes', on: true },
  /** `bpmguide`. */
  306: { key: 'bpmGuide', on: true },
  /** The old NO MINE assist: `minemode` 1. */
  307: { key: 'mineModifier', on: 'REMOVE' },
};

/** beatoraja's `gauge1p` (40) and `gauge2p` (41). */
const GAUGE_BUTTONS: Readonly<Record<number, 'gauge1P' | 'gauge2P'>> = { 40: 'gauge1P', 41: 'gauge2P' };

/**
 * beatoraja's gauge option in its order: ASSIST EASY, EASY, NORMAL, HARD, EX-HARD, HAZARD. The gauges some judge
 * ruleset lacks are beatoraja's own, which every ruleset plays; the others are the judge ruleset's (ADR 0019).
 */
const GAUGE_OPTIONS: readonly GaugePick[] = [
  'beatoraja:ASSIST-EASY',
  'EASY',
  'GROOVE',
  'HARD',
  'beatoraja:EX-HARD',
  'beatoraja:DEATH',
];

/** The gauge option's slot of a gauge pick: the gauge class it runs on, the nearest one for a gauge beatoraja does not have. */
function gaugeSlot(pick: GaugePick | undefined): number {
  const mode = beatorajaGaugeModeFromString(pick !== undefined ? gaugePickType(pick) : undefined);
  return mode < GAUGE_OPTIONS.length ? mode : BEATORAJA_GAUGE_MODE.NORMAL;
}

/** beatoraja's `hsfix` (55): OFF, the start, highest, main and lowest BPM. */
const HS_FIX_BUTTON = 55;
const HS_FIX_OPTIONS: readonly PlayOptions['hsFix'][] = ['OFF', 'STARTBPM', 'MAXBPM', 'AVERAGE', 'MINBPM'];

/** beatoraja's lane cover switches: `lanecover` (330), `lift` (331) and `hidden` (332). */
const LANE_COVER_BUTTON = 330;
const LIFT_BUTTON = 331;
const HIDDEN_BUTTON = 332;

/** The play options the lane cover switches read and set. */
type CoverOptions = Pick<PlayOptions, 'laneCover' | 'hiddenSudden1P' | 'hiddenSudden2P' | 'shutter' | 'liftOn1P'>;

/** Whether the lane cover, the LIFT and HIDDEN+ are on, on the 1P side: the side a beatoraja play config covers. */
function coverSwitches(options: Partial<PlayOptions>): { sudden: boolean; hidden: boolean; lift: boolean } {
  const [cover] = laneCoversFromPlayOptions(options as CoverOptions, ['1P']);
  return { sudden: cover!.suddenOn, hidden: cover!.hiddenOn, lift: cover!.liftOn === true };
}

/** The play options with the lane cover and HIDDEN+ as given, on both sides as beatoraja's one play config is. */
function coverOptions(sudden: boolean, hidden: boolean): Partial<PlayOptions> {
  // With neither on, the player's HIDDEN / SUDDEN mode stays as it was: only the cover goes off.
  if (!sudden && !hidden) return { laneCover: false };
  const mode: HiddenSuddenMode = sudden && hidden ? 'HID+SUD' : sudden ? 'SUDDEN' : 'HIDDEN';
  return { laneCover: true, hiddenSudden1P: mode, hiddenSudden2P: mode };
}

/** beatoraja's `optiondp` (54): OFF, FLIP, DOUBLE MIRROR, DOUBLE MIRROR with the scratch played by AUTO. */
const DOUBLE_OPTION_BUTTON = 54;
/** beatoraja's `keymode_convert` (355), the switch of its BATTLE (56) and of the DOUBLE MIRROR's AUTO scratch (356). */
const KEY_MODE_CONVERT_BUTTON = 355;
const BATTLE_BUTTON = 56;
const DOUBLE_MIRROR_SCRATCH_BUTTON = 356;
/** beatoraja's `seventonine_pattern` (360), whose OFF is KEY MODE CONVERT's. */
const SEVEN_TO_NINE_BUTTON = 360;
/** `note_visibility1p` (50) and `note_visibility2p` (51): `NoteVisibility`'s OFF, HIDDEN, SUDDEN, HIDDEN + SUDDEN. */
const NOTE_VISIBILITY_BUTTONS: Readonly<Record<number, 'hiddenSudden1P' | 'hiddenSudden2P'>> = {
  50: 'hiddenSudden1P',
  51: 'hiddenSudden2P',
};
/** beatoraja's `extranotedepth` (350) steps the depth through 0-3, though the config holds up to 100. */
const EXTRA_NOTE_DEPTH_BUTTON = 350;

/**
 * beatoraja's `option1p` (42) and `option2p` (43) step the 1P / 2P lane option through ten slots, which name the
 * `Random.OPTION_GENERAL` options outside PMS and the `Random.OPTION_PMS` ones in PMS (where S-RANDOM is beatoraja's
 * `S_RANDOM_NO_THRESHOLD`). The slot is the label's image index. The buttons step RANDOM, which every source shares, and
 * beatoraja's own S-RANDOM and CONVERGE; another source's reads as the slot of its bare name (ADR 0019).
 */
const RANDOM_BUTTONS: Readonly<Record<number, 'random1P' | 'random2P'>> = { 42: 'random1P', 43: 'random2P' };

const RANDOM_OPTIONS: readonly RandomMode[] = [
  'OFF',
  'MIRROR',
  'RANDOM',
  'R-RANDOM',
  'beatoraja:S-RANDOM',
  'SPIRAL',
  'H-RANDOM',
  'ALL-SCR',
  'RANDOM-EX',
  'S-RANDOM-EX',
];

const PMS_RANDOM_OPTIONS: readonly RandomMode[] = [
  'OFF',
  'MIRROR',
  'RANDOM',
  'R-RANDOM',
  'beatoraja:S-RANDOM',
  'SPIRAL',
  'H-RANDOM',
  'beatoraja:CONVERGE',
  'RANDOM_PLAYABLE',
  'S_RANDOM_PLAYABLE',
];

/**
 * The slot of a lane option. The two lists share their first seven slots and name different options in the rest, so a
 * choice made for one play mode keeps its slot; an option beatoraja does not offer (SCATTER, …) reads as slot 0, as
 * beatoraja reads a slot out of range as OFF.
 */
function randomSlot(mode: RandomMode | undefined): number {
  const name = optionValueName(mode ?? 'OFF');
  const slot = RANDOM_OPTIONS.findIndex((option) => optionValueName(option) === name);
  return slot >= 0
    ? slot
    : Math.max(
        0,
        PMS_RANDOM_OPTIONS.findIndex((option) => optionValueName(option) === name),
      );
}

/** The play mode an option button steps the lane options for: PMS, or any other mode. */
export interface BeatorajaOptionButtonMode {
  /** The focused chart is PMS (9 keys), whose lane options are beatoraja's `Random.OPTION_PMS`. */
  readonly pms?: boolean;
}

type DoubleOptions = Pick<PlayOptions, 'battleMode' | 'dpFlip'>;

const DOUBLE_OPTIONS: readonly DoubleOptions[] = [
  { battleMode: 'OFF', dpFlip: false },
  { battleMode: 'OFF', dpFlip: true },
  { battleMode: 'beatoraja:BATTLE', dpFlip: false },
  { battleMode: 'BATTLE-AS', dpFlip: false },
];

/**
 * The `doubleoption` slot: any source's one-player BATTLE reads as beatoraja's, which it calls DOUBLE MIRROR now (ADR
 * 0019).
 */
function doubleOptionIndex(options: Partial<DoubleOptions>): number {
  if (options.battleMode !== undefined && optionValueName(options.battleMode) === 'BATTLE') return 2;
  if (options.battleMode === 'BATTLE-AS') return 3;
  return options.dpFlip === true ? 1 : 0;
}

/** beatoraja's `KeyModeConvert`, by its number. */
const KEY_MODE_CONVERT = { OFF: 0, SEVEN_TO_NINE: 1, DOUBLE_MIRROR: 2, BATTLE: 3 } as const;

type ConvertOptions = Partial<Pick<PlayOptions, 'battleMode' | 'dpFlip' | 'sevenToNinePattern'>>;

/** What the options convert a chart to: 7 to 9, the one-player BATTLE (DOUBLE MIRROR) or two-player play (BATTLE). */
function keyModeConvertIndex(options: ConvertOptions): number {
  if (options.battleMode === 'TWO-PLAYER') return KEY_MODE_CONVERT.BATTLE;
  if (doubleOptionIndex(options) >= 2) return KEY_MODE_CONVERT.DOUBLE_MIRROR;
  return (options.sevenToNinePattern ?? 0) > 0 ? KEY_MODE_CONVERT.SEVEN_TO_NINE : KEY_MODE_CONVERT.OFF;
}

/**
 * The options that convert to `convert` and to nothing else. The pattern of 7 to 9 is the one the player had, else the
 * first; beatoraja keeps it while the conversion is off, which the play options cannot.
 */
function convertOptions(convert: number, options: ConvertOptions): Partial<PlayOptions> {
  const clearsBattle = keyModeConvertIndex(options) >= KEY_MODE_CONVERT.DOUBLE_MIRROR;
  const clearsPattern = (options.sevenToNinePattern ?? 0) > 0 && convert !== KEY_MODE_CONVERT.SEVEN_TO_NINE;
  return {
    ...(clearsPattern ? { sevenToNinePattern: 0 } : {}),
    ...(convert === KEY_MODE_CONVERT.SEVEN_TO_NINE ? { sevenToNinePattern: options.sevenToNinePattern || 1 } : {}),
    ...(convert === KEY_MODE_CONVERT.DOUBLE_MIRROR ? { battleMode: 'beatoraja:BATTLE' } : {}),
    ...(convert === KEY_MODE_CONVERT.BATTLE ? { battleMode: 'TWO-PLAYER' } : {}),
    ...(convert < KEY_MODE_CONVERT.DOUBLE_MIRROR && clearsBattle ? { battleMode: 'OFF' } : {}),
  };
}

/** The HIDDEN / SUDDEN mode a side shows: none while the lane cover is switched off. */
function noteVisibilityIndex(options: Partial<PlayOptions>, key: 'hiddenSudden1P' | 'hiddenSudden2P'): number {
  return options.laneCover === false ? 0 : Math.max(0, HIDDEN_SUDDEN_CYCLE.indexOf(options[key] ?? 'OFF'));
}

const NOTE_VISIBILITY_LABELS = ['OFF', 'HIDDEN', 'SUDDEN', 'HIDDEN+SUDDEN'] as const;

/** The name of a side's HIDDEN / SUDDEN mode (`NoteVisibility.label()`, strings 84 and 85). */
export function beatorajaNoteVisibilityLabel(options: Partial<PlayOptions>, side: '1P' | '2P'): string {
  return NOTE_VISIBILITY_LABELS[noteVisibilityIndex(options, `hiddenSudden${side}`)]!;
}

/**
 * The image index of a beatoraja option button's label for the play options: the gauges (40 / 41), the lane options (42
 * / 43), the HIDDEN / SUDDEN modes (50 / 51), `doubleoption` (54), KEY MODE CONVERT with its BATTLE, AUTO scratch and 7
 * to 9 (355, 56, 356, 360), the lane cover, LIFT and HIDDEN+ switches (330-332), the depth (350), the {@link
 * CYCLE_BUTTONS} and the {@link LABELS}. `undefined` for any other ref.
 */
export function resolveBeatorajaPlayOptionIndex(ref: number, options: Partial<PlayOptions>): number | undefined {
  const random = RANDOM_BUTTONS[ref];
  if (random !== undefined) return randomSlot(options[random]);
  if (ref === DOUBLE_OPTION_BUTTON) return doubleOptionIndex(options);
  if (ref === EXTRA_NOTE_DEPTH_BUTTON) return options.extraNoteDepth ?? 0;
  const gauge = GAUGE_BUTTONS[ref];
  if (gauge !== undefined) return gaugeSlot(options[gauge]);
  if (ref === LANE_COVER_BUTTON) return Number(coverSwitches(options).sudden);
  if (ref === LIFT_BUTTON) return Number(coverSwitches(options).lift);
  if (ref === HIDDEN_BUTTON) return Number(coverSwitches(options).hidden);
  if (ref === KEY_MODE_CONVERT_BUTTON) return keyModeConvertIndex(options);
  if (ref === BATTLE_BUTTON) return Number(options.battleMode === 'TWO-PLAYER');
  if (ref === DOUBLE_MIRROR_SCRATCH_BUTTON) return Number(options.battleMode === 'BATTLE-AS');
  if (ref === SEVEN_TO_NINE_BUTTON) return options.sevenToNinePattern ?? 0;
  const visibility = NOTE_VISIBILITY_BUTTONS[ref];
  if (visibility !== undefined) return noteVisibilityIndex(options, visibility);
  const label = LABELS[ref];
  if (label !== undefined) return options[label.key] === label.on ? 1 : 0;
  const button = CYCLE_BUTTONS[ref];
  if (button === undefined) return undefined;
  return Math.max(0, button.choices.indexOf(options[button.key] ?? button.choices[0]));
}

/**
 * The play options a click on a beatoraja option button sets (`back`: Shift held, stepping back), as beatoraja's select
 * screen steps them; `undefined` for a button that sets none. The lane option buttons (42 / 43) step through the
 * options of the play mode `mode` names, from the current option's slot. The gauge buttons (40 / 41) step beatoraja's
 * six gauges, HS-FIX (55) its five references, and 330-332 switch the lane cover, the LIFT and HIDDEN+. KEY MODE
 * CONVERT (355) makes a chart 7 to 9, the one-player BATTLE or two-player play, one at a time.
 */
export function resolveBeatorajaOptionButton(
  act: number,
  options: Partial<PlayOptions>,
  back: boolean,
  mode: BeatorajaOptionButtonMode = {},
): Partial<PlayOptions> | undefined {
  const step = back ? -1 : 1;
  const random = RANDOM_BUTTONS[act];
  if (random !== undefined) {
    const choices = mode.pms === true ? PMS_RANDOM_OPTIONS : RANDOM_OPTIONS;
    return { [random]: choices[(randomSlot(options[random]) + step + choices.length) % choices.length]! };
  }
  if (act === DOUBLE_OPTION_BUTTON) {
    const next = nextChoice(DOUBLE_OPTIONS, DOUBLE_OPTIONS[doubleOptionIndex(options)]!, step);
    // BATTLE is KEY MODE CONVERT's: only the DOUBLE MIRROR takes its place, and that of 7 to 9.
    if (next.battleMode !== 'OFF') return { ...convertOptions(KEY_MODE_CONVERT.DOUBLE_MIRROR, options), ...next };
    return options.battleMode === 'TWO-PLAYER' ? { dpFlip: next.dpFlip } : { ...next };
  }
  if (act === KEY_MODE_CONVERT_BUTTON) return convertOptions((keyModeConvertIndex(options) + step + 4) % 4, options);
  if (act === BATTLE_BUTTON) {
    const { BATTLE, OFF } = KEY_MODE_CONVERT;
    return convertOptions(keyModeConvertIndex(options) === BATTLE ? OFF : BATTLE, options);
  }
  if (act === DOUBLE_MIRROR_SCRATCH_BUTTON) {
    // The scratch's side of the DOUBLE MIRROR; the play options have none while it is off.
    if (doubleOptionIndex(options) < 2) return {};
    return { battleMode: options.battleMode === 'BATTLE-AS' ? 'beatoraja:BATTLE' : 'BATTLE-AS' };
  }
  if (act === SEVEN_TO_NINE_BUTTON) {
    const pattern = ((options.sevenToNinePattern ?? 0) + step + 7) % 7;
    if (pattern === 0) return { sevenToNinePattern: 0 };
    return convertOptions(KEY_MODE_CONVERT.SEVEN_TO_NINE, {
      ...options,
      sevenToNinePattern: pattern as PlayOptions['sevenToNinePattern'],
    });
  }
  const visibility = NOTE_VISIBILITY_BUTTONS[act];
  if (visibility !== undefined) {
    const mode = HIDDEN_SUDDEN_CYCLE[(noteVisibilityIndex(options, visibility) + step + 4) % 4]!;
    if (options.laneCover !== false) return { [visibility]: mode };
    // Switched off, the cover hides the other side's mode too, which stays hidden.
    return { laneCover: true, hiddenSudden1P: 'OFF', hiddenSudden2P: 'OFF', [visibility]: mode };
  }
  const gauge = GAUGE_BUTTONS[act];
  if (gauge !== undefined)
    return { [gauge]: nextChoice(GAUGE_OPTIONS, GAUGE_OPTIONS[gaugeSlot(options[gauge])]!, step) };
  if (act === HS_FIX_BUTTON) {
    // CONSTANT scrolls from the main BPM too (`BeatorajaOptionIndexInput.hsFix`), so it steps on from there.
    const current = options.hsFix === 'CONSTANT' ? 'AVERAGE' : (options.hsFix ?? 'OFF');
    return { hsFix: nextChoice(HS_FIX_OPTIONS, current, step) };
  }
  if (act === LANE_COVER_BUTTON || act === HIDDEN_BUTTON) {
    const { sudden, hidden } = coverSwitches(options);
    return act === LANE_COVER_BUTTON ? coverOptions(!sudden, hidden) : coverOptions(sudden, !hidden);
  }
  if (act === LIFT_BUTTON) {
    const lift = !coverSwitches(options).lift;
    return { liftOn1P: lift, liftOn2P: lift };
  }
  if (act === EXTRA_NOTE_DEPTH_BUTTON) return { extraNoteDepth: ((options.extraNoteDepth ?? 0) + (back ? 3 : 1)) % 4 };
  const button = CYCLE_BUTTONS[act];
  if (button === undefined) return undefined;
  return { [button.key]: nextChoice(button.choices, options[button.key] ?? button.choices[0], step) };
}
