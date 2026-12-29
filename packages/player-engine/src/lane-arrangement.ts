/**
 * A live play's lane arrangement, applied to a prepared chart in place: DP FLIP, the BATTLE arrangements, each side's
 * lane option (RANDOM, S-RANDOM, …), a chart's ALL / ALL+ shuffle (#844) and M-RAN (#774), in that order. A replay does
 * not come here: its recorded notes already hold the arrangement.
 *
 * Every draw comes from a side's seed through Java's `Random`, or from the `random` the caller passes, so the
 * arrangement is reproducible from the seeds it returns.
 */
import { linkJudgedZones } from './core/judged-zones.ts';
import { PLAY_MODE_LAYOUTS, type ChartPlayVariant } from '@be-music/chart-model';
import { isOnePlayerBattleMode } from './core/battle-mode.ts';
import type { PreparedPlaybackChartData } from './core/bootstrap.ts';
import { arrangeChartPlayLanes } from './core/chart-play-lanes.ts';
import type { ChartPlayArrangement, ChartPlaySelection } from './core/chart-play-options.ts';
import { resolveConditionalPlayBlocks } from './core/conditional-play.ts';
import { resolveLaneOptionChannels } from './core/lane-layout.ts';
import { collectLR2SortObjects } from './lane-lr2-sort-objects.ts';
import { createBeatorajaLaneRandom, parseLaneRandomSeed } from './lane-random-source.ts';
import {
  applyBattleRandomMode,
  applyRandomMode,
  flipDPChannel,
  M_RAN_RANDOM_MODES,
  pairTwoPlayerTwins,
  type RandomModeOptions,
  usesLR2DoubleRandom,
  usesLR2Scratch,
} from './lane-random-mode.ts';
import type { RulesetId } from './ruleset/definitions.ts';
import { resolveOptionSource } from './ruleset/option-source.ts';

/** The inputs of {@link arrangeChartLanes}. */
export interface ChartLaneArrangementOptions {
  /** The lane and mine selection after the chart's own options replaced the player's (`applyChartPlayOptions`). */
  readonly selection: ChartPlaySelection;
  /** A chart's ALL / ALL+ shuffle across both sides (`applyChartPlayOptions`). */
  readonly crossSide?: ChartPlayArrangement<ChartPlaySelection>['crossSide'];
  readonly ruleset?: RulesetId;
  /** The player's DP FLIP. */
  readonly dpFlip?: boolean;
  /** The battle mode the player picked; the prepared chart holds the effective one. */
  readonly battleMode?: string;
  /** Each side's lane random seed (`-1` draws a new one). */
  readonly randomSeed1P?: string;
  readonly randomSeed2P?: string;
  readonly hRandomThresholdBPM?: number;
  /** Whether the chart is a course stage (LR2 sorts it without the implicit BGA object). */
  readonly course?: boolean;
  /** The draws no seed covers: a new seed for `-1`, PMS RANDOM_PLAYABLE and the M-RAN pass. */
  readonly random: () => number;
}

/** The seeds the arrangement drew from, which the play records. */
export interface ChartLaneArrangementResult {
  readonly seeds: { p1?: string; p2?: string };
}

type LaneSide = '1P' | '2P';

/** The battle modes that copy one SP chart onto both sides: each copy keeps a 2P source channel. */
function isDuplicatedBattle(mode: string | undefined): boolean {
  return isOnePlayerBattleMode(mode) || mode === 'BATTLE-AS' || mode === 'D-BATTLE';
}

const DOUBLE_PLAY_VARIANTS: readonly string[] = ['10', '14', '48'];

/**
 * Arranges `prepared`'s notes, mines and invisible notes in place for a live play, and returns the lane random seeds it
 * drew from.
 */
export function arrangeChartLanes(
  prepared: PreparedPlaybackChartData,
  options: ChartLaneArrangementOptions,
): ChartLaneArrangementResult {
  const { selection: lanes } = options;
  const ruleset = options.ruleset ?? 'lr2';
  // Both pedal encodings have one seven-key side and a dedicated, fixed pedal.
  const pedal = prepared.laneDisplayMode === 'FOOTPEDAL';
  const playVariant = pedal ? '7' : prepared.resolvedChart.playVariant;
  // KaleidBeat dummy taps and long notes take the lane options with the notes, placed as invisible objects are.
  const invisibleObjects =
    prepared.dummyNotes === undefined
      ? prepared.invisibleNotes
      : [...prepared.invisibleNotes, ...prepared.dummyNotes].sort((left, right) => left.seconds - right.seconds);
  const arrays = [prepared.notes, prepared.landmineNotes, invisibleObjects] as Array<Array<{ channel: string }>>;
  const [notes, mines, invisibles] = arrays as [
    Array<{ channel: string }>,
    Array<{ channel: string }>,
    Array<{ channel: string }>,
  ];
  const battleDuplicated = isDuplicatedBattle(prepared.battleMode ?? 'OFF');
  const dpFlipped = !pedal && applyDPFlip(prepared, options, battleDuplicated, arrays);
  const seeds: { p1?: string; p2?: string } = {};
  const laneChannels = (side: LaneSide) => resolveLaneOptionChannels(side, playVariant, prepared.laneBindings);
  const laneRandom = (side: LaneSide): (() => number) =>
    resolveLaneRandom(side, laneChannels(side).length > 0, options, seeds);

  // Arrange each side independently at chart preparation. LR2 can include the scratch in its draw.
  const battleRandom =
    lanes.random1P === 'SYNCHRONIZE-RANDOM' || lanes.random1P === 'SYMMETRY-RANDOM' ? lanes.random1P : undefined;
  // Two players with the same lane option play one arrangement: LR2 copies 1P's lanes after shuffling them
  // (`battle == 1 && random[0] == random[1]`), as That-Which-Must-Not-Be-Named does for two players' equal options.
  const twoPlayer = prepared.battleMode === 'TWO-PLAYER' || prepared.battleMode === 'COUPLE';
  // A DP chart's two players (LR2 COUPLE) keep their own sides.
  const copied =
    prepared.battleMode === 'TWO-PLAYER' &&
    (prepared.battleSourceVariant === '5' || prepared.battleSourceVariant === '7');
  const twins =
    twoPlayer && copied && (lanes.random1P ?? 'OFF') === (lanes.random2P ?? 'OFF')
      ? pairTwoPlayerTwins([prepared.notes, prepared.landmineNotes, prepared.invisibleNotes])
      : undefined;
  // Outside a BATTLE chart the source does not offer these; they leave the chart unchanged.
  if (battleRandom && battleDuplicated)
    applyBattleRandomMode(battleRandom, laneChannels('1P'), laneChannels('2P'), laneRandom('1P'), ...arrays);

  const lr2Sort = collectLR2SortInput(prepared, lanes, ruleset, playVariant, options.course === true, arrays);
  const conditionalBlocks = resolveConditionalPlayBlocks(
    prepared.resolvedChart.source.prepared?.conditionalBlocks ?? [],
    prepared.resolvedChart,
  );
  for (const side of ['1P', '2P'] as const) {
    const first = side === '1P';
    if (pedal && !first) continue;
    const selected = (first ? lanes.random1P : lanes.random2P) ?? 'OFF';
    applyRandomMode(
      notes,
      laneChannels(side),
      battleRandom || (!first && twins) ? 'OFF' : selected,
      laneRandom(side),
      {
        ruleset,
        hRandomThresholdBPM: options.hRandomThresholdBPM,
        fixedLane: first ? lanes.randomFixedLane1P : lanes.randomFixedLane2P,
        lr2RandomScratch: first ? lanes.lr2RandomScratch1P : lanes.lr2RandomScratch2P,
        lr2ScratchSourceVariant: prepared.battleSourceVariant,
        scratch: playVariant === '9' ? undefined : first ? '16' : '26',
        scratchLanes: resolveScratchLanes(side, playVariant),
        doublePlay: DOUBLE_PLAY_VARIANTS.includes(playVariant),
        side,
        flipped: dpFlipped,
        playVariant,
        conditionalBlocks,
        ...lr2Sort,
      },
      mines,
      invisibles,
    );
  }
  // Chart ALL / ALL+ (#844): one shuffle across both sides' keys, with ALL+ their scratch lanes too. It is
  // nanasigroove's, drawn as the engine draws it for every host and judge ruleset, not through an LR2 or beatoraja
  // lane option (#1245).
  if (options.crossSide !== undefined)
    arrangeChartPlayLanes(
      arrays,
      options.crossSide.scratch ? 'ALL+' : 'ALL',
      playVariant,
      laneRandom('1P'),
      prepared.laneBindings,
    );
  if (twoPlayer) {
    for (const [second, first] of twins ?? []) second.channel = `2${first.channel.slice(1)}`;
    // M-RAN mirrors a player's side after its RANDOM-type option, under every ruleset with two-player play (#774).
    for (const side of ['1P', '2P'] as const) {
      // The lane option in force (the chart's RANDOM replaces the player's, #844), by name without its source.
      const mode = resolveOptionSource((side === '1P' ? lanes.random1P : lanes.random2P) ?? 'OFF', ruleset).name;
      if ((side === '1P' ? lanes.mRan1P : lanes.mRan2P) && M_RAN_RANDOM_MODES.has(mode))
        applyRandomMode(notes, laneChannels(side), 'MIRROR', options.random, {}, mines, invisibles);
    }
  }
  // The lanes moved: a judged FREE ZONE is played on the scratch lane beside its column as it is now.
  linkJudgedZones(prepared);
  return { seeds };
}

/**
 * DP FLIP — swaps the 1P and 2P channels in place, mines and invisible notes with the notes so they stay on the same
 * visual lane. Returns whether it flipped.
 *
 * A duplicated BATTLE chart has identical sides, and a chart that copied itself onto the 2P side (#932) authored both
 * sides: neither flips. LR2 decides DP FLIP on the source chart's key mode (OpenLR2 `LR2f.cpp` L27318): SP TO DP never
 * flips its doubled chart, and a DP-TO-SP merge flips every note onto the 2P side, out of reach. The corrected SP TO DP
 * leaves the merge unflipped (#1084).
 */
function applyDPFlip(
  prepared: PreparedPlaybackChartData,
  options: ChartLaneArrangementOptions,
  battleDuplicated: boolean,
  arrays: ReadonlyArray<Array<{ channel: string }>>,
): boolean {
  const chartCopied = prepared.chartNotes === 'COPY' || prepared.chartNotes === 'DBLCOPY';
  const flipVariant =
    prepared.battleMode === 'SP-TO-DP'
      ? options.battleMode === 'SP-TO-DP-CORRECTED'
        ? undefined
        : prepared.battleSourceVariant
      : prepared.resolvedChart.playVariant;
  const flipped =
    options.dpFlip === true &&
    !battleDuplicated &&
    !chartCopied &&
    flipVariant !== undefined &&
    DOUBLE_PLAY_VARIANTS.includes(flipVariant);
  if (!flipped) return false;
  for (const array of arrays) for (const object of array) object.channel = flipDPChannel(object.channel);
  // A FREE ZONE column changes sides with its notes, or they would play and record as long notes.
  prepared.activeFreeZoneChannels = new Set([...prepared.activeFreeZoneChannels].map(flipDPChannel));
  return true;
}

/**
 * A side's lane random. Every lane random draws from the side's seed through Java's `Random`, as beatoraja's modifiers
 * do, whatever the judge rules and the option's source (#933): the seed reproduces the arrangement and is recorded with
 * the play. A side without lanes draws nothing from a seed.
 */
function resolveLaneRandom(
  side: LaneSide,
  hasLanes: boolean,
  options: ChartLaneArrangementOptions,
  seeds: { p1?: string; p2?: string },
): () => number {
  if (!hasLanes) return options.random;
  const picked = side === '1P' ? options.randomSeed1P : options.randomSeed2P;
  const seed = parseLaneRandomSeed(picked ?? '-1');
  if (seed === undefined) throw new RangeError('Invalid lane random seed.');
  const resolvedSeed = seed === '-1' ? String(Math.floor(options.random() * 16777216)) : seed;
  seeds[side === '1P' ? 'p1' : 'p2'] = resolvedSeed;
  // The upstream chart-wide PMS playable randomizer ignores its modifier seed.
  const mode = side === '1P' ? options.selection.random1P : options.selection.random2P;
  return mode === 'RANDOM_PLAYABLE' ? options.random : createBeatorajaLaneRandom(resolvedSeed);
}

/** A side's scratch lanes in slot order, which the scratch-inclusive options draw into; none in PMS. */
function resolveScratchLanes(side: LaneSide, playVariant: ChartPlayVariant): string[] {
  if (playVariant === '9') return [];
  return PLAY_MODE_LAYOUTS[playVariant].lanes
    .filter((lane) => lane.side === side && lane.kind !== 'key')
    .sort((a, b) => a.slot - b.slot)
    .map((lane) => lane.channel);
}

/**
 * The sort input LR2's double-play and scratch-inclusive options draw with — the chart's non-lane objects and each
 * object's channel before either side's option — when either side's option needs it.
 */
function collectLR2SortInput(
  prepared: PreparedPlaybackChartData,
  lanes: ChartPlaySelection,
  ruleset: RulesetId,
  playVariant: ChartPlayVariant,
  course: boolean,
  arrays: ReadonlyArray<ReadonlyArray<{ channel: string }>>,
): Pick<RandomModeOptions, 'lr2Objects' | 'sourceChannels'> {
  const usesLR2Sort = [
    { mode: lanes.random1P, includeScratch: lanes.lr2RandomScratch1P },
    { mode: lanes.random2P, includeScratch: lanes.lr2RandomScratch2P },
  ].some(({ mode, includeScratch }) => {
    const selectedMode = mode ?? 'OFF';
    return (
      (playVariant === '14' && usesLR2DoubleRandom(selectedMode, ruleset)) ||
      (includeScratch === true &&
        usesLR2Scratch(selectedMode, playVariant, ruleset) &&
        ['S-RANDOM', 'SCATTER', 'CONVERGE'].includes(resolveOptionSource(selectedMode, ruleset).name))
    );
  });
  if (!usesLR2Sort) return {};
  return {
    lr2Objects: collectLR2SortObjects(prepared.resolvedChart, course),
    sourceChannels: new Map(arrays.flat().map((object) => [object, object.channel])),
  };
}
