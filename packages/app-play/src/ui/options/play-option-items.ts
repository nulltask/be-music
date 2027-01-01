import {
  optionValueSources,
  qualifyGaugePick,
  qualifyPracticeGaugePick,
  resolveGaugeTypes,
  resolvePracticeGaugeTypes,
  RULESET_IDS,
  splitGaugePick,
  splitPracticeGaugePick,
  splitOptionSource,
  type GaugePick,
  type GaugeType,
  type RulesetId,
} from '@be-music/player-engine/ruleset';
import {
  formatGaugeLabel,
  isDuplicatedBattleChoice,
  laneCoversFromPlayOptions,
  resolveRandomModes,
  type LaneCoverState,
  type PlayOptionChoices,
  type PlayOptions,
  type PracticeGaugePick,
  type PracticeGaugeType,
  type RandomMode,
} from '@be-music/player-scene-model';

/** One choice of an Options dialog list: its label and the value it sets. */
export interface PlayOptionItem<T> {
  text: string;
  value: T;
  /** Shown dimmed and not selectable (`OptionChoice.disabled`). */
  disabled?: boolean;
}

/**
 * The choices a list offers: those `common` takes, or every one with `showAll`. The ones `selected`
 * stay in either case, so a list always shows what is picked.
 */
export function offeredItems<T>(
  items: readonly PlayOptionItem<T>[],
  common: (value: T) => boolean,
  selected: readonly T[],
  showAll: boolean,
): PlayOptionItem<T>[] {
  return items.filter((item) => showAll || common(item.value) || selected.includes(item.value));
}

/** The options {@link offeredPlayOptionItems} reads. */
export interface OfferedOptionsState {
  readonly judgeRuleset: RulesetId;
  readonly showAllOptions: boolean;
  readonly battleMode: PlayOptions['battleMode'];
  readonly practiceGauge: PracticeGaugePick;
  readonly gauge: GaugePick;
  readonly gauge2P: GaugePick;
  readonly random1P: RandomMode;
  readonly random2P: RandomMode;
}

/** The play options whose lists leave some choices out. */
type NarrowedOption = 'battleMode' | 'practiceGauge' | 'random1P' | 'random2P' | 'gauge1P' | 'gauge2P';

/**
 * The choices offered of each play option that leaves some out: the common ones and the one picked, or all of them with
 * "Show all options". The Options dialog and the select screen's own controls both offer these.
 */
export function offeredPlayOptionItems(state: OfferedOptionsState): {
  readonly [K in NarrowedOption]: PlayOptionItem<PlayOptions[K]>[];
} {
  const { judgeRuleset: ruleset, showAllOptions: showAll, battleMode, practiceGauge, gauge, gauge2P } = state;
  const lanes = (selected: RandomMode, duplicatedBattle1P: boolean): PlayOptionItem<RandomMode>[] =>
    offeredItems(
      laneOptionItems(ruleset, duplicatedBattle1P),
      (mode) => isCommonLaneOption(mode, ruleset),
      [selected],
      showAll,
    );
  const gauges = gaugeItems(ruleset, [gauge, gauge2P]);
  return {
    battleMode: offeredItems(
      battleModeItems(ruleset),
      (mode) => isCommonBattleMode(mode, ruleset),
      [battleMode],
      showAll,
    ),
    practiceGauge: offeredItems(practiceGaugeItems(ruleset, practiceGauge), isCommonGauge, [practiceGauge], showAll),
    random1P: lanes(state.random1P, isDuplicatedBattleChoice(battleMode)),
    random2P: lanes(state.random2P, false),
    gauge1P: offeredItems(gauges, isCommonGauge, [gauge], showAll),
    gauge2P: offeredItems(gauges, isCommonGauge, [gauge2P], showAll),
  };
}

/** {@link offeredPlayOptionItems} as the values alone, for the select screen's own controls. */
export function offeredPlayOptionChoices(
  state: OfferedOptionsState,
): Required<Pick<PlayOptionChoices, NarrowedOption>> {
  const items = offeredPlayOptionItems(state);
  const values = <T>(list: readonly PlayOptionItem<T>[]): T[] => list.map((item) => item.value);
  return {
    battleMode: values(items.battleMode),
    practiceGauge: values(items.practiceGauge),
    random1P: values(items.random1P),
    random2P: values(items.random2P),
    gauge1P: values(items.gauge1P),
    gauge2P: values(items.gauge2P),
  };
}

/** Whether a lane option is offered without `showAll`: S-RANDOM is the judge ruleset's own. */
export function isCommonLaneOption(mode: RandomMode, ruleset: RulesetId): boolean {
  return (
    ['OFF', 'MIRROR', 'RANDOM', 'R-RANDOM'].includes(mode) ||
    mode === (ruleset === 'beatoraja' ? 'beatoraja:S-RANDOM' : 'lr2:S-RANDOM')
  );
}

/** The BATTLE of each judge ruleset; plugout's two-player play is LR2's. */
const OWN_BATTLE: Readonly<Record<RulesetId, PlayOptions['battleMode']>> = {
  lr2: 'TWO-PLAYER',
  beatoraja: 'beatoraja:BATTLE',
  dx: 'dx:BATTLE',
  plugout: 'TWO-PLAYER',
};

/** Whether a battle mode is offered without `showAll`. */
export function isCommonBattleMode(mode: PlayOptions['battleMode'], ruleset: RulesetId): boolean {
  return mode === 'OFF' || mode === 'D-BATTLE' || mode === OWN_BATTLE[ruleset];
}

/** Whether a gauge is offered without `showAll`: the judge ruleset's own, which no source qualifies. */
export function isCommonGauge(pick: GaugePick | PracticeGaugePick): boolean {
  return !pick.includes(':');
}

/** The judge rulesets "Judgment windows" offers; plugout only with `showAll` or while it is `selected`. */
export function rulesetItems(selected: RulesetId, showAll: boolean): PlayOptionItem<RulesetId>[] {
  return offeredItems(
    RULESET_IDS.map((value) => ({ text: SOURCE_LABELS[value], value })),
    (value) => value !== 'plugout',
    [selected],
    showAll,
  );
}

/** How the Options dialog names each source. */
const SOURCE_LABELS: Readonly<Record<RulesetId, string>> = {
  lr2: 'LR2',
  beatoraja: 'beatoraja',
  dx: 'DX Mode',
  plugout: 'plugout',
};

/** The source of each lane option only one source defines (ADR 0019's registry, as the Options dialog groups them). */
const LANE_OPTION_SOURCES: Readonly<Record<string, RulesetId>> = {
  'R-RANDOM': 'beatoraja',
  SPIRAL: 'beatoraja',
  'H-RANDOM': 'beatoraja',
  'ALL-SCR': 'beatoraja',
  'RANDOM-EX': 'beatoraja',
  'S-RANDOM-EX': 'beatoraja',
  RANDOM_PLAYABLE: 'beatoraja',
  S_RANDOM_PLAYABLE: 'beatoraja',
  SCATTER: 'lr2',
  'SCATTER-CORRECTED': 'lr2',
  'S-RANDOM-CORRECTED': 'lr2',
  'CONVERGE-CORRECTED': 'lr2',
  'SYNCHRONIZE-RANDOM': 'dx',
  'SYMMETRY-RANDOM': 'dx',
};

/** How the Options dialog spells a lane option's name. */
const LANE_OPTION_NAMES: Readonly<Record<string, string>> = {
  'SCATTER-CORRECTED': 'SCATTER 9KEY corrected',
  'S-RANDOM-CORRECTED': 'S-RANDOM 9KEY corrected',
  'CONVERGE-CORRECTED': 'CONVERGE corrected',
  RANDOM_PLAYABLE: 'RANDOM PLAYABLE',
  S_RANDOM_PLAYABLE: 'S-RANDOM PLAYABLE',
  'SYNCHRONIZE-RANDOM': 'SYNCHRONIZE RANDOM',
  'SYMMETRY-RANDOM': 'SYMMETRY RANDOM',
};

/** The sources in the order the Options dialog groups them: the judge ruleset's own first. */
function sourceOrder(ruleset: RulesetId): RulesetId[] {
  return [ruleset, ...RULESET_IDS.filter((source) => source !== ruleset)];
}

/**
 * The source a lane option value comes from; `undefined` for OFF, MIRROR and RANDOM, which every source defines alike.
 */
export function laneOptionSource(mode: RandomMode): RulesetId | undefined {
  return splitOptionSource(mode).source ?? LANE_OPTION_SOURCES[mode];
}

/** The sources that define a lane option value as it runs: its source, and those sharing it (AC's S-RANDOM is LR2's). */
function laneOptionSources(mode: RandomMode): readonly RulesetId[] {
  const shared = optionValueSources(mode);
  if (shared.length > 0) return shared;
  const source = laneOptionSource(mode);
  return source === undefined ? [] : [source];
}

/**
 * The Options dialog's lane options under `ruleset`, grouped by source (ADR 0019): OFF, MIRROR and RANDOM, then the judge
 * ruleset's own source's options, then the other sources'. Each source-specific option names its sources, so
 * `lr2:S-RANDOM` reads `S-RANDOM (LR2 / DX Mode)` and `beatoraja:S-RANDOM` reads `S-RANDOM (beatoraja)`; a shared one sits
 * in the group of the first source in that order.
 */
export function laneOptionItems(ruleset: RulesetId, duplicatedBattle1P = false): PlayOptionItem<RandomMode>[] {
  const modes = resolveRandomModes(ruleset, duplicatedBattle1P);
  const order = sourceOrder(ruleset);
  const item = (mode: RandomMode): PlayOptionItem<RandomMode> => {
    const sources = laneOptionSources(mode);
    const name = splitOptionSource(mode).name;
    const text = LANE_OPTION_NAMES[name] ?? name;
    const label = sources.map((source) => SOURCE_LABELS[source]).join(' / ');
    return { text: sources.length === 0 ? text : `${text} (${label})`, value: mode };
  };
  const group = (mode: RandomMode): RulesetId | undefined =>
    order.find((source) => laneOptionSources(mode).includes(source));
  return [
    ...modes.filter((mode) => group(mode) === undefined),
    ...order.flatMap((source) => modes.filter((mode) => group(mode) === source)),
  ].map(item);
}

/**
 * The Options dialog's battle and conversion modes under `ruleset`, grouped by source like the lane options. BATTLE names
 * LR2's two-player play (`TWO-PLAYER`, offered under every ruleset; That-Which-Must-Not-Be-Named calls it 2P PLAY) and
 * the beatoraja and That-Which-Must-Not-Be-Named one-player copies (`beatoraja:BATTLE`, `dx:BATTLE`), so each
 * carries its source. COUPLE stays with LR2 rules.
 */
export function battleModeItems(ruleset: RulesetId): PlayOptionItem<PlayOptions['battleMode']>[] {
  const groups: Record<RulesetId, PlayOptionItem<PlayOptions['battleMode']>[]> = {
    lr2: [
      ...(ruleset === 'dx' ? [] : [{ text: 'BATTLE (LR2)', value: 'TWO-PLAYER' as const }]),
      ...(ruleset === 'lr2' ? [{ text: 'COUPLE (LR2)', value: 'COUPLE' as const }] : []),
      { text: 'D-BATTLE (LR2)', value: 'D-BATTLE' },
      { text: 'SP TO DP (LR2)', value: 'SP-TO-DP' },
      { text: 'SP TO DP corrected (LR2)', value: 'SP-TO-DP-CORRECTED' },
    ],
    beatoraja: [
      { text: 'BATTLE (beatoraja)', value: 'beatoraja:BATTLE' },
      { text: 'BATTLE AS (beatoraja)', value: 'BATTLE-AS' },
    ],
    dx: [
      { text: 'BATTLE (DX Mode)', value: 'dx:BATTLE' },
      ...(ruleset === 'dx' ? [{ text: '2P PLAY (DX Mode)', value: 'TWO-PLAYER' as const }] : []),
    ],
    // plugout's two-player play is LR2's BATTLE, listed under LR2.
    plugout: [],
  };
  return [
    { text: 'OFF', value: 'OFF' },
    { text: 'CHART HEADER', value: 'AUTO' },
    ...sourceOrder(ruleset).flatMap((source) => groups[source]),
  ];
}

/** plugout's names for its gauges (the select skin's NORMAL / HARD / HAZARD / EASY and their EX variants). */
const PLUGOUT_GAUGE_NAMES: Partial<Readonly<Record<GaugeType, string>>> = {
  GROOVE: 'NORMAL',
  DEATH: 'HAZARD',
  'EX-GROOVE': 'EXNORMAL',
  'EX-HARD': 'EXHARD',
  'EX-DEATH': 'EXHAZARD',
  'EX-EASY': 'EX EASY',
};

/** The gauges each source names other than {@link formatGaugeLabel} does. */
const GAUGE_NAMES: Readonly<Record<RulesetId, Readonly<Partial<Record<GaugeType, string>>>>> = {
  lr2: { 'ASSIST-EASY': 'ASSIST EASY' },
  beatoraja: { 'ASSIST-EASY': 'ASSIST EASY', GROOVE: 'NORMAL', DEATH: 'HAZARD' },
  dx: { 'ASSIST-EASY': 'ASSISTED EASY', GROOVE: 'NORMAL' },
  plugout: PLUGOUT_GAUGE_NAMES,
};

/** A gauge's name as its source spells it: beatoraja's and AC's GROOVE is NORMAL, beatoraja's DEATH its HAZARD. */
function gaugeName(source: RulesetId, type: GaugeType): string {
  return GAUGE_NAMES[source][type] ?? formatGaugeLabel(type) ?? type;
}

/**
 * The Options dialog's gauges under `ruleset`, grouped by source like the lane options (ADR 0019, #1171): the judge
 * ruleset's own gauges as bare values, then each other source's gauges as qualified picks named with their source, so
 * `lr2:HARD` reads `HARD (LR2)` under beatoraja. A qualified pick keeps its source's gauge whichever ruleset judges.
 *
 * `selected` are the picks the dialog holds. One qualified with the judge ruleset itself (`lr2:HARD` under LR2, kept
 * across a ruleset change) plays as the bare gauge does, so it is listed after the own gauges only while it is selected.
 */
export function gaugeItems(ruleset: RulesetId, selected: readonly GaugePick[] = []): PlayOptionItem<GaugePick>[] {
  const qualified = (source: RulesetId, type: GaugeType): PlayOptionItem<GaugePick> => ({
    text: `${gaugeName(source, type)} (${SOURCE_LABELS[source]})`,
    value: qualifyGaugePick(source, type),
  });
  const kept = resolveGaugeTypes(ruleset).filter((type) =>
    selected.some((pick) => {
      const parts = splitGaugePick(pick);
      return parts?.source === ruleset && parts.type === type;
    }),
  );
  return [
    ...resolveGaugeTypes(ruleset).map((type) => ({ text: gaugeName(ruleset, type), value: type })),
    ...kept.map((type) => qualified(ruleset, type)),
    ...sourceOrder(ruleset)
      .slice(1)
      .flatMap((source) => resolveGaugeTypes(source).map((type) => qualified(source, type))),
  ];
}

/** {@link gaugeItems} for the dialog's state, as a select's label-to-value choices. */
export function gaugeChoices(state: {
  judgeRuleset: RulesetId;
  gauge: GaugePick;
  gauge2P: GaugePick;
}): Record<string, GaugePick> {
  return Object.fromEntries(
    gaugeItems(state.judgeRuleset, [state.gauge, state.gauge2P]).map((item) => [item.text, item.value]),
  );
}

/** How the Options dialog spells each PRACTICE gauge id. */
const PRACTICE_GAUGE_NAMES: Readonly<Partial<Record<PracticeGaugeType, string>>> = {
  'ASSIST-EASY': 'ASSIST EASY',
  'ASSISTED-EASY': 'ASSISTED EASY',
  CLASS: 'GRADE',
  EXCLASS: 'EX GRADE',
  EXHARDCLASS: 'EXHARD GRADE',
};

/** A PRACTICE gauge's name as its source spells it (LR2's DEATH is its HAZARD). */
function practiceGaugeName(source: RulesetId, type: PracticeGaugeType): string {
  return source === 'lr2' && type === 'DEATH'
    ? 'HAZARD'
    : (PRACTICE_GAUGE_NAMES[type] ?? formatGaugeLabel(type) ?? type);
}

/**
 * PRACTICE's GAUGE TYPE under `ruleset`, grouped by source like the play's gauges (ADR 0019): the judge ruleset's own
 * gauges (#933) as bare values, named as that ruleset names them, then each other source's PRACTICE gauges as qualified
 * picks named with their source (`ASSIST EASY (beatoraja)` under LR2), which keep that source's gauge.
 *
 * `selected` is the pick the dialog holds: one qualified with the judge ruleset itself (kept across a ruleset change)
 * plays as the bare gauge does, so it is listed after the own gauges only while it is selected.
 */
export function practiceGaugeItems(
  ruleset: RulesetId,
  selected?: PracticeGaugePick,
): PlayOptionItem<PracticeGaugePick>[] {
  const qualified = (source: RulesetId, type: PracticeGaugeType): PlayOptionItem<PracticeGaugePick> => ({
    text: `${practiceGaugeName(source, type)} (${SOURCE_LABELS[source]})`,
    value: qualifyPracticeGaugePick(source, type),
  });
  const kept = splitPracticeGaugePick(selected);
  return [
    ...resolvePracticeGaugeTypes(ruleset).map((type) => ({ text: practiceGaugeName(ruleset, type), value: type })),
    ...(kept?.source === ruleset ? [qualified(ruleset, kept.type)] : []),
    ...sourceOrder(ruleset)
      .slice(1)
      .flatMap((source) => resolvePracticeGaugeTypes(source).map((type) => qualified(source, type))),
  ];
}

/** LR2 and plugout have no ASSIST EASY (the engine reads it as EASY), so their lowest choice is EASY. */
const BOTTOM_SHIFTABLE_GAUGES: Readonly<Record<RulesetId, readonly PlayOptions['bottomShiftableGauge'][]>> = {
  lr2: ['EASY', 'GROOVE'],
  beatoraja: ['ASSIST-EASY', 'EASY', 'GROOVE'],
  dx: ['ASSIST-EASY', 'EASY', 'GROOVE'],
  plugout: ['EASY', 'GROOVE'],
};

/** The lowest auto-shift gauge under `ruleset`, named as the ruleset's own gauges (#933). */
export function bottomShiftableGaugeItems(ruleset: RulesetId): PlayOptionItem<PlayOptions['bottomShiftableGauge']>[] {
  return BOTTOM_SHIFTABLE_GAUGES[ruleset].map((value) => ({ text: gaugeName(ruleset, value), value }));
}

/**
 * The SUDDEN+ and HIDDEN+ covers the menu's Effect, Lane cover and Cover height set, for a running play to take as a
 * `cover-set`. The LIFT stays the play's own, so it is left out.
 */
export function menuLaneCovers(
  options: Pick<PlayOptions, 'hiddenSudden1P' | 'hiddenSudden2P' | 'shutter' | 'laneCover'>,
): Pick<LaneCoverState, 'side' | 'sudden' | 'suddenOn' | 'hidden' | 'hiddenOn'>[] {
  return laneCoversFromPlayOptions(options, ['1P', '2P']).map(({ side, sudden, suddenOn, hidden, hiddenOn }) => ({
    side,
    sudden,
    suddenOn,
    hidden,
    hiddenOn,
  }));
}

/**
 * nanasigroove's NOTES choices for the bar under the cursor. A course keeps one key mode, so a course stage leaves COPY
 * out and DBLCOPY keeps its DOUBLE (ADR 0035): on a course bar COPY and DBLCOPY are shown but cannot be picked, while
 * DOUBLE, which a stage still plays, stays offered. A pick made on a chart bar is kept, so it returns with the chart.
 */
export function crazyNotesItems(course: boolean): PlayOptionItem<PlayOptions['crazyNotes']>[] {
  return [
    { text: 'OFF', value: 'OFF' },
    { text: 'DOUBLE', value: 'DOUBLE' },
    { text: 'COPY', value: 'COPY', ...(course ? { disabled: true } : {}) },
    { text: 'DBLCOPY', value: 'DBLCOPY', ...(course ? { disabled: true } : {}) },
  ];
}
