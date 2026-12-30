import { createRealtimeAudioCursor } from './play-audio-cursor.ts';
import { describe, expect, test } from 'vite-plus/test';
import type { BeMusicEvent } from '@be-music/chart-source';
import {
  advanceConditionalPlay,
  closingConditionalBlock,
  conditionalPlayValues,
  createConditionalRun,
  isConditionalBlockAhead,
  isConditionalSoundPlayed,
  isDormantConditionalTag,
  resetConditionalPlay,
  startConditionalPlay,
  type ConditionalPlay,
  type ConditionalPlayNotes,
} from './conditional-play.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import type { JudgeCoreSummary } from './judge-core-types.ts';

function note(seconds: number, conditional?: { block: number; branch: number }): TimedPlayableNote {
  const event: BeMusicEvent = { measure: 0, channel: '11', position: [0, 1], value: '01' };
  if (conditional !== undefined) event.prepared = { conditional };
  return { event, channel: '11', beat: seconds * 2, seconds, judged: false };
}

function play(overrides: Partial<ConditionalPlay> = {}): ConditionalPlay {
  const blocks = overrides.blocks ?? [
    { seconds: 2, branches: [{ when: 'MISS>=1' }, { default: true }], defaultBranch: 1 },
  ];
  return {
    blocks,
    startSeconds: blocks.map((block) => block.seconds),
    lamp: 'NO_PLAY',
    auto: false,
    run: createConditionalRun(blocks.length),
    ...overrides,
  };
}

function values(miss: number): ReturnType<typeof conditionalPlayValues> {
  return { ...conditionalPlayValues({ lamp: 'NO_PLAY', auto: false }, 3, summary(), 0, 0), MISS: miss };
}

function summary(overrides: Partial<JudgeCoreSummary> = {}): JudgeCoreSummary {
  return {
    total: 3,
    perfect: 0,
    great: 0,
    good: 0,
    bad: 0,
    poor: 0,
    emptyPoor: 0,
    exScore: 0,
    score: 0,
    fast: 0,
    slow: 0,
    ...overrides,
  };
}

/** The chart of these blocks runs to its end. */
const noReversal = (): undefined => undefined;

describe('conditional play', () => {
  test('a note is dormant in a branch other than its block default', () => {
    const blocks = play().blocks;
    expect(isDormantConditionalTag(undefined, blocks)).toBe(false);
    expect(isDormantConditionalTag({ block: 0, branch: 1 }, blocks)).toBe(false);
    expect(isDormantConditionalTag({ block: 0, branch: 0 }, blocks)).toBe(true);
    expect(isDormantConditionalTag({ block: 3, branch: 0 }, blocks)).toBe(true);
  });

  test('the values read the summary, the combo and the play', () => {
    const values = conditionalPlayValues(
      { lamp: 'EASY', auto: true },
      10,
      summary({ perfect: 3, great: 2, bad: 1, poor: 2, emptyPoor: 1, exScore: 8, gauge: { current: 42 } as never }),
      5,
      7,
    );
    expect(values).toEqual({
      SCORE: 8,
      RATE: 40,
      COMBO: 5,
      MAXCOMBO: 7,
      PGREAT: 3,
      GREAT: 2,
      GOOD: 0,
      BAD: 1,
      POOR: 3,
      MISS: 4,
      GAUGE: 42,
      LAMP: 4,
      AUTO: 1,
    });
  });

  test('the start hides the other branches and the evaluation switches the notes from the block on', () => {
    const conditional = play();
    const early = note(1.5, { block: 0, branch: 0 });
    const defaultEarly = note(1.5, { block: 0, branch: 1 });
    const alternative = note(2.5, { block: 0, branch: 0 });
    const defaultNote = note(2.5, { block: 0, branch: 1 });
    const plain = note(2.5);
    const notes: ConditionalPlayNotes = {
      scorableNotes: [early, defaultEarly, alternative, defaultNote, plain],
      landmineNotes: [],
      invisibleNotes: [],
    };
    expect(startConditionalPlay(conditional, notes)).toBe(0);
    expect(alternative.judged).toBe(true);
    expect(alternative.conditionalHidden).toBe(true);
    expect(defaultNote.conditionalHidden).toBeUndefined();

    expect(advanceConditionalPlay(conditional, notes, 0, 1.999999, noReversal, () => values(1))).toBe(0);
    expect(advanceConditionalPlay(conditional, notes, 0, 2, noReversal, () => values(1))).toBe(1);
    expect(conditional.run.selections).toEqual([0]);
    // The branch's note is left to judge, the default's no longer; the others stand.
    expect(notes.scorableNotes.map((target) => target.judged === true)).toEqual([true, false, false, true, false]);
    expect(alternative.conditionalHidden).toBeUndefined();
    expect(defaultNote.conditionalHidden).toBe(true);
    // Before the block's time, the default note stays and the other branch's never plays.
    expect(early.conditionalHidden).toBe(true);
    expect(defaultEarly.conditionalHidden).toBeUndefined();

    // A judge built partway carries on after the blocks taken.
    expect(startConditionalPlay(conditional, notes)).toBe(1);
    resetConditionalPlay(conditional, notes);
    expect(conditional.run.selections).toEqual([undefined]);
    expect(defaultNote.conditionalHidden).toBeUndefined();
  });

  test('a play that starts over keeps nothing of the run before it', () => {
    const conditional = play();
    const judged = note(3);
    const notes: ConditionalPlayNotes = { scorableNotes: [judged], landmineNotes: [], invisibleNotes: [] };
    startConditionalPlay(conditional, notes);
    const { run } = conditional;
    run.selections[0] = 0;
    run.earlyHeads.set(judged, 'hold');
    run.judgedTails.add(judged);
    run.heardEarly.add('0/11/0');
    run.soundsInPlay.set(judged.event, true);
    run.previousReversals.set(0, 1);
    // Whatever else a run comes to remember is filled in above, too.
    expect(run.selections).toEqual([0]);
    const { selections: _selections, ...kept } = run;
    expect(Object.values(kept).every(({ size }) => size === 1)).toBe(true);

    resetConditionalPlay(conditional, notes);
    expect(conditional.run).toEqual(createConditionalRun(1));
  });

  test('a block closes with the branch of its parent that was not taken, from the second of the parent', () => {
    const branches: ConditionalPlay['blocks'][number]['branches'] = [{ when: 'MISS>=1' }, { default: true }];
    const conditional = play({
      blocks: [
        { seconds: 2, branches, defaultBranch: 1 },
        // In the default of the first, and one in the default of that.
        { seconds: 4, branches, defaultBranch: 1, parent: { block: 0, branch: 1 } },
        { seconds: 6, branches, defaultBranch: 1, parent: { block: 1, branch: 1 } },
        // In the branch taken: it still waits for its own second.
        { seconds: 5, branches, defaultBranch: 2, parent: { block: 0, branch: 0 } },
      ],
    });
    const passed = note(1, { block: 1, branch: 1 });
    const between = note(3, { block: 1, branch: 1 });
    const child = note(4, { block: 1, branch: 1 });
    const grandchild = note(6, { block: 2, branch: 1 });
    const never = note(6, { block: 2, branch: 0 });
    const notes: ConditionalPlayNotes = {
      scorableNotes: [passed, between, child, grandchild, never],
      landmineNotes: [],
      invisibleNotes: [],
    };
    startConditionalPlay(conditional, notes);
    expect(advanceConditionalPlay(conditional, notes, 0, 2, noReversal, () => values(1))).toBe(3);
    expect(conditional.run.selections).toEqual([0, 2, 2, undefined]);
    expect(conditional.blocks.map((block) => block.seconds)).toEqual([2, 2, 2, 5]);
    expect([1, 2, 3].map((index) => closingConditionalBlock(conditional, index))).toEqual([0, 0, undefined]);
    expect([0, 1, 3].map((index) => isConditionalBlockAhead(conditional, 1, index))).toEqual([false, false, true]);
    expect([passed, between, child, grandchild].map((target) => target.judged === true)).toEqual([
      false,
      true,
      true,
      true,
    ]);
    expect(passed.conditionalHidden).toBeUndefined();

    expect(advanceConditionalPlay(conditional, notes, 3, 5, noReversal, () => values(1))).toBe(4);
    expect(conditional.run.selections).toEqual([0, 2, 2, 0]);
    resetConditionalPlay(conditional, notes);
    expect(conditional.blocks.map((block) => block.seconds)).toEqual([2, 4, 6, 5]);
    expect(grandchild.conditionalHidden).toBeUndefined();
  });

  test('a replay takes its recorded branch, and a condition that holds nowhere leaves the default', () => {
    const notes: ConditionalPlayNotes = { scorableNotes: [], landmineNotes: [], invisibleNotes: [] };
    const forced = play({ forcedSelections: [0] });
    advanceConditionalPlay(forced, notes, 0, 2, noReversal, () => values(0));
    expect(forced.run.selections).toEqual([0]);
    const evaluated = play();
    advanceConditionalPlay(evaluated, notes, 0, 2, noReversal, () => values(0));
    expect(evaluated.run.selections).toEqual([1]);
  });

  test('a branch sounds before the block only as the default, and from it on only once taken', () => {
    const conditional = play();
    const sound = (block?: number, branch?: number): BeMusicEvent => ({
      measure: 0,
      channel: '01',
      position: [0, 1],
      value: '01',
      ...(block !== undefined && branch !== undefined ? { prepared: { conditional: { block, branch } } } : {}),
    });
    expect(isConditionalSoundPlayed(conditional, sound(), 3)).toBe(true);
    expect(isConditionalSoundPlayed(undefined, sound(0, 0), 3)).toBe(true);
    expect(isConditionalSoundPlayed(conditional, sound(0, 1), 1)).toBe(true);
    expect(isConditionalSoundPlayed(conditional, sound(0, 0), 1)).toBe(false);
    expect(isConditionalSoundPlayed(conditional, sound(0, 0), 3)).toBe(false);
    conditional.run.selections[0] = 0;
    expect(isConditionalSoundPlayed(conditional, sound(0, 0), 3)).toBe(true);
    expect(isConditionalSoundPlayed(conditional, sound(0, 1), 3)).toBe(false);
  });
});

test('the audio write head waits at a block and resumes once, even at time zero', () => {
  for (const seconds of [0, 2]) {
    const conditional = play();
    const at = { ...conditional, blocks: [{ ...conditional.blocks[0]!, seconds }] };
    const fired: number[] = [];
    const cursor = createRealtimeAudioCursor(
      [{ seconds }, { seconds: seconds + 0.1 }],
      (item) => fired.push(item.seconds),
      undefined,
      at,
    );
    cursor.triggerUntil(seconds + 1);
    expect(fired).toEqual([]);
    at.run.selections[0] = 0;
    cursor.triggerUntil(seconds + 1);
    cursor.triggerUntil(seconds + 1);
    expect(fired).toEqual([seconds, seconds + 0.1]);
  }
});
