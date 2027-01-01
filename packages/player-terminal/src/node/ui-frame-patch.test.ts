import { describe, expect, test, vi } from 'vite-plus/test';
import type { PlayerUIFrameNote, PlayerUIFramePayload } from '@be-music/player-engine/signals';
import { createUIFramePatchBuilder } from './ui-frame-patch.ts';
import { createUIWorkerFrameState } from './ui-worker-frame-state.ts';

type NotesInFrame = Pick<PlayerUIFramePayload, 'notes' | 'landmineNotes' | 'invisibleNotes'>;

function frameOf(notes: NotesInFrame): PlayerUIFramePayload {
  return { currentBeat: 0, currentSeconds: 0, totalSeconds: 10, ...notes } as unknown as PlayerUIFramePayload;
}

/** Sends frames to a worker that gets its own copy of each, as it would through a message. */
function openWorker() {
  const build = createUIFramePatchBuilder();
  const frameState = createUIWorkerFrameState({
    initialPaused: false,
    initialHighSpeed: 1,
    initialJudgeCombo: { judge: 'READY', combo: 0, updatedAtMs: 0 },
    applyPaused: vi.fn(),
    applyHighSpeed: vi.fn(),
    applyJudgeCombo: vi.fn(),
    applyTerminalSize: vi.fn(),
    syncFrameLayout: vi.fn(),
    requestFrameRender: vi.fn(),
  });
  return {
    send: (notes: NotesInFrame) => {
      const patch = build(frameOf(notes));
      frameState.setFrame(structuredClone(patch));
      return patch;
    },
    shown: (): NotesInFrame => {
      const { notes, landmineNotes, invisibleNotes } = frameState.getFrame()!;
      return { notes, landmineNotes, invisibleNotes };
    },
  };
}

const note = (channel: string, extra: Partial<PlayerUIFrameNote> = {}): PlayerUIFrameNote => ({
  channel,
  beat: 4,
  seconds: 2,
  judged: false,
  ...extra,
});

describe('ui frame patch', () => {
  test('sends the worker the notes, mines and invisible objects a #CONDITIONAL branch brings', () => {
    const worker = openWorker();
    const start = {
      notes: [note('11')],
      landmineNotes: [note('16', { mine: true })],
      invisibleNotes: [note('17', { invisible: true })],
    };
    worker.send(start);
    expect(worker.shown()).toEqual(start);

    // The block takes the other branch: the frames come with other lists.
    const taken = {
      notes: [note('12')],
      landmineNotes: [note('14', { mine: true })],
      invisibleNotes: [note('15', { invisible: true })],
    };
    worker.send(taken);
    expect(worker.shown()).toEqual(taken);
  });

  test('sends a branch that changes the mines only', () => {
    const worker = openWorker();
    const notes = [note('11')];
    worker.send({ notes, landmineNotes: [note('16', { mine: true })], invisibleNotes: [] });
    const landmineNotes = [note('14', { mine: true })];
    worker.send({ notes, landmineNotes, invisibleNotes: [] });
    expect(worker.shown().landmineNotes).toEqual(landmineNotes);
  });

  test('sends what changed of the notes while the lists stay', () => {
    const worker = openWorker();
    const notes = [note('11'), note('12')];
    const lists = { notes, landmineNotes: [note('16', { mine: true })], invisibleNotes: [] };
    worker.send(lists);
    notes[1]!.judged = true;
    const patch = worker.send(lists);
    expect(patch.notes).toBeUndefined();
    expect(patch.landmineNotes).toBeUndefined();
    expect(patch.noteStateUpdates).toEqual([{ index: 1, judged: true, visibleUntilBeat: undefined }]);
    expect(worker.shown()).toEqual(lists);
  });
});
