/**
 * The lane options' chart permutations (#1086 and ADR 0019): MIRROR, RANDOM and its variants, S-RANDOM, SCATTER,
 * CONVERGE and the battle arrangements, applied in place to one side's lanes. Every draw comes from the `rng` the caller
 * passes, so the same seed always gives the same arrangement.
 */
import type { ChartPlayVariant } from '@be-music/chart-model';
import type { BeMusicEvent } from '@be-music/chart-source';
import { drawBranchLanes, LaneRoomError, resolveLaneBranchPath, type LaneBranchBlock } from './lane-branches.ts';
import { randomizeLR2ConvergeNotes } from './lane-converge.ts';
import type { LR2SortObject } from './lane-lr2-double.ts';
import { randomizePMSPlayableLanes } from './lane-pms-random.ts';
import {
  randomizeAllScratchNotes,
  randomizeHRandomNotes,
  randomizePMSConvergeNotes,
  randomizePMSPlayableNotes,
  randomizeSpiralNotes,
  randomizeSRandomNotes,
  type SRandomNote,
} from './lane-random.ts';
import { drawLaneRandomIndex } from './lane-random-source.ts';
import { randomizeLR2ScatterNotes } from './lane-scatter.ts';
import type { RulesetId } from './ruleset/definitions.ts';
import { resolveOptionSource } from './ruleset/option-source.ts';
import { toMicroseconds } from './microseconds.ts';

/**
 * Swaps a BMS channel's side digit (1↔2) so a 1P-side channel becomes its 2P-side counterpart and vice versa. Used to
 * apply DP FLIP at chart-prepare time. Non-side channels (BGM, BGA, any single-character channel) pass through
 * unchanged.
 */
export function flipDPChannel(channel: string): string {
  if (channel.length !== 2) return channel;
  const side = channel[0];
  const lane = channel[1]!;
  if (side === '1') return '2' + lane;
  if (side === '2') return '1' + lane;
  return channel;
}

/** Whether `mode` runs LR2's double-play draw (S-RANDOM, CONVERGE), which sorts with the chart's non-lane objects. */
export function usesLR2DoubleRandom(mode: string, ruleset: RulesetId): boolean {
  const { name, source } = resolveOptionSource(mode, ruleset);
  return source === 'lr2' && (name === 'CONVERGE' || name === 'S-RANDOM');
}

/** Whether LR2's scratch-inclusive option takes `mode` on `variant`'s key mode (5 / 7 / 10 / 14 KEY). */
export function usesLR2Scratch(mode: string, variant: ChartPlayVariant | undefined, ruleset: RulesetId): boolean {
  if (variant !== '5' && variant !== '7' && variant !== '10' && variant !== '14') return false;
  const { name, source } = resolveOptionSource(mode, ruleset);
  return (
    name === 'MIRROR' ||
    name === 'RANDOM' ||
    name === 'SCATTER' ||
    (source === 'lr2' && (name === 'S-RANDOM' || name === 'CONVERGE'))
  );
}

/** How {@link applyRandomMode} draws: the judge ruleset, the side and key mode, and LR2's scratch and sort inputs. */
export interface RandomModeOptions {
  ruleset?: RulesetId;
  hRandomThresholdBPM?: number;
  fixedLane?: number;
  lr2RandomScratch?: boolean;
  lr2ScratchSourceVariant?: ChartPlayVariant;
  scratch?: string;
  scratchLanes?: readonly string[];
  doublePlay?: boolean;
  flipped?: boolean;
  side?: '1P' | '2P';
  playVariant?: ChartPlayVariant;
  lr2Objects?: readonly LR2SortObject[];
  sourceChannels?: ReadonlyMap<{ channel: string }, string>;
  /** The chart's `#CONDITIONAL` blocks, whose notes carry `event.conditional`: a play takes one branch of each. */
  conditionalBlocks?: readonly LaneBranchBlock[];
}

/**
 * Shuffles `notes` in place per the chosen arrangement mode. Only `allLanes` — one side's keyboard lanes, from
 * `resolveLaneOptionChannels` — are touched; scratches, the keyboard modes' wheel, and the other side pass through
 * untouched. Every supported mode uses the complete mode domain, even on sparse charts.
 *
 * - `MIRROR` — deterministic reversal of the full mode key set
 * - `RANDOM` — chart-wide permutation of the full mode key set, one option for every source (beatoraja's draw, then
 *   LR2's fixed key)
 * - `S-RANDOM` — source-specific pure randomizer with active-LN reservations and beatoraja jack avoidance
 *
 * S-RANDOM and CONVERGE run their qualified source's algorithm (`lr2:S-RANDOM`, `beatoraja:CONVERGE`), and a bare one
 * `options.ruleset`'s own (ADR 0019); AC's S-RANDOM is LR2's.
 * - `SCATTER` — LR2 previous-row avoidance with active-LN reservations and source DP scratch masks
 */
export function applyRandomMode(
  notes: Array<{ channel: string }>,
  allLanes: readonly string[],
  selectedMode: string,
  rng: () => number,
  options: RandomModeOptions = {},
  // Extra channel-bearing arrays: mines first, then invisible notes. Chart permutations share the same lane map;
  // S-RANDOM applies the active ruleset's policy for each event kind.
  ...secondary: Array<Array<{ channel: string }>>
): void {
  const resolvedMode = resolveOptionSource(selectedMode, options.ruleset ?? 'lr2');
  const mode = resolvedMode.name;
  const source = resolvedMode.source ?? options.ruleset ?? 'lr2';
  validateRandomMode(mode, source, allLanes, options);
  if (mode === 'OFF' || allLanes.length === 0) return;
  const includeScratch =
    options.lr2RandomScratch === true &&
    options.scratch !== undefined &&
    usesLR2Scratch(selectedMode, options.playVariant, options.ruleset ?? 'lr2');
  const draw: RandomModeDraw = { selectedMode, mode, source, includeScratch, allLanes, rng, options };
  if (TIMED_RANDOM_MODES.has(mode)) arrangeTimedNotes(draw, notes, secondary);
  else permuteLanes(draw, notes, secondary);
}

/** The modes that place each object by its time (rows, held long notes) rather than by one lane permutation. */
const TIMED_RANDOM_MODES: ReadonlySet<string> = new Set([
  'S-RANDOM',
  'SCATTER',
  'SCATTER-CORRECTED',
  'S-RANDOM-CORRECTED',
  'CONVERGE-CORRECTED',
  'S-RANDOM-EX',
  'SPIRAL',
  'H-RANDOM',
  'CONVERGE',
  'ALL-SCR',
  'RANDOM_PLAYABLE',
  'S_RANDOM_PLAYABLE',
]);

/** One {@link applyRandomMode} call's resolved inputs. */
interface RandomModeDraw {
  readonly selectedMode: string;
  /** The option's name without its source. */
  readonly mode: string;
  /** The option's source, or the judge ruleset's for a bare name (ADR 0019). */
  readonly source: RulesetId;
  /** Whether LR2's scratch-inclusive option adds the scratch to the draw. */
  readonly includeScratch: boolean;
  readonly allLanes: readonly string[];
  readonly rng: () => number;
  readonly options: RandomModeOptions;
}

/** Rejects a lane option the key mode or the ruleset cannot take, before it draws or moves anything. */
function validateRandomMode(
  mode: string,
  source: RulesetId,
  allLanes: readonly string[],
  options: RandomModeOptions,
): void {
  if (
    (mode === 'SCATTER' || mode === 'SCATTER-CORRECTED') &&
    options.playVariant &&
    !['5', '7', '9', '10', '14'].includes(options.playVariant)
  )
    throw new RangeError('LR2 SCATTER requires a five-, seven- or nine-key domain.');
  if (mode === 'SCATTER-CORRECTED' && options.playVariant !== '9')
    throw new RangeError('Corrected SCATTER is a nine-key arrangement.');
  if (mode === 'S-RANDOM-CORRECTED' && options.playVariant !== '9')
    throw new RangeError(`${mode} is a nine-key arrangement.`);
  if (mode === 'CONVERGE') validateConverge(source, options.playVariant);
  if ((mode === 'RANDOM_PLAYABLE' || mode === 'S_RANDOM_PLAYABLE') && options.playVariant !== '9')
    throw new RangeError(`${mode} is a PMS arrangement.`);
  if (mode === 'S-RANDOM-EX' && allLanes.length > 0 && (options.scratchLanes?.length ?? 0) === 0)
    throw new RangeError('S-RANDOM-EX requires scratch lanes.');
}

/** Rejects the CONVERGE a source does not have on the key mode. */
function validateConverge(source: RulesetId, playVariant: ChartPlayVariant | undefined): void {
  switch (source) {
    case 'lr2':
    // plugout has none of its own and plays LR2's.
    case 'plugout':
      return;
    case 'beatoraja':
      if (playVariant !== '9') throw new RangeError('beatoraja CONVERGE is a PMS arrangement.');
      return;
    case 'dx':
      throw new RangeError('CONVERGE is unavailable for this ruleset.');
  }
}

/** The time-placed modes: each object's lane from its row, its held long notes and the source's rules. */
function arrangeTimedNotes(
  draw: RandomModeDraw,
  notes: Array<{ channel: string }>,
  secondary: ReadonlyArray<Array<{ channel: string }>>,
): void {
  const { selectedMode, mode, source, includeScratch, allLanes, rng, options } = draw;
  const entries = [
    ...notes.map((note) => ({ note, kind: 'note' as const })),
    ...secondary.flatMap((arr, index) =>
      arr.map((note) => ({ note, kind: index === 0 ? ('mine' as const) : ('invisible' as const) })),
    ),
  ];
  const lr2Double =
    options.scratch !== undefined &&
    (includeScratch || (options.playVariant === '14' && usesLR2DoubleRandom(selectedMode, options.ruleset ?? 'lr2')))
      ? {
          scratch: options.scratch,
          flipped: options.flipped,
          objects: options.lr2Objects,
          includeScratch,
          avoidFarKeys:
            (includeScratch ? (options.lr2ScratchSourceVariant ?? options.playVariant) : options.playVariant) === '14',
          relaxMarks: false,
        }
      : undefined;
  const objects = entries.map(({ note, kind }) => {
    const timed = note as {
      channel: string;
      seconds?: number;
      endSeconds?: number;
      beat?: number;
      endBeat?: number;
      event?: BeMusicEvent;
      generatedLongNote?: true;
    };
    // Group by whole microseconds, as the source timelines do: a modifier that recomputes some objects' seconds
    // (scroll REMOVE) can leave a mine one ulp off the notes it shares a timeline with.
    return {
      channel: timed.channel,
      timeMs: toTimelineMs(timed.seconds ?? timed.beat ?? 0),
      ...(timed.endSeconds !== undefined || timed.endBeat !== undefined
        ? { endTimeMs: toTimelineMs(timed.endSeconds ?? timed.endBeat!) }
        : {}),
      kind,
      ...(lr2Double === undefined
        ? {}
        : {
            beat: timed.beat,
            endBeat: timed.endBeat,
            sourceChannel: options.sourceChannels?.get(note),
            lr2OpOffset: /^[56]/.test(timed.event?.channel ?? '') ? 40 : 0,
            lr2SyntheticTail: timed.generatedLongNote,
          }),
    };
  });
  const drawChannels = (timedNotes: readonly SRandomNote[]): string[] =>
    mode === 'SCATTER' || mode === 'SCATTER-CORRECTED'
      ? randomizeLR2ScatterNotes(timedNotes, allLanes, {
          random: rng,
          side: options.side,
          scratch: options.scratch,
          doublePlay: options.doublePlay,
          flipped: options.flipped,
          correctedNineKey: mode === 'SCATTER-CORRECTED',
          lr2Scratch: includeScratch ? lr2Double : undefined,
        })
      : mode === 'S-RANDOM-EX'
        ? randomizeSRandomNotes(timedNotes, [...allLanes, ...options.scratchLanes!], {
            ruleset: 'beatoraja',
            random: rng,
          })
        : mode === 'S_RANDOM_PLAYABLE'
          ? randomizePMSPlayableNotes(timedNotes, allLanes, {
              random: rng,
              thresholdBPM: options.hRandomThresholdBPM,
            })
          : mode === 'RANDOM_PLAYABLE'
            ? randomizePMSPlayableLanes(timedNotes, allLanes, rng)
            : mode === 'ALL-SCR'
              ? randomizeAllScratchNotes(timedNotes, [...allLanes, ...(options.scratchLanes ?? [])], {
                  random: rng,
                  scratchLanes: options.scratchLanes ?? [],
                  thresholdBPM: options.hRandomThresholdBPM,
                  doublePlay: options.doublePlay,
                  side: options.side,
                })
              : mode === 'CONVERGE' || mode === 'CONVERGE-CORRECTED'
                ? mode === 'CONVERGE' && source === 'beatoraja'
                  ? randomizePMSConvergeNotes(timedNotes, allLanes, {
                      random: rng,
                      thresholdBPM: options.hRandomThresholdBPM,
                    })
                  : randomizeLR2ConvergeNotes(timedNotes, allLanes, {
                      target: includeScratch
                        ? (allLanes[(options.fixedLane ?? 0) - 1] ?? options.scratch!)
                        : mode === 'CONVERGE' && options.side === '2P'
                          ? resolveLR2SecondSideConvergeTarget(allLanes, options.fixedLane ?? 0)
                          : (allLanes[(options.fixedLane ?? 0) - 1] ?? options.scratch ?? allLanes[4]!),
                      scratch: options.scratch,
                      random: rng,
                      targetOutside: mode === 'CONVERGE' && options.side === '2P',
                      lr2Double,
                      // LR2's nine-key draw reaches the 2P scratch; the corrected option keeps to the nine keys.
                      ...(mode === 'CONVERGE' && options.playVariant === '9' ? { outside: '26' } : {}),
                    })
                : mode === 'SPIRAL'
                  ? randomizeSpiralNotes(timedNotes, allLanes, rng)
                  : mode === 'H-RANDOM'
                    ? randomizeHRandomNotes(timedNotes, allLanes, {
                        random: rng,
                        thresholdBPM: options.hRandomThresholdBPM,
                      })
                    : randomizeSRandomNotes(timedNotes, allLanes, {
                        ruleset: mode === 'S-RANDOM-CORRECTED' ? 'lr2' : source,
                        lr2Double,
                        random: rng,
                        ...(options.playVariant === '9' ? { mode: 'pms' as const } : {}),
                        // LR2's nine-key draw reaches the 2P scratch; the corrected option keeps to the nine keys.
                        ...(mode === 'S-RANDOM' && source !== 'beatoraja' && options.playVariant === '9'
                          ? { outside: '26' }
                          : {}),
                      });
  let channels: string[];
  try {
    channels = drawChannels(objects);
  } catch (error) {
    const { conditionalBlocks } = options;
    if (!(error instanceof LaneRoomError) || conditionalBlocks === undefined || conditionalBlocks.length === 0)
      throw error;
    const paths = entries.map(({ note }) => {
      const { event, seconds = 0 } = note as { event?: BeMusicEvent; seconds?: number };
      return resolveLaneBranchPath(event?.prepared?.conditional, seconds, conditionalBlocks);
    });
    const lanes = includeScratch ? [options.scratch!, ...allLanes] : allLanes;
    if (lr2Double !== undefined) lr2Double.relaxMarks = true;
    channels = drawBranchLanes(objects, paths, { lanes, capacity: error.capacity }, drawChannels);
  }
  entries.forEach(({ note }, index) => {
    note.channel = channels[index]!;
  });
}

/** The permutation modes: MIRROR, R-RANDOM and RANDOM (with RANDOM-EX and RANDOM+), one lane map for every object. */
function permuteLanes(
  draw: RandomModeDraw,
  notes: Array<{ channel: string }>,
  secondary: ReadonlyArray<Array<{ channel: string }>>,
): void {
  const { mode, includeScratch, allLanes, rng, options } = draw;
  // nanasigroove's RANDOM+ (a chart's `774:RANDOM_RANDOM+`, #1244) shuffles the keys and the scratch as RANDOM-EX does.
  const withScratch = mode === 'RANDOM-EX' || mode === 'RANDOM+';
  if (withScratch && (options.scratchLanes?.length ?? 0) === 0) throw new RangeError(`${mode} requires scratch lanes.`);
  const domainLanes = includeScratch
    ? [options.scratch!, ...allLanes]
    : withScratch
      ? [...allLanes, ...options.scratchLanes!]
      : allLanes;
  if (domainLanes.length < 2) return;

  const remapAll = (map: Map<string, string>): void => {
    for (const note of notes) {
      const target = map.get(note.channel);
      if (target) note.channel = target;
    }
    for (const arr of secondary) {
      for (const entry of arr) {
        const target = map.get(entry.channel);
        if (target) entry.channel = target;
      }
    }
  };

  if (mode === 'MIRROR') {
    const map = new Map<string, string>();
    for (let index = 0; index < domainLanes.length; index += 1) {
      map.set(domainLanes[index]!, domainLanes[domainLanes.length - 1 - index]!);
    }
    remapAll(map);
    return;
  }

  if (mode === 'R-RANDOM') {
    // beatoraja 0.8.9 LaneRotateShuffleModifier: destination -> source, excluding
    // identity (forward start 0) and mirror (reverse start N - 1).
    const forward = drawLaneRandomIndex(2, rng) === 1;
    const start = drawLaneRandomIndex(domainLanes.length - 1, rng) + (forward ? 1 : 0);
    const map = new Map<string, string>();
    for (let lane = 0; lane < domainLanes.length; lane += 1) {
      const source = (start + (forward ? lane : -lane) + domainLanes.length) % domainLanes.length;
      map.set(domainLanes[source]!, domainLanes[lane]!);
    }
    remapAll(map);
    return;
  }

  if (mode === 'RANDOM' && includeScratch) {
    // LR2 shuffles scratch (slot 0) and the keys in source-lane order.
    const destinations = [...domainLanes];
    for (let source = 0; source < destinations.length - 1; source++) {
      const other = source + drawLaneRandomIndex(destinations.length - source, rng);
      [destinations[source], destinations[other]] = [destinations[other]!, destinations[source]!];
    }
    const scratchSource = destinations.indexOf(options.scratch!);
    const fixed = options.fixedLane ?? 0;
    // The native randFix check is on the 1P table and scans only key slots for the scratch destination.
    if (options.side !== '2P' && fixed > 0 && fixed < destinations.length && scratchSource > 0) {
      [destinations[fixed], destinations[scratchSource]] = [destinations[scratchSource]!, destinations[fixed]!];
    }
    remapAll(new Map(domainLanes.map((lane, index) => [lane, destinations[index]!])));
    return;
  }

  if (mode === 'RANDOM' || withScratch) {
    // LR2, beatoraja and That-Which-Must-Not-Be-Named define RANDOM alike, one chart-wide shuffle of the keys, so every
    // source draws it as beatoraja 0.8.9's LaneRandomShuffleModifier does: the seed then gives beatoraja's arrangement.
    // RANDOM-EX, and nanasigroove's RANDOM+, are the same draw over the keys and the scratch.
    const available = [...domainLanes];
    const map = new Map<string, string>();
    for (const target of domainLanes) {
      const source = available.splice(drawLaneRandomIndex(available.length, rng), 1)[0]!;
      map.set(source, target);
    }
    // LR2 applies randFix to 1P RANDOM outside nine-key play.
    const fixed =
      mode === 'RANDOM' && options.side !== '2P' && options.playVariant !== '9'
        ? domainLanes[(options.fixedLane ?? 0) - 1]
        : undefined;
    if (fixed !== undefined) {
      const first = domainLanes[0]!;
      const displaced = [...map].find(([, target]) => target === fixed)![0];
      map.set(displaced, map.get(first)!);
      map.set(first, fixed);
    }
    remapAll(map);
    return;
  }
}

/**
 * LR2's 2P CONVERGE target. LR2 adds the 2P start lane to the fixed key (`randFix[1] + startlane`, OpenLR2 `LR2f.cpp`
 * L27374-L27380), one more than 1P's `randFix[0]`, so key `n` lands one lane to the right: 0 (the default) is key 1
 * rather than the scratch, and the last key points past the keys, where nothing can hit the note. A fixed key past the
 * mode's range is reset to 0, as LR2 does (L27325-L27331). Past the keys is the next LR2 lane: `28` on 10KEY, and on
 * 14KEY, which has no channel for it, `2A`, which no 10 / 14KEY layout has.
 */
function resolveLR2SecondSideConvergeTarget(keys: readonly string[], fixedLane: number): string {
  const index = fixedLane > keys.length ? 0 : fixedLane;
  return keys[index] ?? (keys.length === 5 ? '28' : '2A');
}

/** A time in seconds as the milliseconds of its whole-microsecond timeline. */
function toTimelineMs(seconds: number): number {
  return toMicroseconds(seconds) / 1000;
}

/** The RANDOM-type lane options That-Which-Must-Not-Be-Named's M-RAN mirrors after. */
export const M_RAN_RANDOM_MODES: ReadonlySet<string> = new Set(['RANDOM', 'R-RANDOM', 'S-RANDOM']);

/**
 * Each 2P copy of a two-player chart with the 1P object it was copied from (same time, same lane number and kind), so
 * the 2P side can take 1P's arrangement after 1P is shuffled.
 */
export function pairTwoPlayerTwins(
  arrays: ReadonlyArray<ReadonlyArray<{ channel: string; seconds: number; endSeconds?: number }>>,
): Array<[{ channel: string }, { channel: string }]> {
  const pairs: Array<[{ channel: string }, { channel: string }]> = [];
  for (const objects of arrays) {
    const firsts = new Map<string, Array<{ channel: string }>>();
    const key = (object: { channel: string; seconds: number; endSeconds?: number }): string =>
      `${object.seconds}|${object.channel.slice(1)}|${object.endSeconds ?? ''}`;
    for (const object of objects)
      if (object.channel.startsWith('1')) {
        const list = firsts.get(key(object)) ?? [];
        list.push(object);
        firsts.set(key(object), list);
      }
    for (const object of objects) {
      if (!object.channel.startsWith('2')) continue;
      const first = firsts.get(key(object))?.shift();
      if (first !== undefined) pairs.push([object, first]);
    }
  }
  return pairs;
}

/**
 * That-Which-Must-Not-Be-Named BATTLE arrangements: one RANDOM permutation of the 1P keys, then the 2P keys take
 * the same lane numbers (`SYNCHRONIZE-RANDOM`) or their mirror image (`SYMMETRY-RANDOM`). Scratch never moves.
 */
export function applyBattleRandomMode(
  mode: 'SYNCHRONIZE-RANDOM' | 'SYMMETRY-RANDOM',
  lanes1P: readonly string[],
  lanes2P: readonly string[],
  rng: () => number,
  ...arrays: Array<Array<{ channel: string }>>
): void {
  if (lanes1P.length !== lanes2P.length) throw new RangeError('BATTLE random requires matching sides.');
  const perm = shuffleArray([...lanes1P], rng);
  const map = new Map<string, string>();
  lanes1P.forEach((lane, index) => {
    const target = lanes1P.indexOf(perm[index]!);
    map.set(lane, perm[index]!);
    map.set(lanes2P[index]!, lanes2P[mode === 'SYNCHRONIZE-RANDOM' ? target : lanes2P.length - 1 - target]!);
  });
  for (const array of arrays)
    for (const entry of array) {
      const target = map.get(entry.channel);
      if (target) entry.channel = target;
    }
}

/**
 * In-place Fisher-Yates shuffle. Returns the same array for call-chaining — callers usually just discard the return
 * value since the array is mutated.
 */
export function shuffleArray<T>(array: T[], rng: () => number): T[] {
  for (let index = array.length - 1; index > 0; index -= 1) {
    const target = Math.floor(rng() * (index + 1));
    const swap = array[target]!;
    array[target] = array[index]!;
    array[index] = swap;
  }
  return array;
}
