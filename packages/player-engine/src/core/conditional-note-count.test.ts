import { expect, test } from 'vite-plus/test';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { createConditionalNoteCounter } from './conditional-note-count.ts';
import type { ConditionalPlayBlock } from './conditional-play.ts';

type Tag = { readonly block: number; readonly branch: number };

function note(seconds: number, options: { endSeconds?: number; tag?: Tag; hidden?: boolean } = {}): TimedPlayableNote {
  const { endSeconds, tag, hidden } = options;
  const event = { measure: 0, position: [0, 1], channel: '11', value: '01' } as const;
  return {
    channel: '11',
    beat: seconds,
    seconds,
    judged: false,
    event: tag === undefined ? event : { ...event, prepared: { conditional: tag } },
    ...(endSeconds !== undefined ? { endBeat: endSeconds, endSeconds, longNoteMode: 2 } : {}),
    ...(hidden === true ? { conditionalHidden: true } : {}),
  } as TimedPlayableNote;
}

test('counts the notes in play as a block leaves them', () => {
  const held = note(1, { endSeconds: 2 });
  const replaced = note(3, { endSeconds: 4, tag: { block: 0, branch: 1 } });
  const brought = note(3, { tag: { block: 0, branch: 0 }, hidden: true });
  const conditional = { blocks: [{ defaultBranch: 1 } as ConditionalPlayBlock], revision: 0 };
  // Two charge notes of the chart, each judged at its head and its tail.
  const count = createConditionalNoteCounter({
    conditional,
    scorableNotes: [held, replaced, brought],
    chartLNMode: 1,
    noteCount: 4,
  });
  expect(count()).toBe(4);

  // The block takes the other branch, which brings a tap in the place of a charge note.
  replaced.conditionalHidden = true;
  delete brought.conditionalHidden;
  conditional.revision += 1;
  expect(count()).toBe(3);

  // It takes the tail of the other charge note back to its head, too, which is judged as a tap then.
  held.endSeconds = held.seconds;
  conditional.revision += 1;
  expect(count()).toBe(2);
});
