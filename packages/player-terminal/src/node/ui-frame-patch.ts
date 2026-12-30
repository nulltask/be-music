import type { PlayerUIFrameNote, PlayerUIFramePayload } from '@be-music/player-engine/signals';

export interface PlayerUIFrameNoteStateUpdate {
  index: number;
  judged: boolean;
  visibleUntilBeat?: number;
}

/**
 * A frame as it goes to the UI worker. The three collections go together and only when one of them is another array than
 * in the last frame: the first frame, and after a `#CONDITIONAL` branch or a seek changed what is in play. In between, a
 * patch holds what changed of the notes.
 */
export interface PlayerUIFramePatch extends Omit<PlayerUIFramePayload, 'notes' | 'landmineNotes' | 'invisibleNotes'> {
  notes?: PlayerUIFrameNote[];
  landmineNotes?: PlayerUIFrameNote[];
  invisibleNotes?: PlayerUIFrameNote[];
  noteStateUpdates?: PlayerUIFrameNoteStateUpdate[];
}

interface NoteStateSnapshot {
  judged: boolean;
  visibleUntilBeat?: number;
}

export function createUIFramePatchBuilder(): (frame: Readonly<PlayerUIFramePayload>) => PlayerUIFramePatch {
  let sent: Pick<PlayerUIFramePayload, 'notes' | 'landmineNotes' | 'invisibleNotes'> | undefined;
  let noteStateSnapshots: NoteStateSnapshot[] = [];

  return (frame) => {
    if (
      sent?.notes !== frame.notes ||
      sent.landmineNotes !== frame.landmineNotes ||
      sent.invisibleNotes !== frame.invisibleNotes
    ) {
      sent = { notes: frame.notes, landmineNotes: frame.landmineNotes, invisibleNotes: frame.invisibleNotes };
      noteStateSnapshots = frame.notes.map((note) => ({
        judged: note.judged,
        visibleUntilBeat: note.visibleUntilBeat,
      }));
      return frame;
    }

    const noteStateUpdates: PlayerUIFrameNoteStateUpdate[] = [];
    for (let index = 0; index < frame.notes.length; index += 1) {
      const note = frame.notes[index]!;
      const previous = noteStateSnapshots[index];
      const nextVisibleUntilBeat = note.visibleUntilBeat;
      if (!previous || previous.judged !== note.judged || previous.visibleUntilBeat !== nextVisibleUntilBeat) {
        noteStateSnapshots[index] = {
          judged: note.judged,
          visibleUntilBeat: nextVisibleUntilBeat,
        };
        noteStateUpdates.push({
          index,
          judged: note.judged,
          visibleUntilBeat: nextVisibleUntilBeat,
        });
      }
    }

    return {
      ...frame,
      notes: undefined,
      landmineNotes: undefined,
      invisibleNotes: undefined,
      noteStateUpdates: noteStateUpdates.length > 0 ? noteStateUpdates : undefined,
    };
  };
}
