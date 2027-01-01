/**
 * The ending of a play (`PlaySession`): how it ends ({@link resolvePlayEnding}), the theme's exit timeline (the fade-out
 * of a normal exit, or the stop of a failed play) before the host takes over, and the result the play hands the host.
 *
 * The exit timeline and the result read and write the scene's state through {@link PlayEndingContext}; the play
 * session passes itself.
 */

import type { SecondPlayerState } from './play-state.ts';
import type { TimingResolver } from '@be-music/chart-model';
import type { PlayerSummary, PreparedPlaybackChartData } from '@be-music/player-engine';
import type { BeMusicReplay, PlayedTempo } from '@be-music/player-engine/replay';
import type { PlayerGaugeSummary, PlayerUIFramePayload } from '@be-music/player-engine/signals';
import {
  countJudgmentTotals,
  playResultFromPlayState,
  type DisplayedScore,
  type LibraryChart,
  type PlayJudgeWindows,
  type PlayResult,
  type PlayState,
} from '@be-music/player-scene-model';
import type { AudioBusHandle } from '../../runtime/audio-bus.ts';
import { chartToElapsedSeconds } from '../../runtime/play-tempo.ts';
import type { PlaySessionTheme } from './play-session-theme.ts';
import { resolvePostChartResultDelayMs } from './result-delay.ts';

/**
 * How a play ends, shared by every gameplay family (built-in, LR2 and beatoraja), so they time their outro the same way:
 *
 * - A play that reaches its end holds the scene for a lead-out after the last note (`resolvePostChartResultDelayMs`,
 *   in chart time), then runs the theme / skin fade-out (LR2 timer 2, beatoraja `TIMER_FADEOUT`), then shows the
 *   result. On the built-in and LR2 families the lead-out also lasts until the chart's last background sound starts
 *   (`lastBackgroundSoundSeconds`), as LR2's play does, so an outro cut into several sounds plays to its last one.
 *   Escape and F5 run the same fade-out. Escape once every note is judged ({@link isEveryNoteJudged}) ends the
 *   play this way too, skipping what is left of the lead-out, rather than giving it up.
 * - A play cut short by its gauge emptying (a course stage, a HARD gauge ending on failure) stops at once, as LR2 and
 *   beatoraja do: no lead-out and no fade-out timer; the failure moment (LR2 timer 3, beatoraja `TIMER_FAILED`) starts,
 *   the sound fades out over the close (Be-Music's choice: LR2 and beatoraja cut it), and the result shows after the
 *   skin's close time (LR2 `#CLOSE`, beatoraja `close`). A theme
 *   without a close time (the built-in skins) holds for {@link FAILED_CLOSE_MS} instead, fading its picture. A gauge
 *   that emptied but played on to the end ends normally.
 */

/**
 * How long a failed play holds before its result shows on a theme with no close time of its own (Be-Music's choice:
 * LR2 and beatoraja wait for the skin's close time, 1500 ms on beatoraja's default skins).
 */
export const FAILED_CLOSE_MS = 1500;

/** A note's span, as the lead-out reads it. */
export type PlayEndingNote = { beat: number; endBeat?: number; seconds: number; endSeconds?: number };

export interface PlayEndingInput {
  /** The engine's final summary, when the play has ended (`undefined` while a held play is still open). */
  summary: Pick<PlayerSummary, 'gauge'> | undefined;
  /** The chart's judged notes. */
  notes: ReadonlyArray<PlayEndingNote>;
  timing: Pick<TimingResolver, 'beatToSeconds'> | undefined;
  /** Where the play is, in chart seconds. */
  currentSeconds: number;
  /** Chart seconds per second of play (`playbackTempo`): the lead-out is chart time, so it takes 1 / tempo as long. */
  tempo: number;
  /** Optional family timing: chart seconds to music end, then a wall-clock finish margin. */
  musicEndDelayMs?: number;
  finishMarginMs?: number;
  /** AUTO's last chart event; manual play defaults to its last judged note/tail. */
  chartEndSeconds?: number;
  /**
   * When the chart's last background sound starts, for a play still open to sound it. The lead-out waits for it unless
   * the family times its own music end (`musicEndDelayMs`).
   */
  lastBackgroundSoundSeconds?: number;
}

export interface PlayEnding {
  /** The play was cut short by its gauge emptying, with notes still to come: it stops instead of fading out. */
  failed: boolean;
  /** Wall-clock ms to hold the scene before the exit starts. */
  leadOutMs: number;
  musicEndAtSeconds?: number;
  finishMarginMs?: number;
  /** The chart second the lead-out waits for, when a background sound starts after it would have ended. */
  lastSoundAtSeconds?: number;
}

export function resolvePlayEnding(input: PlayEndingInput): PlayEnding {
  const { notes, currentSeconds } = input;
  const failed = input.summary?.gauge?.failedMidPlay === true && notes.some((note) => note.seconds > currentSeconds);
  if (failed) return { failed, leadOutMs: 0 };
  if (input.musicEndDelayMs !== undefined && Number.isFinite(input.musicEndDelayMs) && input.musicEndDelayMs >= 0) {
    const lastNote = notes.reduce(
      (last, note) =>
        Math.max(
          last,
          note.endSeconds ??
            (note.endBeat !== undefined ? input.timing?.beatToSeconds(note.endBeat) : undefined) ??
            note.seconds,
        ),
      0,
    );
    const musicEndAtSeconds = (input.chartEndSeconds ?? lastNote) + input.musicEndDelayMs / 1000;
    const finishMarginMs =
      input.finishMarginMs !== undefined && Number.isFinite(input.finishMarginMs) && input.finishMarginMs > 0
        ? input.finishMarginMs
        : 0;
    return {
      failed,
      musicEndAtSeconds,
      finishMarginMs,
      leadOutMs:
        chartToElapsedSeconds(Math.max(0, (musicEndAtSeconds - currentSeconds) * 1000), input.tempo) + finishMarginMs,
    };
  }
  const leadOutChartMs = resolvePostChartResultDelayMs(notes, input.timing, currentSeconds);
  const lastSoundAtSeconds = input.lastBackgroundSoundSeconds;
  if (lastSoundAtSeconds !== undefined && (lastSoundAtSeconds - currentSeconds) * 1000 > leadOutChartMs) {
    return {
      failed,
      lastSoundAtSeconds,
      leadOutMs: chartToElapsedSeconds((lastSoundAtSeconds - currentSeconds) * 1000, input.tempo),
    };
  }
  return { failed, leadOutMs: chartToElapsedSeconds(leadOutChartMs, input.tempo) };
}

/**
 * Whether the engine's frame has judged every note of the play: its scored judgments (`judgedNoteCount`, which leaves
 * out empty POORs and mine hits) reach the chart's judgment count, and so do a two-player play's 2P judgments. ESC
 * from then on finishes the play rather than giving it up, as beatoraja does (`BMSPlayer.stopPlay` moves to
 * `STATE_FINISHED` once the judged notes reach the chart's note count). A chart with nothing to judge never counts.
 */
export function isEveryNoteJudged(
  frame: Pick<PlayerUIFramePayload, 'summary' | 'summary2P' | 'judgedNoteCount'> | undefined,
): boolean {
  if (frame === undefined || frame.judgedNoteCount === undefined) return false;
  if (frame.summary.total <= 0 || frame.judgedNoteCount < frame.summary.total) return false;
  const second = frame.summary2P;
  if (second === undefined) return true;
  // The 2P summary carries no judged count of its own.
  return countJudgmentTotals(second).judgedNotes >= second.total;
}

/** The scene's members the ending reads and writes: the play session's members of these names. */
export interface PlayEndingContext {
  readonly theme: PlaySessionTheme;
  readonly disposed: boolean;
  exiting: boolean;
  exitFadeOutMs: number;
  exitFadeStartedAt: number | undefined;
  exitFadeOutHandle: number | undefined;
  exitCloseHandle: number | undefined;
  readonly audioBus: AudioBusHandle | undefined;
  readonly chart: LibraryChart | undefined;
  readonly score: DisplayedScore;
  /** The engine's gauge as of its last frame. */
  readonly gaugeState: PlayerGaugeSummary;
  playState: PlayState;
  secondPlayer?: SecondPlayerState;
  readonly fastCount: number;
  readonly slowCount: number;
  readonly replay: BeMusicReplay | undefined;
  /** The replay the play plays back, when it is one. */
  readonly options: { readonly replay?: BeMusicReplay | undefined; readonly autoPlay?: boolean | undefined };
  readonly practice?: boolean;
  /** The tempo the play ran at, which turns its chart time into the time played. */
  readonly playedTempo: PlayedTempo;
  /** The chart as prepared for the engine, which says the BATTLE and scroll modifiers it was prepared with. */
  readonly preparedChart?:
    | Pick<PreparedPlaybackChartData, 'modifiers' | 'scrollModifierTimeline' | 'battleMode'>
    | undefined;
  /** The ruleset's judge windows for the chart, once the engine told them. */
  readonly judgeWindows?: { readonly note: PlayJudgeWindows } | undefined;
  playClock(): number;
  currentSeconds(): number;
  resolveChartDurationSeconds(): number;
  resolveJudgeRuleset(): string;
}

export interface ExitSequenceOptions {
  /** The play failed: it stops ({@link beginExitSequence}) instead of fading out. */
  failed?: boolean;
  /** Whether a normal exit's sound fades with the picture (default `true`; the chart's end lets its keysounds ring). */
  fadeAudio?: boolean;
}

/** The plays whose exit has handed over to the host. */
const handedOver = new WeakSet<PlayEndingContext>();

/**
 * Drives the theme's scene-exit timeline before handing control back to the host, once per play: re-entry while one is
 * in flight calls `callback` at once in place of the pending one (a second ESC cuts the fade-out short), and once the
 * exit has handed over, a further exit does nothing.
 *
 * - **A normal exit** (the chart's end, Escape, F5) raises `exit-fade-out` (LR2 timer 2, beatoraja `TIMER_FADEOUT`)
 *   and fades the picture (and, unless `fadeAudio` is `false`, the sound) over the theme's fade-out (LR2 `#FADEOUT`,
 *   beatoraja `fadeout`), then calls
 *   `callback`. It never starts the failure timer: LR2 starts timer 3 only on a failure (OpenLR2 `LR2f.cpp`
 *   L12686-L12697, L12915-L12925; the chart's end and ESC start timer 2 alone, L12976-L12978, L7732-L7741). A theme
 *   with no fade-out calls `callback` at once.
 * - **A failed play** (`failed`) stops at once, as LR2 (`procPhase = 3`) and beatoraja (`STATE_FAILED`) do: it raises
 *   `exit-close` (LR2 timer 3, beatoraja `TIMER_FAILED`), fades the sound out over the close (the speakers, after the
 *   recording tap; LR2 and beatoraja cut it at once, which jars against the skin's closing animation), and calls
 *   `callback` after the theme's close time (LR2 `#CLOSE`, beatoraja `close`; OpenLR2 L7748-L7752,
 *   beatoraja `BMSPlayer` L693-L742) with no fade-out timer. A theme with no close time holds for
 *   {@link FAILED_CLOSE_MS}, fading its picture over it.
 */
export function beginExitSequence(
  ctx: PlayEndingContext,
  callback: () => void,
  options: ExitSequenceOptions = {},
): void {
  if (handedOver.has(ctx)) return;
  const handOver = (): void => {
    handedOver.add(ctx);
    callback();
  };
  if (ctx.exiting || ctx.disposed) {
    cancelPendingHandOver(ctx);
    handOver();
    return;
  }
  ctx.exiting = true;
  const at = ctx.playClock();
  if (options.failed === true) {
    const closeMs = ctx.theme.timing().closeMs;
    const holdMs = closeMs > 0 ? closeMs : FAILED_CLOSE_MS;
    ctx.theme.moment({ kind: 'exit-close', at });
    // LR2 stops every keysound and beatoraja every sound at once; here the sound fades with the close, as the picture
    // does. The post-tap gain keeps a recording's mix whole.
    ctx.audioBus?.fadeOutAudibleTo(0, holdMs);
    if (closeMs <= 0) {
      // No close time of its own: the picture fades over the hold (the built-in skins' look).
      ctx.exitFadeOutMs = holdMs;
      ctx.exitFadeStartedAt = at;
    } else {
      ctx.exitFadeOutMs = 0;
      ctx.exitFadeStartedAt = undefined;
    }
    ctx.exitCloseHandle = window.setTimeout(() => {
      ctx.exitCloseHandle = undefined;
      if (ctx.disposed) return;
      handOver();
    }, holdMs);
    return;
  }
  const fadeOutMs = ctx.theme.timing().fadeOutMs;
  ctx.exitFadeOutMs = fadeOutMs;
  if (fadeOutMs <= 0) {
    handOver();
    return;
  }
  ctx.exitFadeStartedAt = at;
  ctx.theme.moment({ kind: 'exit-fade-out', at });
  // Drive the audio bus's post-tap fade in lock-step with `applyExitFadeAlpha`'s screen-alpha animation. The fade
  // node sits AFTER the recording tap, so a recording in flight keeps capturing the unattenuated mix; only the
  // speakers go quiet.
  if (options.fadeAudio !== false) ctx.audioBus?.fadeOutAudibleTo(0, fadeOutMs);
  ctx.exitFadeOutHandle = window.setTimeout(() => {
    ctx.exitFadeOutHandle = undefined;
    if (ctx.disposed) return;
    handOver();
  }, fadeOutMs);
}

/** Drops the hand-over a running exit is waiting for (its fade-out's end, or a failed play's close). */
export function cancelPendingHandOver(ctx: Pick<PlayEndingContext, 'exitFadeOutHandle' | 'exitCloseHandle'>): void {
  if (ctx.exitFadeOutHandle !== undefined) {
    window.clearTimeout(ctx.exitFadeOutHandle);
    ctx.exitFadeOutHandle = undefined;
  }
  if (ctx.exitCloseHandle !== undefined) {
    window.clearTimeout(ctx.exitCloseHandle);
    ctx.exitCloseHandle = undefined;
  }
}

/**
 * The play as a result (`PlaySession.getResultData`): read off the play state (`playResultFromPlayState`), with the
 * graphs ending at the playhead so they reach the right edge even when the last judgment came well before the chart's
 * end, the clear lamp by the one clear-lamp rule, and each player's scores as the readouts show them (under LR2 with the
 * POOR judgments alone beside them, `judgedPoor`, so a record's BP counts each empty POOR once).
 */
export function getResultData(ctx: PlayEndingContext): PlayResult | undefined {
  if (!ctx.chart) {
    return undefined;
  }
  const gauge = ctx.gaugeState;
  const judgeWindows = ctx.judgeWindows !== undefined ? { judgeWindows: ctx.judgeWindows.note } : {};
  const battleMode = ctx.preparedChart?.battleMode;
  const battle = battleMode !== undefined ? { battleMode } : {};
  const result = playResultFromPlayState(ctx.playState, {
    chart: ctx.chart,
    ...(ctx.practice === true ? { practice: true } : {}),
    score: ctx.score,
    seconds: ctx.currentSeconds(),
    tempo: ctx.playedTempo,
    judgeRuleset: ctx.resolveJudgeRuleset(),
    fast: ctx.fastCount,
    slow: ctx.slowCount,
    ...(ctx.replay !== undefined ? { replay: ctx.replay } : {}),
    ...(ctx.options.replay !== undefined ? { playedReplay: ctx.options.replay } : {}),
    ...(ctx.options.autoPlay === true ? { autoPlay: true } : {}),
    ...(ctx.preparedChart !== undefined ? { scrollModifier: ctx.preparedChart.modifiers.scrollModifier } : {}),
    ...(ctx.preparedChart?.scrollModifierTimeline !== undefined
      ? { scrollModifierTimeline: ctx.preparedChart.scrollModifierTimeline }
      : {}),
    ...battle,
    ...judgeWindows,
  });
  const second = ctx.secondPlayer;
  return {
    ...result,
    ...(second !== undefined
      ? {
          secondPlayer: playResultFromPlayState(second.playState, {
            chart: ctx.chart,
            score: second.score,
            seconds: ctx.currentSeconds(),
            tempo: ctx.playedTempo,
            judgeRuleset: ctx.resolveJudgeRuleset(),
            ...(ctx.options.autoPlay === true ? { autoPlay: true } : {}),
            ...battle,
            ...judgeWindows,
          }),
        }
      : {}),
    ...(ctx.playState.courseCombo !== undefined
      ? {
          stageOutcome: {
            ruleset: ctx.resolveJudgeRuleset(),
            judge: {
              pgreat: ctx.score.perfect,
              great: ctx.score.great,
              good: ctx.score.good,
              bad: ctx.score.bad,
              poor: ctx.score.poor,
              emptyPoor: ctx.score.emptyPoor,
            },
            fast: ctx.fastCount,
            slow: ctx.slowCount,
            exScore: ctx.score.exScore,
            noteCount: ctx.score.total,
            ...(ctx.score.minePoor !== undefined ? { minePoor: ctx.score.minePoor } : {}),
            ...(ctx.score.judgedNotes !== undefined ? { judgedNotes: ctx.score.judgedNotes } : {}),
            ...(ctx.score.fullCombo !== undefined ? { fullCombo: ctx.score.fullCombo } : {}),
            ...(ctx.score.playedNoteCount !== undefined ? { playedNoteCount: ctx.score.playedNoteCount } : {}),
            maxCombo: ctx.playState.maxCombo,
            gauge: {
              type: gauge.type ?? 'GROOVE',
              ...(gauge.values ? { values: { ...gauge.values } } : {}),
              final: ctx.playState.gauge,
              cleared: ctx.playState.cleared,
              ...(gauge.failedMidPlay ? { failedMidPlay: true } : {}),
            },
            course: { combo: ctx.playState.courseCombo.combo, maxCombo: ctx.playState.courseCombo.maxCombo },
          },
        }
      : {}),
  };
}
