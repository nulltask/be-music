/**
 * What a {@link BeatorajaPlayBridge} reads of a play: the facts it starts with and each frame's. The beatoraja play
 * view drives its bridge with them, and so does the LR2 play view for a skin of beatoraja's LR2 dialect, which asks for
 * beatoraja's ids.
 */

import { resolveChartPlayfieldVisual } from '@be-music/chart-model';
import { resolvePlayedLongNoteOverride, type LongNoteOverride } from '@be-music/player-engine/lanes';
import type { NonstopStitchMap } from '@be-music/player-engine/course';
import { chartToPlaySeconds, resolvePlayTime, type PlayedTempo } from '@be-music/player-engine/replay';
import type { PlayerUIFramePayload } from '@be-music/player-engine/signals';
import { resolveLibraryChartPlayVariant, type PlayOptions } from '@be-music/player-scene-model';
import { findLastIndexAtOrBefore } from '@be-music/shared-utils/core';
import {
  beatorajaPlannedPlayStyle,
  beatorajaPlayStyle,
  bmzKeyMode,
  planBMZSessionMode,
} from '@be-music/skin-beatoraja/scene';
import { chartDeclaredOptions } from '../../chart/chart-declared-options.ts';
import type { PlayFrame } from '../types.ts';
import type { BeatorajaPlayBridgeFrame, BeatorajaPlayBridgeOptions, BeatorajaPlayEngineInput } from './play-bridge.ts';
import type { BeatorajaPlayRuntime } from './play-view.ts';
import { showsChartBGA } from './screen-clock.ts';
import { selectChartFacts } from './select/chart-facts.ts';

/** What the bridge reads of a recorded play: a replay played back, or the arrangement a retry keeps. */
export interface RecordedPlay {
  readonly play: { readonly longNoteOverride?: LongNoteOverride };
}

/** What the bridge reads of the running play. */
export type BeatorajaPlayBridgeSource = Pick<
  BeatorajaPlayRuntime,
  | 'chart'
  | 'resolvedChart'
  | 'chartPlayVariant'
  | 'judgeWindows'
  | 'exiting'
  | 'playClock'
  | 'chartStartSeconds'
  | 'playedTempo'
  | 'currentBeat'
  | 'resolveChartDurationSeconds'
> & {
  readonly options?: {
    readonly bga?: PlayOptions['bga'];
    readonly replay?: RecordedPlay;
    readonly fixedArrangement?: RecordedPlay;
    readonly nonstop?: { readonly chartText?: NonstopStitchMap['chartText'] };
    /** Set for a stage of a course. */
    readonly course?: object;
    /** The bars a PRACTICE loops. */
    readonly practiceRange?: object;
    readonly battleMode?: PlayOptions['battleMode'];
    readonly judgeRuleset?: string;
  };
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
): Pick<
  BeatorajaPlayBridgeOptions,
  'chartPlayVariant' | 'autoPlay' | 'replay' | 'bga' | 'chartFacts' | 'playStyle' | 'judgeRuleset' | 'bmz'
> {
  const { chart, options } = play;
  const facts = chart !== undefined ? selectChartFacts(chart) : undefined;
  // The chart runs as it is played; only whether a second player plays it is the option's to say.
  const planned = beatorajaPlannedPlayStyle(
    chart !== undefined ? resolveLibraryChartPlayVariant(chart) : play.chartPlayVariant,
    options?.battleMode,
  );
  const keyMode = bmzKeyMode(play.chartPlayVariant);
  const sourceKeyMode =
    chart !== undefined ? bmzKeyMode(resolveLibraryChartPlayVariant(chart, play.resolvedChart)) : undefined;
  const sessionMode = planBMZSessionMode({
    replay: options?.replay !== undefined,
    course: options?.course !== undefined || options?.nonstop !== undefined,
    practice: options?.practiceRange !== undefined,
    autoPlay,
    battle: planned === 'BATTLE',
  });
  const nonstopText = options?.nonstop?.chartText;
  return {
    bmz: {
      facts: {
        sessionMode,
        ...(keyMode !== undefined ? { keyMode } : {}),
        ...(sourceKeyMode !== undefined ? { sourceKeyMode } : {}),
      },
      ...(nonstopText !== undefined ? { nonstopText } : {}),
    },
    chartPlayVariant: play.chartPlayVariant,
    autoPlay,
    replay: options?.replay !== undefined,
    bga: showsChartBGA(options?.bga, autoPlay),
    playStyle: beatorajaPlayStyle(play.chartPlayVariant, planned === 'BATTLE'),
    ...(options?.judgeRuleset !== undefined ? { judgeRuleset: options.judgeRuleset } : {}),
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
  const engine = engineInput(play, frame.standing, loaded);
  return {
    autoState: { autoPlay: frame.autoPlay, bga: showsChartBGA(play.options?.bga, frame.autoPlay) },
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
    savesScore: frame.savesScore,
    playOptions: frame.playOptions,
    longNotes: {
      longNoteMode: frame.playOptions.longNoteMode,
      longNoteOverride: resolvePlayedLongNoteOverride({
        longNoteOverride: frame.playOptions.longNoteOverride,
        ...(play.options?.replay !== undefined ? { replay: play.options.replay } : {}),
        ...(play.options?.fixedArrangement !== undefined ? { fixedArrangement: play.options.fixedArrangement } : {}),
      }),
    },
    ...(frame.chartText !== undefined ? { chartText: frame.chartText } : {}),
  };
}

/** How fast the chart runs at `chartSeconds`. */
function speedAt(chartSeconds: number, { tempo = 1, changes = [], baseSpeed = 1 }: PlayedTempo): number {
  const latest = changes[findLastIndexAtOrBefore(changes, chartSeconds, ({ timeUs }) => timeUs / 1e6)];
  return (latest?.tempo ?? tempo) * baseSpeed;
}

/** The engine's latest frame; before its first one, a loaded chart stands where the play starts. */
function engineInput(
  play: BeatorajaPlayBridgeSource,
  standing: PlayFrame['standing'],
  loaded: boolean,
): BeatorajaPlayEngineInput | undefined {
  const frame = play.engineFrame;
  if (frame === undefined && !loaded) return undefined;
  const totalSeconds = play.resolveChartDurationSeconds();
  const { chartStartSeconds, playedTempo } = play;
  const playSecondsAt = (seconds: number): number => chartToPlaySeconds(seconds, playedTempo, chartStartSeconds);
  if (frame === undefined) {
    const summary = { ...standing.score, gauge: standing.gauge };
    return {
      runSeconds: 0,
      playSecondsAt,
      speed: speedAt(chartStartSeconds, playedTempo),
      currentSeconds: chartStartSeconds,
      currentBeat: play.currentBeat(chartStartSeconds),
      totalSeconds,
      time: resolvePlayTime(chartStartSeconds, totalSeconds, playedTempo),
      summary,
    };
  }
  return {
    runSeconds: playSecondsAt(frame.currentSeconds),
    playSecondsAt,
    speed: speedAt(frame.currentSeconds, playedTempo),
    currentSeconds: frame.currentSeconds,
    currentBeat: frame.currentBeat,
    totalSeconds,
    time: resolvePlayTime(frame.currentSeconds, totalSeconds, playedTempo),
    ...(frame.reversalSeconds !== undefined ? { reversalSeconds: frame.reversalSeconds } : {}),
    summary: frame.summary,
    hcnLanes: frame.hcnLanes,
    judgedNoteCount: frame.judgedNoteCount,
  };
}
