import { collectZoneInnerNotes } from './judged-zones.ts';
import type { PlayerHCNLaneState } from './ui-signal-bus.ts';
import { resolveAltModifierLabel } from '../utils.ts';
import {
  createAutoJudgeState,
  isAutoJudgeSettled,
  runAutoJudgeStep,
  type AutoJudgeConfig,
  type AutoJudgeInput,
} from './auto-judge-core.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { clampToReversal } from './judge-core.ts';
import { hasHellChargeTicks } from '../ruleset/long-note.ts';
import {
  insertPendingAutoLongNote,
  resolveLongNoteEndSeconds,
  resolvePlayableLongNoteMode,
  toUILongNoteMode,
} from './judge-rules.ts';
import { printLaneMap, writePlayableSampleTriggerEventLog } from './engine-trace.ts';
import { createRealtimeAudioCursor } from './play-audio-cursor.ts';
import type { PlaySession } from './play-session.ts';
import { createSeekRebuildSink } from './play-seek.ts';
import type { JudgeStrategy, PlayJudge, PlayJudgeSeek } from './play-strategy.ts';
import type { LaneHandback, LaneHandover } from './play-takeover.ts';

/**
 * The AUTO judge strategy: the auto judge core (`auto-judge-core.ts`) resolves every note as chart time reaches it,
 * and the strategy queues each note's keysound against the audio write head, ahead of its judgment.
 */

function writeAutoIntro(session: PlaySession): void {
  const { writeOutput, playbackChart } = session;
  const highSpeedModifierLabel = resolveAltModifierLabel();
  writeOutput('Auto play start\n');
  writeOutput(`Lane mode: ${playbackChart.laneDisplayMode}\n`);
  if (session.randomPatternSummary) {
    writeOutput(`${session.randomPatternSummary}\n`);
  }
  printLaneMap(writeOutput, playbackChart.laneBindings);
  writeOutput('Press Space to pause/resume. Press Shift+R to restart.\n');
  writeOutput('Press Ctrl+C or Esc to quit.\n');
  writeOutput(`Press ${highSpeedModifierLabel}+odd lane key to decrease HIGH-SPEED.\n`);
  writeOutput(`Press ${highSpeedModifierLabel}+even lane key to increase HIGH-SPEED.\n`);
}

/**
 * The chart seconds a play from the start judges at up to `seconds`, in order: every note's time and every long note's
 * end. Stepping a fresh judge through them makes its judgments in the order a play from the start made them.
 */
function rebuildSteps(config: AutoJudgeConfig, seconds: number): number[] {
  const steps = new Set<number>();
  for (const note of config.scorableNotes) {
    if (note.seconds <= seconds) steps.add(note.seconds);
    const endSeconds = resolveLongNoteEndSeconds(note);
    if (endSeconds !== undefined && endSeconds <= seconds) steps.add(endSeconds);
  }
  return [...steps].sort((a, b) => a - b);
}

/** The judge of AUTO play, which can hand its lanes on (`play-takeover.ts`). */
export interface AutoPlayJudge extends PlayJudge {
  /** What the judge taking the lanes at chart second `nowSec` goes on from. */
  handOver(nowSec: number): LaneHandback;
}

/**
 * The AUTO judge. With `takeover` it takes the lanes of a manual play partway: it goes on from the combo so far,
 * finishes the long notes in flight, leaves the notes already judged as they are and plays the rest, the ones just
 * past (still unjudged) at once. A manual play keeps its LRX chain notes out of the background audio, so AUTO sounds
 * them after each note here.
 */
export function createAutoJudge(session: PlaySession, takeover?: LaneHandover): AutoPlayJudge {
  const { playbackChart, uiEnabled, writeOutput, wavResources, idBase, audioSession } = session;
  const { scorableNotes } = playbackChart;
  const config: AutoJudgeConfig = {
    ruleset: session.ruleset,
    scorableNotes,
    landmineNotes: playbackChart.landmineNotes,
    invisibleNotes: playbackChart.invisibleNotes,
    dummyNotes: playbackChart.dummyNotes,
    freeZoneNotes: playbackChart.freeZoneNotes,
    keyLabels: new Map(playbackChart.laneBindings.map((binding) => [binding.channel, binding.keyLabel])),
    // Only the terminal log writes traces; with a UI they would be built and discarded on every judgment.
    omitTraceEffects: uiEnabled,
    // LR2 negative-BPM reversal (#134): AUTO play freezes there like manual play — no judging and no audio past it
    // (the realtime streams are cut in `collectRealtimeAudioTriggers`), and a mirrored display clock.
    get reversalSeconds() {
      return session.chartInPlay.reversal?.seconds;
    },
    conditional: session.conditional,
  };
  let autoJudge = createAutoJudgeState(config, session.score);
  const empty: readonly PlayerHCNLaneState[] = [];
  session.readHCNLanes = (seconds) => {
    if (autoJudge.pendingLongNotes.length === 0) return empty;
    const lanes: PlayerHCNLaneState[] = [];
    for (const { note, endSeconds } of autoJudge.pendingLongNotes) {
      if (seconds >= note.seconds && seconds < endSeconds && hasHellChargeTicks(resolvePlayableLongNoteMode(note))) {
        lanes.push({ channel: note.channel, gaining: true });
      }
    }
    return lanes;
  };
  const step = (input: AutoJudgeInput): void => {
    runAutoJudgeStep(autoJudge, input, session.applyJudgeEffect);
  };
  // Note keysounds freeze with the judge pump at an LR2 negative-BPM reversal (#134).
  // The tail sounds of long notes, by copies of their notes, which do not follow the notes' `judged` mark.
  const tailSounds = new Map<object, TimedPlayableNote>();
  // The inner notes of a judged FREE ZONE sound as the notes do; the zone's own note is silent.
  const zoneInnerNotes = collectZoneInnerNotes(scorableNotes);
  const soundingNotes = [...scorableNotes, ...zoneInnerNotes];
  // The notes the player hit before AUTO took the lanes have sounded. AUTO can judge a note before it sounds it, where a
  // `#CONDITIONAL` block brings the note in, and the notes of a branch not taken are marked judged as well.
  const playerNotes = new Set<object>(
    takeover === undefined ? [] : soundingNotes.filter((note) => note.judged && !note.conditionalHidden),
  );
  const isPlayedByAuto = (note: TimedPlayableNote): boolean =>
    note.judged && !note.conditionalHidden && !playerNotes.has(note);
  /** What the player did before AUTO took the lanes that the hand-back needs; nothing after a seek. */
  let player: Partial<Pick<LaneHandover, 'zoneHits' | 'laneSounds'>> = takeover ?? {};
  // Whether a keysound's note is in play. A tail belongs to the `#CONDITIONAL` branch its note is in.
  const isInPlay = (note: TimedPlayableNote): boolean => !(tailSounds.get(note) ?? note).conditionalHidden;
  const noteKeysounds = createRealtimeAudioCursor(
    soundingNotes
      .flatMap((note) => {
        if (!note.endSoundEvent || note.endSeconds === undefined) return [note];
        const tail = {
          ...note,
          get seconds() {
            return note.endSeconds!;
          },
          event: note.endSoundEvent,
          soundEvents: undefined,
        };
        tailSounds.set(tail, note);
        return [note, tail];
      })
      .sort((left, right) => left.seconds - right.seconds),
    (note) => {
      if (!isInPlay(note)) return;
      if (takeover !== undefined && !tailSounds.has(note)) {
        if (playerNotes.has(note)) return;
        if (note.chainSounds) session.chainSounds.schedule(note.seconds, note.chainSounds);
      }
      for (const event of note.soundEvents ?? [note.event]) {
        if (!uiEnabled) {
          writePlayableSampleTriggerEventLog(
            writeOutput,
            event,
            note.seconds,
            wavResources,
            'auto-note',
            note.channel,
            idBase,
          );
        }
        session.queueAudioEvent(event, note.seconds);
      }
    },
    (seconds) => clampToReversal(autoJudge.config, seconds),
    session.conditional,
  );
  let judgedThroughSeconds = session.chartStartSeconds;
  if (takeover !== undefined) {
    autoJudge.combo = takeover.combo;
    for (const held of takeover.longNotes)
      insertPendingAutoLongNote(autoJudge.pendingLongNotes, held.note, held.endSeconds);
    // The notes just past that the player had not hit yet sound now, partway; AUTO judges them on its first tick.
    noteKeysounds.seek(takeover.fromSeconds, (note, offsetSeconds) => {
      if (note.judged || tailSounds.has(note) || !isInPlay(note)) return;
      for (const event of note.soundEvents ?? [note.event]) audioSession?.triggerEventAt?.(event, offsetSeconds);
    });
    judgedThroughSeconds = takeover.fromSeconds;
  }

  /** A fresh judge re-simulated from the start to `seconds`, the keysounds still ringing there started partway. */
  const seek = (seconds: number): PlayJudgeSeek => {
    autoJudge = createAutoJudgeState(config, session.score);
    // AUTO has played everything before the target.
    playerNotes.clear();
    player = {};
    const rebuild = createSeekRebuildSink(session.summary);
    for (const at of [...rebuildSteps(config, seconds), seconds]) {
      runAutoJudgeStep(autoJudge, { kind: 'advance', nowSec: at }, rebuild.emit);
    }
    noteKeysounds.seek(seconds, (note, offsetSeconds) => {
      if (!isInPlay(note)) return;
      for (const event of note.soundEvents ?? [note.event]) audioSession?.triggerEventAt?.(event, offsetSeconds);
    });
    judgedThroughSeconds = seconds;
    return {
      judgments: rebuild.judgments,
      bmsonBGAInputs: rebuild.bmsonBGAInputs,
      chartTextInputs: rebuild.chartTextInputs,
      heldLongNotes: autoJudge.pendingLongNotes.map(({ note }) => ({
        channel: note.channel,
        beat: note.beat,
        endBeat: typeof note.endBeat === 'number' && note.endBeat > note.beat ? note.endBeat : undefined,
        mode: toUILongNoteMode(resolvePlayableLongNoteMode(note) ?? 2),
      })),
    };
  };

  return {
    judge: (tick) => {
      // The keysounds from a block on wait for its branch, which the step takes after judging the notes before the block.
      noteKeysounds.triggerUntil(tick.scheduledSec);
      step({ kind: 'advance', nowSec: tick.nowSec });
      if (session.conditional) noteKeysounds.triggerUntil(tick.scheduledSec);
      judgedThroughSeconds = tick.nowSec;
    },
    seek,
    advanceTo: (seconds) => step({ kind: 'advance', nowSec: seconds }),
    judgedThroughSeconds: (tick) => tick.nowSec,
    isSettled: () => noteKeysounds.done && isAutoJudgeSettled(autoJudge),
    isClosed: () => false,
    finish: () => step({ kind: 'finish', totalSeconds: session.totalSeconds }),
    settledThroughSeconds: () => judgedThroughSeconds,
    handOver: (nowSec) => ({
      fromSeconds: nowSec,
      combo: autoJudge.combo,
      longNotes: [...autoJudge.pendingLongNotes],
      zoneHits: new Set([...(player.zoneHits ?? []), ...zoneInnerNotes.filter(isPlayedByAuto)]),
      laneSounds: player.laneSounds,
      played: scorableNotes.filter(isPlayedByAuto),
    }),
  };
}

/** AUTO play: every note played and judged PGREAT on time. */
export const autoStrategy: JudgeStrategy = {
  mode: 'auto',
  estimatesActiveAudio: true,
  writeIntro: writeAutoIntro,
  createJudge: createAutoJudge,
};
