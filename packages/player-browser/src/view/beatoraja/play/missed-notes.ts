// The notes a play missed, for a beatoraja skin that lets them fall below the judgement line (`note.dst2`). The engine's
// frame notes say only that they were judged, so the play's judgments tell which came to nothing.

import type { PlayerUIFrameNote } from '@be-music/player-engine/signals';
import type { PlayHistory, PlayJudgment } from '@be-music/player-scene-model';
import { findFirstIndexAtOrAfter } from '@be-music/shared-utils/core';

/**
 * How far a judgment's time less its offset may lie from its note's own time, in seconds. The engine takes the offset
 * as it judges, but the time is the page's as it takes the judgment in, some frames away from that.
 */
const SAME_NOTE_SECONDS = 0.1;

export class MissedNotes {
  private readonly missed = new Set<PlayerUIFrameNote>();
  private judgments: PlayHistory<PlayJudgment> = [];
  private notes: readonly PlayerUIFrameNote[] | undefined;

  /**
   * Takes the judgments added since the last call, those of the play so far, oldest first; starts over for a list that
   * does not continue the last one (after a seek) or for other notes. `notes` are the play's, in the chart's order.
   */
  public follow(judgments: PlayHistory<PlayJudgment>, notes: readonly PlayerUIFrameNote[]): void {
    if (judgments === this.judgments && notes === this.notes) return;
    const taken = this.judgments.length;
    const continues = notes === this.notes && (taken === 0 || judgments.at(taken - 1) === this.judgments.at(taken - 1));
    if (!continues) this.missed.clear();
    for (let index = continues ? taken : 0; index < judgments.length; index += 1) {
      const judgment = judgments.at(index)!;
      if (judgment.judge !== 'BAD' && judgment.judge !== 'POOR') continue;
      const note = this.findNote(judgment, notes);
      if (note !== undefined) this.missed.add(note);
    }
    this.judgments = judgments;
    this.notes = notes;
  }

  /** Whether `note` was judged a BAD or a POOR. */
  public has(note: PlayerUIFrameNote): boolean {
    return this.missed.has(note);
  }

  /** The note of `judgment`: the nearest one of its lane that no other miss has taken. */
  private findNote(
    { seconds, deltaMs = 0, channel }: PlayJudgment,
    notes: readonly PlayerUIFrameNote[],
  ): PlayerUIFrameNote | undefined {
    const noteSeconds = seconds - deltaMs / 1000;
    let nearest: PlayerUIFrameNote | undefined;
    let distance = SAME_NOTE_SECONDS;
    const first = findFirstIndexAtOrAfter(notes, noteSeconds - SAME_NOTE_SECONDS, (note) => note.seconds);
    for (let index = first; index < notes.length; index += 1) {
      const note = notes[index]!;
      if (note.seconds > noteSeconds + distance) break;
      const away = Math.abs(note.seconds - noteSeconds);
      if (note.channel !== channel || away > distance || this.missed.has(note)) continue;
      nearest = note;
      distance = away;
    }
    return nearest;
  }
}
