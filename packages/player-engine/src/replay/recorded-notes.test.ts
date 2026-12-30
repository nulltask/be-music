import { expect, test } from 'vite-plus/test';
import type { TimedPlayableNote } from '../playable-notes.ts';
import type { ReplayNote } from './format.ts';
import { createRecordedNotes } from './recorded-notes.ts';

const note = (channel: string, rest: Partial<TimedPlayableNote> = {}): TimedPlayableNote => ({
  channel,
  beat: 0,
  seconds: 0,
  judged: false,
  event: { measure: 0, position: [0, 1], channel, value: '01' },
  ...rest,
});

test('the entry of a judged FREE ZONE is found from its column and from the note it is judged as', () => {
  const tap = note('11');
  const column = note('17', { judgedZone: true, endSeconds: 1 });
  const zone = note('16', { seconds: 1, zone: { column, inner: [] } });
  const tapEntry: ReplayNote = { channel: '11', type: 'normal', timeUs: 0 };
  const zoneEntry: ReplayNote = { channel: '17', type: 'freezone', zone: true, timeUs: 0, endTimeUs: 1_000_000 };
  const recorded = createRecordedNotes([tap, zone]);
  recorded.add(tap, tapEntry);
  recorded.add(column, zoneEntry);

  expect(recorded.entryOf(tap)).toBe(tapEntry);
  expect(recorded.entryOf(column)).toBe(zoneEntry);
  expect(recorded.entryOf(zone)).toBe(zoneEntry);
  expect(recorded.entryOf(note('12'))).toBeUndefined();
  // Each is listed once, with where it lies and the note that has its state.
  const listed = [...recorded];
  expect(listed.map(({ entry }) => entry)).toEqual([tapEntry, zoneEntry]);
  expect(listed[1]!.note).toBe(column);
  expect(listed[1]!.state).toBe(zone);
});
