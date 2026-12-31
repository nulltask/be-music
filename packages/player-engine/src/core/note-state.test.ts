import { describe, expect, test } from 'vite-plus/test';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { createNoteStateReader, withPlacedNote } from './note-state.ts';

const note = (channel: string, rest: Partial<TimedPlayableNote> = {}): TimedPlayableNote => ({
  channel,
  beat: 0,
  seconds: 0,
  judged: false,
  event: { measure: 0, position: [0, 1], channel, value: '01' },
  ...rest,
});

describe('a note and the note that has its state', () => {
  const tap = note('11');
  const column = note('17', { judgedZone: true, endSeconds: 1 });
  const zone = note('16', { seconds: 1, zone: { column, inner: [] } });

  test('are one object but for a judged FREE ZONE', () => {
    expect(withPlacedNote(tap)).toEqual({ note: tap, state: tap });
    expect(withPlacedNote(zone).note).toBe(column);
    expect(withPlacedNote(zone).state).toBe(zone);
  });

  test('are found from the note a chart lists', () => {
    const mine: TimedLandmineNote = { ...note('11'), mine: true };
    const read = createNoteStateReader([tap, zone]);
    expect(read(column).state).toBe(zone);
    expect(read(column).note).toBe(column);
    for (const own of [tap, mine]) {
      expect(read(own).state).toBe(own);
      expect(read(own).note).toBe(own);
    }
  });

  test('do not let the state be read from the column', () => {
    const { note: placed } = withPlacedNote(zone);
    // @ts-expect-error The column's own mark is not kept up to date.
    expect(placed.conditionalHidden).toBeUndefined();
    // @ts-expect-error As above.
    expect(placed.judged).toBe(false);
  });
});
