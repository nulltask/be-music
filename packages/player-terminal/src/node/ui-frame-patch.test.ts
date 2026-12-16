import { describe, expect, test, vi } from 'vite-plus/test';
import type { PlayerUIFrameNote, PlayerUIFramePayload } from '@be-music/player-engine/signals';
import { createUIFramePatchBuilder } from './ui-frame-patch.ts';
import { createUIWorkerFrameState } from './ui-worker-frame-state.ts';

function frameOf(notes: PlayerUIFrameNote[]): PlayerUIFramePayload {
  return { currentBeat: 0, currentSeconds: 0, totalSeconds: 10, notes } as unknown as PlayerUIFramePayload;
}

describe('ui frame patch', () => {
  test('carries a #CONDITIONAL branch note showing or hiding to the worker frame', () => {
    const build = createUIFramePatchBuilder();
    const notes: PlayerUIFrameNote[] = [
      { channel: '11', beat: 4, seconds: 2, judged: false },
      { channel: '12', beat: 4, seconds: 2, judged: true, conditionalHidden: true },
    ];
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
    // The worker gets its own copy of the first frame, as it would through a message.
    frameState.setFrame(structuredClone(build(frameOf(notes))));
    expect(frameState.getFrame()!.notes[1]!.conditionalHidden).toBe(true);

    // The block takes the second branch: its note wakes, the default's retires.
    notes[0] = { ...notes[0]!, judged: true, conditionalHidden: true };
    const { conditionalHidden: _hidden, ...woken } = notes[1]!;
    notes[1] = { ...woken, judged: false };
    const patch = build(frameOf(notes));
    expect(patch.noteStateUpdates).toEqual([
      { index: 0, judged: true, visibleUntilBeat: undefined, conditionalHidden: true },
      { index: 1, judged: false, visibleUntilBeat: undefined },
    ]);
    frameState.setFrame(structuredClone(patch));
    const applied = frameState.getFrame()!.notes;
    expect(applied[0]!.conditionalHidden).toBe(true);
    expect(applied[1]!.conditionalHidden).toBeUndefined();
  });
});
