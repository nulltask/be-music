import { expect, test } from 'vite-plus/test';
import { DEFAULT_PLAY_OPTIONS } from './choices.ts';
import { ARRANGEMENT_PLAY_OPTIONS, PLAY_OPTION_ROLES } from './option-roles.ts';

test('gives every play option a role', () => {
  expect(new Set(Object.keys(PLAY_OPTION_ROLES))).toEqual(new Set(Object.keys(DEFAULT_PLAY_OPTIONS)));
});

test('an arrangement is the note layout, the timeline and the chart program, not the judging or the view', () => {
  expect(ARRANGEMENT_PLAY_OPTIONS).toEqual(
    expect.arrayContaining(['random1P', 'randomSeed2P', 'longNoteMode', 'openingMeasure', 'scrollRate', 'crazyNotes']),
  );
  for (const key of ['gauge1P', 'autoScratch1P', 'judgeAlgorithm', 'hiSpeed', 'practice', 'sort'] as const)
    expect(ARRANGEMENT_PLAY_OPTIONS).not.toContain(key);
});
