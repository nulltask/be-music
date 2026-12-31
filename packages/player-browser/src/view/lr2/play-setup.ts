/**
 * What stays the same from frame to frame of an LR2 play: the {@link LR2PlaySetup} its skin's ops, numbers and texts are
 * resolved from.
 *
 * Not all of it is settled before the play: the engine tells the gauge's TOTAL with its first frame, a `#CONDITIONAL`
 * block brings other notes and another tempo in, and the player changes options. So a setup is made from an
 * {@link LR2PlaySetupSource} alone, which holds everything that can change, and a view makes it again when a frame's
 * source is another one.
 */

import { isFreeZoneChannel } from '@be-music/chart-model';
import { gaugePickType } from '@be-music/player-engine/ruleset';
import type { LR2Skin } from '@be-music/skin-lr2';
import type { LR2PlaySetup } from '@be-music/skin-lr2/state';
import type { PlayfieldRuntime } from '../shared/playfield/context.ts';
import type { PlayFrame } from '../types.ts';
import type { LR2PlayViewOptions } from './play-view.ts';
import { lr2ChartFactsOf } from './scene-inputs.ts';

export interface LR2PlaySetupSource {
  /** What the play and the frame hold, told apart by identity: none of it changes in place. */
  readonly facts: Pick<
    PlayfieldRuntime,
    | 'chart'
    | 'chartPlayVariant'
    | 'laneChannels'
    | 'battleSourceVariant'
    | 'notes'
    | 'timingResolver'
    | 'hasBGA'
    | 'shownBPMRange'
  > &
    Partial<Pick<PlayFrame, 'chartFacts' | 'playerName' | 'autoPlay'>> & {
      /** The 2P player is another object after each of its judgments. */
      readonly hasSecondPlayer: boolean;
      readonly gaugeTotal: number;
    };
  /** Told apart by their values: a running play hands them over anew every frame. */
  readonly playOptions?: PlayFrame['playOptions'];
  readonly volumes?: PlayFrame['volumes'];
}

/** What `play` and its `frame` make a setup of; what `play` alone does before the first frame. */
export function readLR2PlaySetupSource(
  play: PlayfieldRuntime,
  frame?: Pick<PlayFrame, 'playOptions' | 'chartFacts' | 'playerName' | 'volumes' | 'autoPlay'>,
): LR2PlaySetupSource {
  return {
    facts: {
      chart: play.chart,
      chartPlayVariant: play.chartPlayVariant,
      laneChannels: play.laneChannels,
      battleSourceVariant: play.battleSourceVariant,
      notes: play.notes,
      timingResolver: play.timingResolver,
      hasBGA: play.hasBGA,
      shownBPMRange: play.shownBPMRange,
      hasSecondPlayer: play.secondPlayer !== undefined,
      gaugeTotal: play.gaugeState.effectiveTotal,
      ...(frame?.chartFacts !== undefined ? { chartFacts: frame.chartFacts } : {}),
      ...(frame?.playerName !== undefined ? { playerName: frame.playerName } : {}),
      ...(frame !== undefined ? { autoPlay: frame.autoPlay } : {}),
    },
    ...(frame !== undefined ? { playOptions: frame.playOptions } : {}),
    // The host's volumes change in place.
    ...(frame?.volumes !== undefined ? { volumes: { ...frame.volumes } } : {}),
  };
}

/** Whether two sources make the same setup. */
export function isSameLR2PlaySetupSource(left: LR2PlaySetupSource, right: LR2PlaySetupSource): boolean {
  return (
    hasSameValues(left.facts, right.facts) &&
    hasSameValues(left.playOptions ?? {}, right.playOptions ?? {}) &&
    hasSameValues(left.volumes ?? {}, right.volumes ?? {})
  );
}

function hasSameValues<T extends object>(left: T, right: T): boolean {
  if (left === right) return true;
  const keys = Object.keys(right) as (keyof T)[];
  return keys.length === Object.keys(left).length && keys.every((key) => left[key] === right[key]);
}

/** The setup of a play from its `source`, the `options` that stay as the play started and its `skin`. */
export function createLR2PlaySetup(
  { facts, playOptions, volumes }: LR2PlaySetupSource,
  options: LR2PlayViewOptions,
  skin: Pick<LR2Skin, 'customOps' | 'scratchFlip'>,
): LR2PlaySetup {
  const { chartPlayVariant, shownBPMRange } = facts;
  return {
    ...(facts.chartFacts !== undefined ? lr2ChartFactsOf(facts.chartFacts) : {}),
    ...(shownBPMRange !== undefined ? { bpmRange: { min: shownBPMRange.minBPM, max: shownBPMRange.maxBPM } } : {}),
    ...(facts.playerName !== undefined ? { playerName: facts.playerName } : {}),
    // A play whose host says nothing of the whole mix's volume plays it in full.
    ...(volumes !== undefined ? { volumes: { ...volumes, master: volumes.master ?? 1 } } : {}),
    ...(facts.gaugeTotal > 0 ? { gaugeTotal: facts.gaugeTotal } : {}),
    ...(facts.chart !== undefined ? { chart: facts.chart } : {}),
    lanes: {
      playVariant: chartPlayVariant,
      channels: facts.laneChannels,
      ...(facts.battleSourceVariant !== undefined ? { battleSourceVariant: facts.battleSourceVariant } : {}),
    },
    features: {
      // A FREE ZONE note's fixed tail is not a long note.
      longNote: facts.notes.some(
        (note) => note.endBeat !== undefined && !isFreeZoneChannel(note.channel, chartPlayVariant),
      ),
      bpmChange: (facts.timingResolver?.tempoPoints.length ?? 0) > 1,
      bga: facts.hasBGA,
    },
    options: {
      ...playOptions,
      autoPlay: facts.autoPlay ?? options.autoPlay === true,
      autoScratch1P: options.autoScratch1P === true,
      autoScratch2P: options.autoScratch2P === true,
      scoreGraph: options.scoreGraph === true,
      bga: options.bga ?? 'ON',
      bgaSize: options.bgaSize ?? 'NORMAL',
      ...(options.battleMode !== undefined ? { battleMode: options.battleMode } : {}),
      ...(options.lr2ExtraMode !== undefined ? { lr2ExtraMode: options.lr2ExtraMode } : {}),
    },
    gauge: options.gauge ?? 'GROOVE',
    ...(facts.hasSecondPlayer && options.gauge2P !== undefined ? { gauge2P: gaugePickType(options.gauge2P) } : {}),
    courseGauge: options.courseGauge === true,
    ...(options.replay === true ? { replay: true } : {}),
    ...(options.course !== undefined ? { course: options.course } : {}),
    customOps: skin.customOps,
    flipResult: skin.scratchFlip?.flipResult === true,
  };
}
