import { describe, expect, test } from 'vite-plus/test';
import type { PlayfieldLaneRect, PlayfieldMissedNotes } from '../../types.ts';
import type { RuntimeNote } from './context.ts';
import { isHitNoteGone, listFallingNotes } from './missed-notes.ts';

const note = (seconds: number, fields: Partial<RuntimeNote> = {}): RuntimeNote =>
  ({ channel: '11', beat: seconds * 2, seconds, judged: false, ...fields }) as RuntimeNote;
const lane = { x: 0, w: 40, top: 0, bottom: 400 } as PlayfieldLaneRect;

/** Notes fall 100 px a second and are gone 250 px down. */
function missedNotes(missed: readonly RuntimeNote[]): PlayfieldMissedNotes {
  return {
    has: (candidate) => missed.includes(candidate as RuntimeNote),
    fallOf: (seconds, now) => ((now - seconds) * 100 > 250 ? undefined : (now - seconds) * 100),
    cell: () => undefined,
  };
}

describe('isHitNoteGone', () => {
  test('a tap note judged and not missed goes; a missed, an open and a long one stay', () => {
    const hit = note(1, { judged: true });
    const missed = note(2, { judged: true });
    const record = missedNotes([missed]);
    expect(isHitNoteGone(hit, record)).toBe(true);
    expect(isHitNoteGone(missed, record)).toBe(false);
    expect(isHitNoteGone(note(3), record)).toBe(false);
    expect(isHitNoteGone(note(3, { judged: true, endBeat: 8 }), record)).toBe(false);
  });
});

describe('listFallingNotes', () => {
  const [old, missed, hit, open, long, ahead] = [
    note(0, { judged: true }),
    note(1, { judged: true }),
    note(1.5, { judged: true }),
    note(2),
    note(2.5, { judged: true, endBeat: 8 }),
    note(4, { judged: true }),
  ];
  const input = {
    notes: [old, missed, hit, open, long, ahead],
    missed: missedNotes([old, missed, long, ahead]),
    nowSeconds: 3,
    keepsUnjudged: false,
    laneOf: () => lane,
  };

  test('lists the missed tap notes until they are at the bottom', () => {
    expect(listFallingNotes(input)).toEqual([{ note: missed, lane, fall: 200 }]);
  });

  test('adds a note no judgment has come for where the drawing rules drop it', () => {
    expect(listFallingNotes({ ...input, keepsUnjudged: true }).map((falling) => falling.note)).toEqual([open, missed]);
  });

  test('leaves out a lane the skin does not have', () => {
    expect(listFallingNotes({ ...input, laneOf: () => undefined })).toEqual([]);
  });
});
