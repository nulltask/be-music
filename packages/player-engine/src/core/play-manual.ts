import { resolveLandmineDamageBase } from '@be-music/chart-model';
import { resolveAutoScratchChannels } from './auto-scratch.ts';
import { conditionalClock } from './conditional-play.ts';
import type { PlayerHCNLaneState } from './ui-signal-bus.ts';
import { insertPendingAutoLongNote, resolvePlayableLongNoteMode } from './judge-rules.ts';
import { hasHellChargeTicks } from '../ruleset/long-note.ts';
import { formatSeconds, resolveAltModifierLabel } from '../utils.ts';
import {
  createJudgeCoreState,
  isJudgeCoreSettled,
  isJudgingClosed,
  resolveJudgeInputChannels,
  runJudgeCoreStep,
  type JudgeCoreEffectSink,
  type JudgeCoreInput,
  type JudgeCoreState,
} from './judge-core.ts';
import { resolveJudgeNowMsFromPressedAt } from './engine-clock.ts';
import { formatJudgeWindowSet, printLaneMap, writeRuntimeEventLog } from './engine-trace.ts';
import { createAutoJudge, type AutoPlayJudge } from './play-auto.ts';
import { createKeyStateInference } from './play-key-inference.ts';
import { createScratchSpinByToken, resolvePressSpin } from './scratch-spin.ts';
import { keyboardInputSource, type InputSource } from './input-source.ts';
import type { PlaySession } from './play-session.ts';
import type { JudgeStrategy, PlayJudge, PlayLaneCommand } from './play-strategy.ts';
import { createPracticeLoopInput } from './practice-loop-input.ts';

/**
 * The manual judge strategy: the deterministic judge core (`judge-core.ts`) fed the play clock's time once per tick and
 * every key the player presses and releases, stamped with the instant it went down (`pressedAt`). An input runtime that
 * declares its releases (`PlayerInputRuntime.reportsKeyReleases`, a browser) is key-state input from its first key.
 * Otherwise, until the input reports a release (`kitty-state`), its presses go through a key-state inference
 * (`play-key-inference.ts`), which infers when each key came up.
 */

/**
 * The judge core of a manual play or a replay. `judgeMsPerChartSecond` is the millisecond domain the release margins
 * and the key-state inference's graces run in: live play runs them on the playback clock at the tempo it started at
 * (after a tempo change, on chart time at that tempo, `TempoClock.initialTempoMsAt`, so the domain stays linear in
 * chart time); a replay has no wall clock to honour, so it runs them on chart time and its judgments do not depend on
 * `speed`.
 */
export function createPlayJudgeCore(
  session: PlaySession,
  judgeMsPerChartSecond: number,
  practiceFromSeconds?: number,
): JudgeCoreState {
  const { playbackChart, resolvedJSON } = session;
  return createJudgeCoreState(
    {
      ruleset: session.ruleset,
      scorableNotes: playbackChart.scorableNotes,
      landmineNotes: playbackChart.landmineNotes,
      invisibleNotes: playbackChart.invisibleNotes,
      dummyNotes: playbackChart.dummyNotes,
      laneSoundNotes: playbackChart.laneSoundNotes,
      scratchChannels: new Set(
        playbackChart.laneBindings.filter((binding) => binding.isScratch).map((binding) => binding.channel),
      ),
      autoScratch: session.autoScratch,
      autoScratchChannels: resolveAutoScratchChannels(
        session.options,
        playbackChart.laneBindings.filter((binding) => binding.isScratch).map((binding) => binding.channel),
      ),
      ...(session.anyKey ? { anyKey: true } : {}),
      judgeMsPerChartSecond,
      // Only the terminal log writes traces; with a UI they would be built and discarded on every judgment.
      omitTraceEffects: session.uiEnabled,
      wavResources: session.wavResources,
      ...(session.options.landmineSampleKeys !== undefined
        ? { landmineSampleKeys: session.options.landmineSampleKeys }
        : {}),
      idBase: session.idBase,
      sourceFormat: resolvedJSON.sourceFormat,
      mineDamageBase: resolveLandmineDamageBase(resolvedJSON),
      // LR2 negative-BPM reversal (#134): timing stays monotonic (the resolver integrates |BPM|), but from this chart
      // time on LR2's event pump freezes and presses are judged on the mirrored clock. The realtime audio streams are
      // already cut there (`collectRealtimeAudioTriggers` / `collectRealtimeAudioVolumeEvents`).
      get reversalSeconds() {
        const active = conditionalClock(session.conditional)?.reversal;
        return (active ? active.point : session.resolvedChart.reversal)?.seconds;
      },
      reversalAnchor: session.reversalAnchor,
      endOnFailure: session.endOnFailure,
      startSeconds: session.chartStartSeconds,
      ...(practiceFromSeconds !== undefined ? { practiceFromSeconds } : {}),
      ...(session.conditional !== undefined ? { conditional: session.conditional } : {}),
    },
    session.score,
  );
}

/** The parts of a {@link PlayJudge} every judge-core strategy shares. */
export function judgeCoreJudge(
  session: PlaySession,
  judgeCore: JudgeCoreState,
): Pick<PlayJudge, 'isSettled' | 'isClosed' | 'finish' | 'abort' | 'settledThroughSeconds'> {
  const empty: readonly PlayerHCNLaneState[] = [];
  session.readHCNLanes = (seconds) => {
    if (judgeCore.hcnPassing.size === 0 && judgeCore.pendingAutoScratchLongNotes.length === 0) return empty;
    const lanes: PlayerHCNLaneState[] = [];
    for (const [channel, first] of judgeCore.hcnPassing) {
      for (let passing: typeof first | undefined = first; passing !== undefined; passing = passing.next) {
        if (seconds < passing.note.seconds || seconds >= passing.endUs / 1e6) continue;
        lanes.push({
          channel,
          gaining: passing.tailGood || (judgeCore.laneHolds.get(channel)?.activeTokens.size ?? 0) > 0,
        });
        break;
      }
    }
    for (const { note, endSeconds } of judgeCore.pendingAutoScratchLongNotes) {
      if (seconds >= note.seconds && seconds < endSeconds && hasHellChargeTicks(resolvePlayableLongNoteMode(note))) {
        lanes.push({ channel: note.channel, gaining: true });
      }
    }
    return lanes;
  };
  return {
    isSettled: () => isJudgeCoreSettled(judgeCore),
    isClosed: () => isJudgingClosed(judgeCore),
    finish: () =>
      runJudgeCoreStep(judgeCore, { kind: 'finish', totalSeconds: session.totalSeconds }, session.applyJudgeEffect),
    abort: () => runJudgeCoreStep(judgeCore, { kind: 'abort' }, session.applyJudgeEffect),
    settledThroughSeconds: () => judgeCore.advancedThroughSeconds,
  };
}

/** The no-TUI introduction of a manual play (and a replay). */
export function writeManualIntro(session: PlaySession): void {
  const { writeOutput, playbackChart, ruleset } = session;
  const highSpeedModifierLabel = resolveAltModifierLabel();
  writeOutput('Manual play start\n');
  writeOutput(`Lane mode: ${playbackChart.laneDisplayMode}\n`);
  if (session.randomPatternSummary) {
    writeOutput(`${session.randomPatternSummary}\n`);
  }
  if (session.autoScratch) {
    writeOutput('Mode: AUTO SCRATCH (16ch/26ch only)\n');
  }
  writeOutput(`Judgment window (${ruleset.id}): ${formatJudgeWindowSet(ruleset.windows.note)}\n`);
  writeOutput('Press Space to pause/resume.\n');
  writeOutput('Press Shift+R to restart.\n');
  writeOutput(`Press ${highSpeedModifierLabel}+odd lane key to decrease HIGH-SPEED.\n`);
  writeOutput(`Press ${highSpeedModifierLabel}+even lane key to increase HIGH-SPEED.\n`);
  writeOutput('Press Ctrl+C to quit.\n');
  writeOutput('Press Esc to stop and open result.\n');
  printLaneMap(writeOutput, playbackChart.laneBindings);
}

type LaneInputCommand = Extract<PlayLaneCommand, { kind: 'lane-input' }>;
type KeyStateCommand = Extract<PlayLaneCommand, { kind: 'kitty-state' }>;

/** Writes the no-TUI trace of the player's keys. */
function createInputTrace(writeOutput: PlaySession['writeOutput']) {
  return (seconds: number, action: string, tokens: readonly string[]): void => {
    writeRuntimeEventLog(writeOutput, 'input', [
      ['time', formatSeconds(seconds)],
      ['action', action],
      ['tokens', tokens.join(',')],
    ]);
  };
}

/** The physical key a lane command reports, for the replay. */
const codeOf = ({ code }: PlayLaneCommand): { code?: string } => (code !== undefined ? { code } : {});

/** What pressed `tokens`: each physical key is its own source, and a touch zone or a controller names its own. */
function sourceOf(command: PlayLaneCommand, tokens: readonly string[]): { source?: InputSource } {
  const source = command.source ?? keyboardInputSource(tokens);
  return source !== undefined ? { source } : {};
}

function createManualJudge(session: PlaySession): PlayJudge {
  const { tempoClock, uiEnabled, writeOutput, tracer, applyJudgeEffect } = session;
  const { inputTokenToChannels } = session.playbackChart;
  // The odd-even rule: each scratch key's spin, for presses whose input reports none.
  const scratchSpinByToken = createScratchSpinByToken(session.playbackChart.laneBindings);
  let judgeCore = createPlayJudgeCore(session, 1000 / tempoClock.initialTempo);
  let coreJudge = judgeCoreJudge(session, judgeCore);
  // Input that reports its key releases: declared by the input runtime before the play, or else detected from the first
  // `kitty-state` command. Until then when each key came up is inferred, and the inference watches the judge's effects.
  let inputReportsReleases = session.inputRuntime?.reportsKeyReleases === true;
  // Where the judge's effects go: the session, but while a PRACTICE loop judges carried input (`takeLoopInput`).
  let judgeSink = applyJudgeEffect;
  const inferringSink: JudgeCoreEffectSink = (effect) => {
    keyState.observe(effect);
    judgeSink(effect);
  };
  const step = (input: JudgeCoreInput): void => {
    runJudgeCoreStep(judgeCore, input, inputReportsReleases ? judgeSink : inferringSink);
  };
  const candidateChannelsBuffer = new Set<string>();
  const mapInputChannels = (tokens: readonly string[], additionalTokens?: readonly string[]): ReadonlySet<string> =>
    resolveJudgeInputChannels(
      judgeCore.config,
      inputTokenToChannels,
      candidateChannelsBuffer,
      tokens,
      additionalTokens,
    );
  const traceInput = createInputTrace(writeOutput);
  const createKeyState = () =>
    createKeyStateInference(
      judgeCore,
      step,
      uiEnabled ? undefined : (seconds, tokens) => traceInput(seconds, 'inferred-release', tokens),
    );
  let keyState = createKeyState();
  // The instant (playback-clock ms) the last press or release was stamped at. Each lane command is stamped as it is
  // drained: the playback clock read then, moved back by the age of its `pressedAt` on the wall clock. The playback
  // clock follows the audio clock, which moves a render quantum at a time (Web Audio's `currentTime`), while the wall
  // clock moves smoothly, so a command drained just after another can read older than it even though it happened later:
  // a short tap's release came out a few hundred µs before its press. Commands are drained in the order they happened,
  // so none is stamped before the one drained ahead of it.
  let lastStampMs = Number.NEGATIVE_INFINITY;
  const stampMs = (drainNowMs: number, pressedAt: number | undefined): number => {
    lastStampMs = Math.max(lastStampMs, resolveJudgeNowMsFromPressedAt(drainNowMs, pressedAt));
    return lastStampMs;
  };

  const { practicePreviewShift } = session.playbackChart;
  const loopInput = practicePreviewShift && createPracticeLoopInput(practicePreviewShift, () => session.totalSeconds);

  /** Judges a press at chart second `nowSec`, judge millisecond `nowMs`. */
  const press = (command: LaneInputCommand, nowSec: number, nowMs: number): void => {
    const candidateChannels = mapInputChannels(command.tokens);
    if (candidateChannels.size === 0) {
      return;
    }
    const spin = resolvePressSpin(command.spin, command.tokens, scratchSpinByToken);
    const { tokens } = command;
    const from = sourceOf(command, tokens);
    if (!inputReportsReleases) {
      keyState.press(candidateChannels, tokens, nowSec, nowMs, from.source, spin);
      return;
    }
    const spun = spin !== undefined ? { spin } : {};
    step({ kind: 'press', channels: candidateChannels, tokens, nowSec, nowMs, ...from, ...spun, ...codeOf(command) });
  };
  /** Holds the keys that went down, and lets those go that came up at chart second `nowSec`. */
  const changeKeys = (command: KeyStateCommand, nowSec: number, nowMs: number): void => {
    const heldTokens = [...command.pressTokens, ...command.repeatTokens];
    const heldChannels = mapInputChannels(command.pressTokens, command.repeatTokens);
    step({ kind: 'hold', channels: heldChannels, tokens: heldTokens, ...sourceOf(command, heldTokens) });
    const { releaseTokens: tokens } = command;
    const channels = mapInputChannels(tokens);
    if (channels.size === 0) return;
    step({ kind: 'release', channels, tokens, ...sourceOf(command, tokens), nowSec, nowMs, ...codeOf(command) });
  };
  /** Keeps a press for the next round of a PRACTICE loop when it hits that round's note, sounding it as any press does. */
  const keepForNextRound = (command: LaneInputCommand, nowSec: number): boolean => {
    const channels = mapInputChannels(command.tokens);
    const note = loopInput?.keepPress(judgeCore, command, channels, nowSec);
    if (note === undefined) return false;
    for (const channel of channels) applyJudgeEffect({ kind: 'ui', command: { kind: 'flash-lane', channel } });
    for (const event of note.soundEvents ?? [note.event])
      applyJudgeEffect({ kind: 'sound', source: 'manual-note', event, seconds: nowSec, channel: note.channel });
    return true;
  };

  // The AUTO judge while AUTO has the lanes (`setAutoPlay`): it judges, and the player's keys are dropped.
  let auto: AutoPlayJudge | undefined;
  const setAutoPlay = (enabled: boolean, nowSec: number): boolean => {
    if (enabled === (auto !== undefined)) return false;
    if (auto === undefined) {
      keyState.stop();
      loopInput?.take();
      auto = createAutoJudge(session, {
        fromSeconds: nowSec,
        combo: judgeCore.combo,
        // The long notes the player holds and the ones AUTO SCRATCH plays: AUTO finishes them.
        longNotes: [
          ...[...judgeCore.activeLongNotes.values()].map(({ note, endSeconds }) => ({ note, endSeconds })),
          ...judgeCore.pendingAutoScratchLongNotes,
        ],
      });
      return true;
    }
    const handover = auto.handOver(nowSec);
    auto = undefined;
    // A fresh core: it judges the notes still unjudged, and nothing the player held before AUTO took the lanes.
    judgeCore = createPlayJudgeCore(session, 1000 / tempoClock.initialTempo);
    judgeCore.combo = handover.combo;
    judgeCore.advancedThroughSeconds = handover.fromSeconds;
    judgeCore.settledThroughSeconds = handover.fromSeconds;
    // The long notes AUTO was holding end by themselves, as AUTO SCRATCH's do.
    for (const held of handover.longNotes) {
      insertPendingAutoLongNote(judgeCore.pendingAutoScratchLongNotes, held.note, held.endSeconds);
    }
    coreJudge = judgeCoreJudge(session, judgeCore);
    keyState = createKeyState();
    lastStampMs = Number.NEGATIVE_INFINITY;
    return true;
  };

  return {
    isSettled: () => (auto ?? coreJudge).isSettled(),
    isClosed: () => (auto ?? coreJudge).isClosed(),
    finish: () => (auto ?? coreJudge).finish(),
    abort: () => (auto ?? coreJudge).abort?.(),
    settledThroughSeconds: () => (auto ?? coreJudge).settledThroughSeconds(),
    advanceTo: (seconds) => {
      if (auto !== undefined) auto.advanceTo!(seconds);
      else step({ kind: 'advance', nowSec: seconds, nowMs: seconds * judgeCore.config.judgeMsPerChartSecond });
    },
    setAutoPlay,
    seek: (seconds) => {
      // AUTO rebuilds its judgments from the start, as an AUTO play does.
      if (auto !== undefined) return auto.seek!(seconds);
      keyState.stop();
      loopInput?.take();
      // The `#CONDITIONAL` blocks passed take their branches here, so the seek starts the sounds still ringing by them.
      judgeCore = createPlayJudgeCore(session, 1000 / tempoClock.initialTempo, seconds);
      coreJudge = judgeCoreJudge(session, judgeCore);
      keyState = createKeyState();
      lastStampMs = Number.NEGATIVE_INFINITY;
      return { judgments: [], heldLongNotes: [] };
    },
    takeLoopInput: () => {
      const carried = loopInput?.take() ?? [];
      return (shiftSeconds, nowSec) => {
        if (auto !== undefined) return;
        // A key event around the loop keeps its own instant, though the round starts later: nothing is settled yet.
        judgeCore.settledThroughSeconds = Number.NEGATIVE_INFINITY;
        for (const { command, seconds, note } of carried) {
          const atSec = seconds - shiftSeconds;
          const atMs = atSec * judgeCore.config.judgeMsPerChartSecond;
          if (command.kind === 'kitty-state') {
            changeKeys(command, atSec, atMs);
            continue;
          }
          // The press sounded its note already. Going back stopped the sound, so it goes on from where it was.
          const sounded = note?.soundEvents ?? (note === undefined ? [] : [note.event]);
          judgeSink = (effect) => {
            if (effect.kind === 'sound' && sounded.includes(effect.event)) {
              session.audioSession?.triggerEventAt?.(effect.event, nowSec - atSec);
            } else applyJudgeEffect(effect);
          };
          press(command, atSec, atMs);
          judgeSink = applyJudgeEffect;
        }
      };
    },
    judge: (tick) => {
      if (auto !== undefined) {
        auto.judge(tick);
        return;
      }
      if (!inputReportsReleases) {
        keyState.releaseBefore(tick.nowSec);
      }
      step({ kind: 'advance', nowSec: tick.nowSec, nowMs: tempoClock.initialTempoMsAt(tick.nowMs) });
      // The presses drained since the last tick and this advance make one judging pass, as LR2's loop judges them.
      session.settleJudgeTiming();
    },
    judgedThroughSeconds: (tick) => tick.nowSec,
    handleLaneCommand: (command) => {
      const clock = session.clock;
      if (clock === undefined) {
        // Before the chart starts there is nothing to judge.
        return;
      }
      const commandSeconds = (): number => tempoClock.chartSecondsAt(clock.nowMs());
      if (command.kind === 'kitty-state') {
        if (!inputReportsReleases) {
          // The input reports its keys' state: its own releases take over from the inference.
          inputReportsReleases = true;
          keyState.stop();
        }
        if (auto !== undefined) return;
        if (!uiEnabled) {
          if (command.pressTokens.length > 0) traceInput(commandSeconds(), 'press', command.pressTokens);
          if (command.repeatTokens.length > 0) traceInput(commandSeconds(), 'repeat', command.repeatTokens);
          if (command.releaseTokens.length > 0) traceInput(commandSeconds(), 'release', command.releaseTokens);
        }
        // A release is judged and recorded at the key event's own instant, like a press.
        const releases = mapInputChannels(command.releaseTokens).size > 0;
        const changedAtMs = releases ? stampMs(clock.nowMs(), command.pressedAt) : clock.nowMs();
        const changedAtSec = tempoClock.chartSecondsAt(changedAtMs);
        changeKeys(command, changedAtSec, tempoClock.initialTempoMsAt(changedAtMs));
        loopInput?.keepKeyChange(command, changedAtSec);
        return;
      }
      if (clock.isPaused() || auto !== undefined) {
        return;
      }
      // The runtime adapter (web / node) stamps the OS-level key event as `pressedAt`; moving the playback clock back by
      // the wall-clock delta judges the press at the player's true timing instead of the engine's drain time (see
      // `resolveJudgeNowMsFromPressedAt` for the bounds), and no earlier than the command drained before it. The judge
      // core moves it past the timed judgments it has settled since (`resolveInputSeconds`).
      const pressedAtMs = stampMs(clock.nowMs(), command.pressedAt);
      const nowSec = tempoClock.chartSecondsAt(pressedAtMs);
      if (!uiEnabled) {
        traceInput(nowSec, 'lane-input', command.tokens);
      }
      // The volume changes due by the write head apply to the keysound the press plays.
      session.volumeChanges.triggerUntil(tempoClock.chartSecondsAt(clock.scheduledMs()));
      tracer.flushUntil(nowSec);
      if (keepForNextRound(command, nowSec)) return;
      press(command, nowSec, tempoClock.initialTempoMsAt(pressedAtMs));
    },
  };
}

/** Manual play: the player's keys, judged live. */
export const manualStrategy: JudgeStrategy = {
  mode: 'manual',
  estimatesActiveAudio: false,
  writeIntro: writeManualIntro,
  createJudge: createManualJudge,
};
