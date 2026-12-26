/**
 * What a {@link BeatorajaPlayBridge} reads of a play: the facts it starts with and each frame's. The beatoraja play
 * view drives its bridge with them, and so does the LR2 play view for a skin of beatoraja's LR2 dialect, which asks for
 * beatoraja's ids.
 */

import { resolveChartPlayfieldVisual } from '@be-music/chart-model';
import type { PlayerUIFramePayload } from '@be-music/player-engine/signals';
import type { PlayOptions } from '@be-music/player-scene-model';
import { chartDeclaredOptions } from '../../chart/chart-declared-options.ts';
import type { PlayFrame } from '../types.ts';
import type { BeatorajaPlayBridgeFrame, BeatorajaPlayBridgeOptions, BeatorajaPlayEngineInput } from './play-bridge.ts';
import type { BeatorajaPlayRuntime } from './play-view.ts';
import { showsChartBGA } from './screen-clock.ts';
import { selectChartFacts } from './select/chart-facts.ts';

/** What the bridge reads of the running play. */
export type BeatorajaPlayBridgeSource = Pick<
  BeatorajaPlayRuntime,
  | 'chart'
  | 'resolvedChart'
  | 'chartPlayVariant'
  | 'judgeWindows'
  | 'exiting'
  | 'score'
  | 'gaugeState'
  | 'playClock'
  | 'resolveChartDurationSeconds'
> & {
  readonly options?: { readonly bga?: PlayOptions['bga']; readonly replay?: unknown };
  readonly engineFrame?:
    | Pick<
        PlayerUIFramePayload,
        | 'currentSeconds'
        | 'currentBeat'
        | 'reversalSeconds'
        | 'summary'
        | 'hcnLanes'
        | 'judgedNoteCount'
        | 'chartOptions'
      >
    | undefined;
};

/** What the bridge starts a play with, whatever skin draws it: how it is played, and the chart's facts. */
export function beatorajaPlayBridgeStart(
  play: BeatorajaPlayBridgeSource,
  autoPlay: boolean,
): Pick<BeatorajaPlayBridgeOptions, 'chartPlayVariant' | 'autoPlay' | 'replay' | 'bga' | 'chartFacts'> {
  const facts = play.chart !== undefined ? selectChartFacts(play.chart) : undefined;
  return {
    chartPlayVariant: play.chartPlayVariant,
    autoPlay,
    replay: play.options?.replay !== undefined,
    bga: showsChartBGA(play.options?.bga, autoPlay),
    ...(facts !== undefined
      ? {
          chartFacts: {
            ...(facts.difficulty !== undefined ? { difficulty: facts.difficulty } : {}),
            ...(facts.judgeRank !== undefined ? { judgeRank: facts.judgeRank } : {}),
            ...(facts.traits?.random !== undefined ? { random: facts.traits.random } : {}),
          },
        }
      : {}),
  };
}

/** What the bridge reads of a frame. `loaded` says whether the chart has loaded, for the frames before the engine's. */
export function beatorajaPlayBridgeFrame(
  play: BeatorajaPlayBridgeSource,
  frame: PlayFrame,
  loaded: boolean,
): BeatorajaPlayBridgeFrame {
  const engine = engineInput(play, loaded);
  return {
    judgeTimingMs: frame.playOptions.judgeTimingMs,
    visualConstant: frame.playOptions.visualConstant || chartDeclaredOptions(play.resolvedChart).constant,
    judgeTimingAutoAdjust: frame.playOptions.judgeTimingAutoAdjust,
    hideJudgeDisplay: frame.playOptions.judgeDisplay === 'OFF',
    chartPlayfield: resolveChartPlayfieldVisual(
      play.engineFrame?.chartOptions,
      play.engineFrame?.currentSeconds ?? frame.seconds,
    ),
    nowMs: play.playClock(),
    hostNowMs: frame.clock.nowMs,
    state: frame.state,
    ...(engine !== undefined ? { engine } : {}),
    ...(play.judgeWindows !== undefined ? { judgeWindows: play.judgeWindows } : {}),
    events: frame.events,
    exiting: play.exiting,
    scoreTargets: frame.scoreTargets,
    record: frame.chartFacts?.record,
    hostFacts: frame.chartFacts,
    playerName: frame.playerName,
    heldButtons: frame.heldButtons,
    volumes: frame.volumes,
  };
}

/** The engine's latest frame; before its first one, a loaded chart stands at its start. */
function engineInput(play: BeatorajaPlayBridgeSource, loaded: boolean): BeatorajaPlayEngineInput | undefined {
  const frame = play.engineFrame;
  if (frame === undefined && !loaded) return undefined;
  const totalSeconds = play.resolveChartDurationSeconds();
  if (frame === undefined) {
    return { currentSeconds: 0, currentBeat: 0, totalSeconds, summary: { ...play.score, gauge: play.gaugeState } };
  }
  return {
    currentSeconds: frame.currentSeconds,
    currentBeat: frame.currentBeat,
    totalSeconds,
    ...(frame.reversalSeconds !== undefined ? { reversalSeconds: frame.reversalSeconds } : {}),
    summary: frame.summary,
    hcnLanes: frame.hcnLanes,
    judgedNoteCount: frame.judgedNoteCount,
  };
}
