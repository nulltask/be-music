import { describe, expect, test } from 'vite-plus/test';
import { isFreeZoneNote, resolveFreeZoneEndBeat, resolveNoteDrawChannel, type FreeZoneNote } from './free-zone-lane.ts';

describe('resolveNoteDrawChannel', () => {
  test('a FREE ZONE column draws on its side’s scratch', () => {
    expect(resolveNoteDrawChannel('17', '7')).toBe('16');
    expect(resolveNoteDrawChannel('27', '14')).toBe('26');
    expect(resolveNoteDrawChannel('17', '5')).toBe('16');
  });

  test('a foot pedal on 17 is a lane of its own, not a FREE ZONE', () => {
    expect(resolveNoteDrawChannel('17', '7', '17')).toBe('17');
    // Of a chart whose pedal is elsewhere, 17 is the FREE ZONE it always was.
    expect(resolveNoteDrawChannel('17', '14', '26')).toBe('16');
  });

  test('every other channel draws on its own lane', () => {
    expect(resolveNoteDrawChannel('16', '7')).toBe('16');
    expect(resolveNoteDrawChannel('11', '14')).toBe('11');
    // 17 is a key lane in 9 KEY and the keyboard modes.
    expect(resolveNoteDrawChannel('17', '9')).toBe('17');
    expect(resolveNoteDrawChannel('17', '24')).toBe('17');
  });
});

test('isFreeZoneNote takes an unjudged and a judged zone, not a long note', () => {
  expect(isFreeZoneNote({ freeZone: true })).toBe(true);
  expect(isFreeZoneNote({ judgedZone: true })).toBe(true);
  expect(isFreeZoneNote({})).toBe(false);
});

describe('resolveFreeZoneEndBeat', () => {
  const zone = (beat: number, extra: Partial<FreeZoneNote> = {}): FreeZoneNote => ({
    channel: '17',
    beat,
    endBeat: beat + 1,
    freeZone: true,
    ...extra,
  });

  test('a lone object lasts its beat', () => {
    expect(resolveFreeZoneEndBeat([zone(0), zone(4)], 0)).toBe(1);
    expect(resolveFreeZoneEndBeat([zone(0), zone(4)], 1)).toBe(5);
  });

  test('objects of one zone end where the next starts, whether they overlap or leave a small gap', () => {
    const notes = [zone(0), { channel: '16', beat: 0.25 }, zone(0.5), zone(1.5), zone(2.6)];
    expect([0, 2, 3, 4].map((index) => resolveFreeZoneEndBeat(notes, index))).toEqual([0.5, 1.5, 2.6, 3.6]);
  });

  test('the other side and a branch not taken do not end a zone', () => {
    const notes = [zone(0), zone(0.25, { channel: '27' }), zone(0.5, { conditionalHidden: true })];
    expect(resolveFreeZoneEndBeat(notes, 0)).toBe(1);
  });

  test('a judged zone, a long note and a tap keep their end', () => {
    const judged: FreeZoneNote = { channel: '17', beat: 0, endBeat: 3, judgedZone: true };
    const notes = [judged, { channel: '11', beat: 0, endBeat: 2 }, { channel: '12', beat: 0 }, zone(1)];
    expect([0, 1, 2].map((index) => resolveFreeZoneEndBeat(notes, index))).toEqual([3, 2, undefined]);
  });
});
