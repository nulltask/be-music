import { describe, expect, test } from 'vite-plus/test';
import { resolveNoteDrawChannel } from './free-zone-lane.ts';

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
