import { expect, test } from 'vite-plus/test';
import { DUMMY_NOTE_ALPHA, resolveDummyNoteAlpha } from './dummy-note.ts';

test('draws only a dummy faint', () => {
  expect(resolveDummyNoteAlpha({ dummy: true })).toBe(DUMMY_NOTE_ALPHA);
  expect(resolveDummyNoteAlpha({ dummy: false })).toBe(1);
  expect(resolveDummyNoteAlpha({})).toBe(1);
});
