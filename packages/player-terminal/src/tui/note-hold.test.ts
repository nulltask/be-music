import { expect, test } from 'vite-plus/test';
import { followsLR2NoteDrawing, waitsForJudgment } from './note-hold.ts';

test('a chart draws by LR2 rules unless a #SCROLL or #SPEED point changes its scroll', () => {
  expect(followsLR2NoteDrawing(undefined, undefined)).toBe(true);
  expect(followsLR2NoteDrawing([{ speed: 1 }], [{ speed: 1 }])).toBe(true);
  expect(followsLR2NoteDrawing([{ speed: 1 }, { speed: 0.5 }], undefined)).toBe(false);
  expect(followsLR2NoteDrawing(undefined, [{ speed: 2 }])).toBe(false);
});

test('only a note a judgment takes off the lane waits for it', () => {
  const note = { beat: 4, judged: false };
  expect(waitsForJudgment(note)).toBe(true);
  expect(waitsForJudgment({ ...note, endBeat: 5 })).toBe(true);
  expect(waitsForJudgment({ ...note, judged: true })).toBe(false);
  expect(waitsForJudgment({ ...note, mine: true })).toBe(false);
  expect(waitsForJudgment({ ...note, invisible: true })).toBe(false);
  expect(waitsForJudgment({ ...note, freeZone: true })).toBe(false);
  expect(waitsForJudgment({ ...note, judgedZone: true })).toBe(false);
  expect(waitsForJudgment({ ...note, conditionalHidden: true })).toBe(false);
});
