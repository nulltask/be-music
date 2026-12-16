import { linkJudgedZones } from './judged-zones.ts';
import { addConditionalAlternatives, selectConditionalDefaultChart } from './conditional-branches.ts';
import { drawRandomOutcomes, resolveChart, type ResolvedChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveBMSControlFlowWithDraws } from '@be-music/chart-parser/core';
import { rulesetChartFactsFromChart, type RulesetChartFacts } from '../ruleset/index.ts';
import { collectUniqueNoteChannels, isActiveFreeZoneChannel, resolveActiveFreeZoneChannels } from './bootstrap.ts';
import { createLaneBindings, resolveLaneDisplayMode } from './lane-layout.ts';
import { toTimedPlayableNote } from '../playable-notes.ts';
import type { PlayerOptions, ResolvedPlayChart, ResolvePlayChartOptions } from './engine-types.ts';

/*
 * The chart-side steps of a play, apart from the engine's audio and UI start-up so that runtime-neutral consumers (a
 * replay verifier on a server) can rebuild the chart a play was played on without loading the driver.
 */

/**
 * The hosts' single control-flow step: draws `source`'s `#RANDOM` / `#SWITCH` outcomes once (or takes
 * `options.randomDraws`) and resolves the chart with them. Every consumer of the play — the scene, the engine, the
 * result screen, the replay — then works from the returned chart and draws, so nothing rolls `#RANDOM` again.
 */
export function resolvePlayChart(source: BeMusicJSON, options: ResolvePlayChartOptions = {}): ResolvedPlayChart {
  const randomDraws = options.randomDraws ?? drawRandomOutcomes(source, options.random ?? Math.random);
  if (options.conditionalBranches === true) {
    const conditionalChart = resolveBMSControlFlowWithDraws(source, randomDraws, { conditionalBranches: true });
    if ((conditionalChart.bms.conditionalBlocks?.length ?? 0) > 0) {
      return { chart: selectConditionalDefaultChart(conditionalChart), randomDraws, conditionalChart };
    }
  }
  return { chart: resolveBMSControlFlowWithDraws(source, randomDraws), randomDraws };
}

/**
 * The engine's Resolved layer for a play: `resolveChart` over the control-flow-resolved chart, with the host's lane mode
 * inputs and long-note inference. Timing, triggers, timelines and chart facts all come from it.
 */
export function resolveEngineChart(resolvedJSON: BeMusicJSON, options: PlayerOptions): ResolvedChart {
  const resolveOptions = {
    randomDraws: options.randomDraws,
    chartPath: options.laneModeExtension,
    playVariant: options.playVariant,
    inferBmsLNTypeWhenMissing: Boolean(options.inferBmsLNTypeWhenMissing),
  };
  const resolved = resolveChart(resolvedJSON, resolveOptions);
  // The alternatives of `#CONDITIONAL` blocks play on the default chart's lane mode.
  return options.conditionalChart === undefined
    ? resolved
    : addConditionalAlternatives(resolved, options.conditionalChart, {
        ...resolveOptions,
        playVariant: resolved.playVariant,
      });
}

/**
 * The ruleset facts of a chart a host has not played: what a course result needs to count the notes of a stage the
 * run never reached. `#RANDOM` / `#SWITCH` take their first branch, so the count is the same every time.
 */
export function resolveChartRulesetFacts(
  json: BeMusicJSON,
  options: Pick<PlayerOptions, 'laneModeExtension' | 'playVariant' | 'inferBmsLNTypeWhenMissing'> = {},
): RulesetChartFacts {
  const { chart, randomDraws } = resolvePlayChart(json, { random: () => 0 });
  const resolved = resolveEngineChart(chart, { ...options, randomDraws });
  // Unplayed stages have no modifiers. Use the same lane layout as playback without building its sound and render data.
  const channels = collectUniqueNoteChannels(resolved.notes, resolved.mines, resolved.invisibleNotes);
  const laneOptions = {
    player: chart.bms.player,
    chartExtension: options.laneModeExtension,
    playVariant: resolved.playVariant,
  };
  const activeFreeZoneChannels = resolveActiveFreeZoneChannels(channels, createLaneBindings(channels, laneOptions));
  const notes = resolved.notes.map(toTimedPlayableNote);
  const scorableNotes = notes.filter((note) => !isActiveFreeZoneChannel(note.channel, activeFreeZoneChannels));
  linkJudgedZones({ notes, scorableNotes, activeFreeZoneChannels });
  return rulesetChartFactsFromChart(chart, {
    scorableNotes,
    laneDisplayMode: resolveLaneDisplayMode(channels, laneOptions),
    resolvedChart: resolved,
  });
}
