import type { ReplayPlay } from '../replay/format.ts';
import type { PlayerPlaySettings } from './engine-types.ts';
import { clampExtraNoteDepth } from './extra-note-modifier.ts';
import { clampLongNoteRate } from './long-note-modifier.ts';
import { clampLR2ManiaRate, type LR2ManiaChartRates } from './lr2-mania-chart.ts';
import { clampScrollRate, clampScrollSection } from './scroll-modifier.ts';

/**
 * The name of an option that changes the chart, or of a setting of one. This is the one list of them. An option added here
 * does not compile until it says which plays it matters in ({@link CHART_MODIFIER_OPTIONS}), and has a value when nobody
 * picked it ({@link resolveChartModifiers}), a place in a replay to be read back from
 * ({@link readRecordedChartModifiers}) and a decision about PRACTICE ({@link resolvePracticeChartModifiers}).
 */
export type ChartModifierOption =
  | 'battleMode'
  | 'dBattleScratch'
  | 'lr2ExtraMode'
  | 'lr2ExtraLevel'
  | 'lr2Mania'
  | 'extraNoteDepth'
  | 'extraNoteScratch'
  | 'longNoteModifier'
  | 'longNoteRate'
  | 'longNoteOverride'
  | 'mineModifier'
  | 'scrollModifier'
  | 'scrollSection'
  | 'scrollRate'
  | 'sevenToNinePattern'
  | 'sevenToNineType'
  | 'hRandomThresholdBPM';

/** Whether each option says something in a play: a setting such as a rate or a level does not while its option is off. */
const CHART_MODIFIER_OPTIONS: {
  readonly [Option in ChartModifierOption]: (modifiers: ChartModifiers) => boolean;
} = {
  battleMode: () => true,
  dBattleScratch: ({ battleMode }) => battleMode === 'D-BATTLE',
  lr2ExtraMode: () => true,
  lr2ExtraLevel: ({ lr2ExtraMode }) => lr2ExtraMode,
  lr2Mania: () => true,
  extraNoteDepth: () => true,
  extraNoteScratch: ({ extraNoteDepth }) => extraNoteDepth > 0,
  longNoteModifier: () => true,
  longNoteRate: ({ longNoteModifier }) => longNoteModifier.startsWith('ADD_'),
  longNoteOverride: () => true,
  mineModifier: () => true,
  scrollModifier: () => true,
  scrollSection: ({ scrollModifier }) => scrollModifier === 'ADD',
  scrollRate: ({ scrollModifier }) => scrollModifier === 'ADD',
  sevenToNinePattern: () => true,
  sevenToNineType: ({ sevenToNinePattern }) => sevenToNinePattern !== 0,
  hRandomThresholdBPM: ({ sevenToNinePattern }) => sevenToNinePattern !== 0,
};

/** The options that change the chart as a host passes them: what it leaves out is off. */
export type PickedChartModifiers = {
  readonly [Option in ChartModifierOption]?: PlayerPlaySettings[Option] | undefined;
};

/** The options that change the chart, all of them: what is off says so. */
export type ChartModifiers = {
  readonly [Option in ChartModifierOption]: NonNullable<PlayerPlaySettings[Option]>;
};

/** {@link PickedChartModifiers} with every option named, `undefined` for one that is left out. */
type EveryPickedModifier = { readonly [Option in ChartModifierOption]: PickedChartModifiers[Option] };

/** The options `picked` holds, on the scale each runs on, and off where it names none. */
export function resolveChartModifiers(picked: PickedChartModifiers = {}): ChartModifiers {
  return {
    battleMode: picked.battleMode ?? 'OFF',
    dBattleScratch: picked.dBattleScratch ?? false,
    lr2ExtraMode: picked.lr2ExtraMode ?? false,
    lr2ExtraLevel: picked.lr2ExtraLevel ?? 0,
    lr2Mania: resolveManiaRates(picked.lr2Mania),
    extraNoteDepth: clampExtraNoteDepth(picked.extraNoteDepth ?? 0),
    extraNoteScratch: picked.extraNoteScratch ?? false,
    longNoteModifier: picked.longNoteModifier ?? 'OFF',
    longNoteRate: clampLongNoteRate(picked.longNoteRate ?? 1),
    longNoteOverride: picked.longNoteOverride ?? 'AUTO',
    mineModifier: picked.mineModifier ?? 'OFF',
    scrollModifier: picked.scrollModifier ?? 'OFF',
    scrollSection: clampScrollSection(picked.scrollSection ?? 4),
    scrollRate: clampScrollRate(picked.scrollRate ?? 0.5),
    sevenToNinePattern: picked.sevenToNinePattern ?? 0,
    sevenToNineType: picked.sevenToNineType ?? 0,
    hRandomThresholdBPM: picked.hRandomThresholdBPM ?? 120,
  };
}

function resolveManiaRates(rates: PlayerPlaySettings['lr2Mania'] = {}): ChartModifiers['lr2Mania'] {
  return {
    addNotes: clampLR2ManiaRate(rates.addNotes),
    loudness: clampLR2ManiaRate(rates.loudness),
    addLongNotes: clampLR2ManiaRate(rates.addLongNotes),
    addMines: clampLR2ManiaRate(rates.addMines),
    ...(rates.seed !== undefined ? { seed: rates.seed } : {}),
  };
}

/** No option changes the chart. */
const NO_CHART_MODIFIERS = resolveChartModifiers();

/**
 * The options a recorded play ran with, to prepare its chart again: the reverse of `replayPlaySettings`, which records
 * them. An option the replay does not name was off.
 */
export function readRecordedChartModifiers(
  play: Pick<
    ReplayPlay,
    | 'battle'
    | 'lr2Extra'
    | 'lr2Mania'
    | 'extraNotes'
    | 'longNotes'
    | 'longNoteOverride'
    | 'mines'
    | 'scroll'
    | 'sevenToNine'
  >,
): ChartModifiers {
  const { battle, lr2Extra, extraNotes, longNotes, scroll, sevenToNine } = play;
  const scrollAddition = scroll?.modifier === 'ADD' ? scroll : undefined;
  const recorded: EveryPickedModifier = {
    battleMode: battle?.mode,
    dBattleScratch: battle?.scratch,
    lr2ExtraMode: lr2Extra !== undefined,
    lr2ExtraLevel: lr2Extra?.level,
    lr2Mania: play.lr2Mania,
    extraNoteDepth: extraNotes?.depth,
    extraNoteScratch: extraNotes?.scratch,
    longNoteModifier: longNotes?.modifier,
    longNoteRate: longNotes !== undefined && 'rate' in longNotes ? longNotes.rate : undefined,
    longNoteOverride: play.longNoteOverride,
    mineModifier: play.mines?.modifier,
    scrollModifier: scroll?.modifier,
    scrollSection: scrollAddition?.section,
    scrollRate: scrollAddition?.rate,
    sevenToNinePattern: sevenToNine?.pattern,
    sevenToNineType: sevenToNine?.type,
    hRandomThresholdBPM: sevenToNine?.thresholdBPM,
  };
  return resolveChartModifiers(recorded);
}

/**
 * The options a PRACTICE play runs with, of those picked. PRACTICE is a single play without chart modifiers under every
 * ruleset (#933), as beatoraja applies them only in PLAY / AUTOPLAY. 7 TO 9 is a key mode, which PRACTICE keeps.
 */
export function resolvePracticeChartModifiers(picked: ChartModifiers): ChartModifiers {
  return {
    battleMode: NO_CHART_MODIFIERS.battleMode,
    dBattleScratch: NO_CHART_MODIFIERS.dBattleScratch,
    lr2ExtraMode: NO_CHART_MODIFIERS.lr2ExtraMode,
    lr2ExtraLevel: NO_CHART_MODIFIERS.lr2ExtraLevel,
    lr2Mania: NO_CHART_MODIFIERS.lr2Mania,
    extraNoteDepth: NO_CHART_MODIFIERS.extraNoteDepth,
    extraNoteScratch: NO_CHART_MODIFIERS.extraNoteScratch,
    longNoteModifier: NO_CHART_MODIFIERS.longNoteModifier,
    longNoteRate: NO_CHART_MODIFIERS.longNoteRate,
    longNoteOverride: NO_CHART_MODIFIERS.longNoteOverride,
    mineModifier: NO_CHART_MODIFIERS.mineModifier,
    scrollModifier: NO_CHART_MODIFIERS.scrollModifier,
    scrollSection: NO_CHART_MODIFIERS.scrollSection,
    scrollRate: NO_CHART_MODIFIERS.scrollRate,
    sevenToNinePattern: picked.sevenToNinePattern,
    sevenToNineType: picked.sevenToNineType,
    hRandomThresholdBPM: picked.hRandomThresholdBPM,
  };
}

const CHART_MODIFIER_NAMES = Object.keys(CHART_MODIFIER_OPTIONS) as readonly ChartModifierOption[];

/**
 * The options of `modifiers`, without the settings that say nothing: those of an option that is off. Two plays that agree
 * on what is left have one chart.
 */
export function withoutIdleChartSettings(modifiers: ChartModifiers): Partial<ChartModifiers> {
  return Object.fromEntries(
    CHART_MODIFIER_NAMES.filter((name) => CHART_MODIFIER_OPTIONS[name](modifiers)).map((name) => [
      name,
      modifiers[name],
    ]),
  );
}

/**
 * The first option on which a chart prepared with `prepared` is not the one `picked` asks for, if any. An option `picked`
 * leaves out is taken as the chart has it, so a host that prepared the chart has nothing to say twice.
 */
export function findChartModifierMismatch(
  prepared: ChartModifiers,
  picked: PickedChartModifiers,
): ChartModifierOption | undefined {
  const named = Object.fromEntries(
    CHART_MODIFIER_NAMES.filter((name) => picked[name] !== undefined).map((name) => [name, picked[name]]),
  );
  const wanted = withoutIdleChartSettings(resolveChartModifiers({ ...prepared, ...named }));
  const applied = withoutIdleChartSettings(prepared);
  return CHART_MODIFIER_NAMES.find((name) => !isSameSetting(wanted[name], applied[name]));
}

/** Whether two values of one option are the same. The seed of LR2's generators is drawn, not picked. */
function isSameSetting(
  left: ChartModifiers[ChartModifierOption] | undefined,
  right: ChartModifiers[ChartModifierOption] | undefined,
): boolean {
  if (typeof left !== 'object' || typeof right !== 'object') return left === right;
  return MANIA_GENERATORS.every((generator) => left[generator] === right[generator]);
}

const MANIA_GENERATORS: readonly (keyof LR2ManiaChartRates)[] = ['addNotes', 'loudness', 'addLongNotes', 'addMines'];
