import { describe, expect, test } from 'vite-plus/test';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { createConditionalHistory, type ConditionalHistory } from './conditional-history.ts';
import { createConditionalRun, type ConditionalPlay } from './conditional-play.ts';

/** A play with a block at each of `seconds`. */
function createPlay(...seconds: number[]): ConditionalPlay {
  return {
    blocks: seconds.map((at) => ({ seconds: at, branches: [], defaultBranch: 1 })),
    startSeconds: seconds,
    lamp: 'NO_PLAY',
    auto: false,
    run: createConditionalRun(seconds.length),
  };
}

function createNote(seconds: number, tag?: { block: number; branch: number }): TimedPlayableNote {
  const event = {
    measure: 0,
    channel: '11',
    position: [0, 1] as const,
    value: '01',
    ...(tag !== undefined ? { prepared: { conditional: tag } } : {}),
  };
  return { event, channel: '11', beat: 0, seconds, judged: false } as TimedPlayableNote;
}

/** The choice at block `index`, whose layout makes `change`. */
function choose(history: ConditionalHistory, play: ConditionalPlay, index: number, change: () => void): void {
  const watch = history.follow(play, index);
  play.run.selections[index] = 0;
  watch.switched();
  change();
  watch.settled();
}

describe('the history of the choices of a play', () => {
  test('has the moves and the comings and goings of a note, not what its tag tells', () => {
    const play = createPlay(1, 2, 3);
    const note = createNote(3);
    const history = createConditionalHistory([{ note, state: note }]);
    choose(history, play, 0, () => Object.assign(note, { seconds: 2.5 }));
    choose(history, play, 1, () => Object.assign(note, { conditionalHidden: true }));
    choose(history, play, 2, () => undefined);
    expect(history.readChanges().get(note)).toEqual([
      { block: 0, place: { seconds: 2.5 } },
      { block: 1, inPlay: false },
    ]);
    history.clear();
    expect(history.readChanges().size).toBe(0);
  });

  test('keeps only the last of the moves that no press before the next choice can tell', () => {
    const play = createPlay(1, 2, 3);
    const note = createNote(9);
    const history = createConditionalHistory([{ note, state: note }]);
    choose(history, play, 0, () => Object.assign(note, { seconds: 8 }));
    // A play that ends here ends with the note where it is.
    expect(history.readChanges().get(note)).toEqual([{ block: 0, place: { seconds: 8 } }]);
    choose(history, play, 1, () => Object.assign(note, { seconds: 3.5 }));
    expect(history.readChanges().get(note)).toEqual([{ block: 1, place: { seconds: 3.5 } }]);
  });

  test('has the move of a note not in play whose block is yet to choose', () => {
    const play = createPlay(1, 2);
    const note = Object.assign(createNote(5, { block: 1, branch: 0 }), { conditionalHidden: true as const });
    const history = createConditionalHistory([{ note, state: note }]);
    // In front of its block it never comes in, where the replay would have it come in from behind.
    choose(history, play, 0, () => Object.assign(note, { seconds: 1.5 }));
    expect(history.readChanges().get(note)).toEqual([{ block: 0, place: { seconds: 1.5 } }]);
  });

  test('has the times of the blocks that a press could be near', () => {
    const play = createPlay(1, 1.5, 9);
    const history = createConditionalHistory([]);
    choose(history, play, 0, () => {
      play.blocks[1]!.seconds = 1.25;
      play.blocks[2]!.seconds = 7;
    });
    expect([...history.times(play)]).toEqual([[1, [{ until: 0, seconds: 1.5 }]]]);
  });
});
