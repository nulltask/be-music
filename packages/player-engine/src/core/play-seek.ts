import { firesBeforeTempoReversal } from '@be-music/chart-model';
import { resolveBmsonBGAEventInput, type BmsonBGAEventInput } from './bmson-bga.ts';
import {
  advanceConditionalPlay,
  conditionalPlayValues,
  isConditionalSoundPlayed,
  nextConditionalSeconds,
  resetConditionalPlay,
} from './conditional-play.ts';
import { resolveChartTextInput, type ChartTextInput } from './chart-text.ts';
import { resolveReplayQuitUs } from '../replay/end.ts';
import { formatSeconds } from '../utils.ts';
import { writeRuntimeEventLog } from './engine-trace.ts';
import type { SessionPlaybackChart } from './chart-in-play.ts';
import type { JudgeCoreEffectSink } from './judge-core-types.ts';
import { activateReversal } from './play-reversal.ts';
import type { PlaySession } from './play-session.ts';
import type { PlayJudge } from './play-strategy.ts';
import type {
  PlayerUIFrameSummary,
  PlayerUIPassedNote,
  PlayerUISeekJudgment,
  PlayerUISeekSnapshot,
} from './ui-signal-bus.ts';
import { describePassedNote, noteOwesTailMiss } from './judge-core-score.ts';

/**
 * Seeking: a command to the running play, handled by the play loop between two ticks (ADR 0016). The play is never
 * started again: its audio, its chart time and its judge move to the second sought, and the host is told through a
 * `seek` UI command and a frame of the next generation.
 */

/** A judge-core effect sink that keeps, of a judge rebuilt from the start, only the judgments it makes. */
export interface SeekRebuildSink {
  readonly emit: JudgeCoreEffectSink;
  readonly judgments: PlayerUISeekJudgment[];
  readonly bmsonBGAInputs: BmsonBGAEventInput[];
  readonly chartTextInputs: ChartTextInput[];
}

/**
 * The sink a judge is re-simulated into when it seeks: nothing is heard, shown or traced, and every judgment is kept
 * with the chart second it was made at and the gauge and EX score of `summary` right after it.
 */
export function createSeekRebuildSink(summary: Readonly<PlayerUIFrameSummary>): SeekRebuildSink {
  const judgments: PlayerUISeekJudgment[] = [];
  const bmsonBGAInputs: BmsonBGAEventInput[] = [];
  const chartTextInputs: ChartTextInput[] = [];
  let seconds = 0;
  return {
    judgments,
    bmsonBGAInputs,
    chartTextInputs,
    emit: (effect) => {
      const bgaInput = resolveBmsonBGAEventInput(effect);
      if (bgaInput) bmsonBGAInputs.push(bgaInput);
      const textInput = resolveChartTextInput(effect);
      if (textInput) chartTextInputs.push(textInput);
      if ('seconds' in effect && effect.seconds !== undefined) seconds = effect.seconds;
      if (effect.kind !== 'judge-combo') return;
      judgments.push({
        judge: effect.judge,
        combo: effect.combo,
        ...(effect.channel !== undefined ? { channel: effect.channel } : {}),
        ...(effect.signedDeltaMs !== undefined ? { deltaMs: effect.signedDeltaMs } : {}),
        ...(effect.poor !== undefined ? { poor: effect.poor } : {}),
        ...(effect.keepsNote !== undefined ? { keepsNote: effect.keepsNote } : {}),
        seconds,
        ...(summary.gauge !== undefined ? { gauge: summary.gauge.current } : {}),
        exScore: summary.exScore,
      });
    },
  };
}

/** Clears what the judge marked on the play's notes (judged, the long-note visibility), so it can judge them again. */
export function resetPlayNotes(chart: SessionPlaybackChart): void {
  for (const notes of [chart.notes, chart.renderNotes, chart.scorableNotes, chart.invisibleNotes]) {
    for (const note of notes) {
      note.judged = false;
      delete note.missDeltaMs;
      delete note.missIsBad;
      note.visibleUntilBeat = undefined;
    }
  }
  for (const mine of chart.landmineNotes) mine.judged = false;
}

/**
 * How far before `judgeFromSeconds` a seek rebuilds its judge and realtime audio to ({@link applySeek}): past the
 * realtime audio's trigger slack, so a note or sound right on it is still to come.
 */
const SEEK_JUDGE_FROM_EPSILON_SECONDS = 1e-4;

/** The chart second a replay stops at, because the play it replays was given up there. */
export function resolveReplayStopSeconds({
  replay,
  options: { replayEnd },
}: Pick<PlaySession, 'replay' | 'options'>): number | undefined {
  const quitUs = replay && replayEnd !== undefined ? resolveReplayQuitUs(replayEnd) : undefined;
  return quitUs === undefined ? undefined : quitUs / 1_000_000;
}

/**
 * The seek target between the play's start and the chart's end, or where the play of a replay was given up; a non-finite
 * value goes to the start.
 */
export function clampSeekSeconds(session: PlaySession, seconds: number): number {
  const { chartStartSeconds } = session;
  if (!Number.isFinite(seconds)) return chartStartSeconds;
  const replayStop = resolveReplayStopSeconds(session);
  const endSeconds =
    replayStop === undefined
      ? session.totalSeconds
      : Math.min(session.totalSeconds, Math.max(chartStartSeconds, replayStop));
  return Math.max(chartStartSeconds, Math.min(seconds, endSeconds));
}

/** What a seek rebuilt one player to: its summary and combos there, copied, and the judgments it made before. */
function createSeekSnapshot(
  player: Pick<PlaySession, 'score' | 'summary'>,
  judgments: PlayerUISeekJudgment[],
  passedNotes: PlayerUIPassedNote[] = [],
): PlayerUISeekSnapshot {
  const { gauge, course, ...counts } = player.summary;
  const { combo, maxCombo } = player.score.scoreTracker;
  return {
    summary: {
      ...counts,
      ...(gauge !== undefined ? { gauge: { ...gauge } } : {}),
      ...(course !== undefined ? { course: { ...course } } : {}),
    },
    combo,
    maxCombo,
    judgments,
    ...(passedNotes.length > 0 ? { passedNotes } : {}),
  };
}

/** The notes of a rebuilt play that went by after they had drawn their one miss (`RulesetConfig.oneMissPerNote`). */
function listPassedNotes({ ruleset, playbackChart }: PlaySession): PlayerUIPassedNote[] {
  if (ruleset.oneMissPerNote !== true) return [];
  return playbackChart.scorableNotes
    .filter((note) => note.judged && note.missDeltaMs !== undefined && !noteOwesTailMiss(ruleset, note))
    .map(describePassedNote);
}

/**
 * Applies a seek to chart second `seconds` at play-clock time `nowMs`, when the judge can seek; returns the second it
 * went to, or `undefined` when it could not. The audio session stops what plays and resets its gains (`seek`), the
 * volume changes before the target apply again and the sounds still ringing there start partway; chart time re-bases on
 * the play clock at the tempo in force (a paused play stays paused); the judge rebuilds its state from the start; the
 * UI buses drop what they still hold of the old position and get the `seek` command, the long notes held across the
 * target and a cleared POOR image; and a frame at the target goes out. A play that seeks records no replay.
 *
 * `judgeFromSeconds` (at most `seconds`) is where the judge and the realtime audio go to instead: the notes and sounds
 * from it on are still to come, judged and played on the next tick, while the clock goes on from `seconds`. A seamless
 * PRACTICE loop goes back to its range's start this way, carrying the time it overshot, without skipping the notes on
 * the range's first beat. The judge rebuilds to just before it, so a note on it is judged live: AUTO play plays it.
 */
export function applySeek(
  session: PlaySession,
  judge: PlayJudge,
  seconds: number,
  nowMs: number,
  judgeFromSeconds?: number,
): number | undefined {
  if (judge.seek === undefined) return undefined;
  const { audioSession, uiEnabled, uiSignals, secondPlayer } = session;
  const target = clampSeekSeconds(session, seconds);
  const from = judgeFromSeconds === undefined ? target : Math.min(target, clampSeekSeconds(session, judgeFromSeconds));
  session.replayRecorder?.discard();
  session.seekGeneration += 1;
  session.keyBoundBGA?.reset();
  const generation = session.seekGeneration;

  audioSession?.seek?.(target);
  // Up to `from` the sounds still ringing start partway; those from it on fire as the next tick reaches them.
  const rebuildTo =
    from < target ? Math.max(session.chartStartSeconds, from - SEEK_JUDGE_FROM_EPSILON_SECONDS) : target;
  const resumeBackground = (): void =>
    session.backgroundAudio.seek(rebuildTo, (sound, offsetSeconds) => {
      if (
        firesBeforeTempoReversal(session.chartInPlay.reversal, sound.seconds, sound.event.channel) &&
        isConditionalSoundPlayed(session.conditional, sound.event, sound.seconds)
      )
        audioSession?.triggerEventAt?.(sound.event, offsetSeconds);
    });
  // On a chart with `#CONDITIONAL` blocks they wait for the rebuilt judge to take the blocks' branches.
  if (!session.conditional) {
    session.volumeChanges.seek(rebuildTo);
    resumeBackground();
  }
  // Chain notes queued before the seek are dropped. A replay's rebuild queues its presses' chain notes again, starting
  // the ones already due partway; a live play has no presses before the seek to sound.
  session.chainSounds.clear();
  session.tempoClock.rebase(nowMs, target);
  if (!session.replay && session.reversalAnchor) session.reversalAnchor.seconds = Infinity;
  session.resetScore();
  resetPlayNotes(session.playbackChart);
  // The rebuilt judge takes the `#CONDITIONAL` blocks again as it passes them.
  for (const conditional of [session.conditional, session.secondPlayer?.conditional]) {
    if (conditional !== undefined) resetConditionalPlay(conditional, session.playbackChart);
  }
  // The volume changes up to the first block. Those behind one apply as the rebuild takes its branch, before the rebuild
  // starts the notes' sounds still ringing.
  if (session.conditional) session.volumeChanges.seek(rebuildTo);
  const rebuilt = judge.seek(rebuildTo);
  if (session.conditional) resumeBackground();
  // The branches the rebuild took can move the reversal.
  session.endsAtReversal = activateReversal(session, target, true);
  session.bmsonBGA?.reset(rebuilt.bmsonBGAInputs);
  session.chartText?.reset(rebuilt.chartTextInputs);

  // What the buses still hold belongs to the old position.
  uiSignals.drainCommands();
  session.activeStateSignals?.drainPendingJudgeCombos();
  if (uiEnabled) {
    uiSignals.pushCommand({
      kind: 'seek',
      generation,
      seconds: target,
      snapshot: {
        ...createSeekSnapshot(session, rebuilt.judgments, listPassedNotes(session)),
        ...(secondPlayer !== undefined
          ? { secondPlayer: createSeekSnapshot(secondPlayer, rebuilt.judgments2P ?? []) }
          : {}),
      },
    });
    for (const held of rebuilt.heldLongNotes) {
      if (held.endBeat !== undefined) {
        uiSignals.pushCommand({ kind: 'hold-lane-until-beat', channel: held.channel, beat: held.endBeat });
      }
      uiSignals.pushCommand({ kind: 'long-note-start', channel: held.channel, beat: held.beat, mode: held.mode });
    }
    for (const passing of rebuilt.hellChargeNotes ?? []) {
      uiSignals.pushCommand({
        kind: 'hell-charge',
        channel: passing.channel,
        beat: passing.beat,
        state: passing.state,
      });
    }
    uiSignals.pushCommand({ kind: 'clear-poor-bga' });
  } else {
    writeRuntimeEventLog(session.writeOutput, 'seek', [
      ['time', formatSeconds(target)],
      ['generation', generation],
    ]);
  }
  session.tracer.flushUntil(target);
  session.publishUIFrame(target, session.beatAtSeconds(target));
  return target;
}

/**
 * The chart second a PRACTICE play starts at (`play`) or goes back to (`loop`). The `#CONDITIONAL` blocks ahead of it
 * can change the tempo there, so they are taken first, with the score the play starts with: the start stays where it is
 * in the score. The seek there takes the blocks again.
 */
export function resolvePracticeStart(session: PlaySession, from: 'play' | 'loop'): number {
  const { conditional, playbackChart, score, summary } = session;
  if (conditional?.practiceStart === undefined)
    return from === 'play' ? session.startAtSeconds : session.practiceLoopStartSeconds;
  session.resetScore();
  conditional.isClosed = undefined;
  resetConditionalPlay(conditional, playbackChart);
  const { combo, maxCombo } = score.scoreTracker;
  const values = conditionalPlayValues(conditional, session.ruleset.noteCount, summary, combo, maxCombo);
  for (let cursor = 0; ;) {
    const blockSeconds = nextConditionalSeconds(conditional, cursor);
    const startSeconds = conditional.practiceStart[from];
    if (blockSeconds === undefined || blockSeconds >= startSeconds) return startSeconds;
    cursor = advanceConditionalPlay(
      conditional,
      playbackChart,
      cursor,
      blockSeconds,
      () => session.chartInPlay.reversal?.seconds,
      () => values,
    );
  }
}

/** What the play loop knows on a tick when it asks whether a looping PRACTICE play goes back to its start. */
export interface PracticeLoopTick {
  /** The chart second of the tick. */
  nowSec: number;
  /** The play's end: a practice play's is the head of the bar after its range (`PreparedPlaybackChartData.totalSeconds`). */
  totalSeconds: number;
  /** Nothing is left to judge ({@link PlayJudge.isSettled}). */
  settled: boolean;
  /** Judging closed on an emptied survival gauge ({@link PlayJudge.isClosed}). */
  closed: boolean;
  /** The play clock passed the play's horizon (its end, the widest BAD reach and a second of grace). */
  pastHorizon: boolean;
  /** The loop is seamless (no rest after the range): it goes back at the end without waiting for the last judgments. */
  seamless?: boolean;
}

/**
 * Whether a looping PRACTICE play (`PlayPractice.loop`, #949) goes back to its start on this tick: when its gauge
 * emptied, or once the play's end is reached with every note judged — or at the horizon at the latest, where a play
 * that did not loop would end.
 */
export function isPracticeLoopDue(tick: Readonly<PracticeLoopTick>): boolean {
  if (tick.closed || tick.pastHorizon) return true;
  return (tick.settled || tick.seamless === true) && tick.nowSec >= tick.totalSeconds;
}

/**
 * PRACTICE's loop (#949): moves the play back to where it loops from (`PlaySession.practiceLoopStartSeconds`, the head
 * of the rest bars before the range, or the range itself), `overshootSeconds` on for a seamless loop that went past the
 * range's end (the notes and sounds from the loop's start on still come, `applySeek`'s `judgeFromSeconds`), at
 * play-clock time `nowMs`, as a seek there does (`applySeek`): the audio stops what still rings, the judge,
 * the score, the combo and the gauge go back to the practice settings, the notes are judged again, and the host gets a
 * `seek` UI command and a frame of the next generation, keeping the samples, the BGA and the skin it loaded. Returns
 * the second it went to, or `undefined` when the judge cannot seek.
 *
 * With `overshootSeconds` the chart goes on into the next round, so the presses made for that round's first notes
 * before the play went back are judged there (`PlayJudge.takeLoopInput`). Without it (the round ended on an empty gauge,
 * or waited for its last judgments) the next round starts from nothing.
 */
export function restartPractice(
  session: PlaySession,
  judge: PlayJudge,
  nowMs: number,
  overshootSeconds?: number,
): number | undefined {
  const { totalSeconds } = session;
  const judgeCarried = judge.takeLoopInput?.();
  const loopStart = resolvePracticeStart(session, 'loop');
  const restarted = applySeek(session, judge, loopStart + Math.max(0, overshootSeconds ?? 0), nowMs, loopStart);
  if (restarted !== undefined && overshootSeconds !== undefined) judgeCarried?.(totalSeconds - loopStart, restarted);
  return restarted;
}
