import { parseBMS } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { extractPlayableNotes } from '../playable-notes.ts';
import {
  applyLongNoteOverride,
  isLongNoteOverride,
  LONG_NOTE_OVERRIDES,
  resolveOverriddenLongNoteMode,
  resolvePlayedLongNoteOverride,
} from './long-note-override.ts';

describe('Long Note Override', () => {
  test('AUTO is the identity and each FORCE value is one kind', () => {
    const table = LONG_NOTE_OVERRIDES.map((override) =>
      ([1, 2, 3, 4] as const).map((mode) => resolveOverriddenLongNoteMode(override, mode)),
    );
    expect(table).toEqual([
      [1, 2, 3, 4],
      [1, 1, 1, 1],
      [2, 2, 2, 2],
      [3, 3, 3, 3],
    ]);
  });

  test('isLongNoteOverride takes the stored values only', () => {
    expect(LONG_NOTE_OVERRIDES.every(isLongNoteOverride)).toBe(true);
    expect(['FORCE_HLN', 'auto', undefined, 1].some(isLongNoteOverride)).toBe(false);
  });

  test('a recorded play keeps its own override; one without any ran at AUTO', () => {
    expect(resolvePlayedLongNoteOverride({})).toBe('AUTO');
    expect(resolvePlayedLongNoteOverride({ longNoteOverride: 'FORCE_LN' })).toBe('FORCE_LN');
    expect(resolvePlayedLongNoteOverride({ longNoteOverride: 'FORCE_LN', replay: { play: {} } })).toBe('AUTO');
    expect(
      resolvePlayedLongNoteOverride({
        longNoteOverride: 'FORCE_LN',
        fixedArrangement: { play: { longNoteOverride: 'FORCE_CN' } },
      }),
    ).toBe('FORCE_CN');
  });

  test('changes the judged long notes only, and remembers the kind each had', () => {
    const chart = parseBMS(
      [
        '#BPM 120',
        '#LNOBJ XX',
        '#CNOBJ YY',
        '#HLNOBJ ZZ',
        '#00111:01XX',
        '#00112:01YY',
        '#00113:01ZZ',
        '#00114:01',
      ].join('\n'),
    );
    const notes = extractPlayableNotes(chart);
    const tails = notes.map((note) => note.endSeconds);
    expect(applyLongNoteOverride(notes, 'AUTO', 1)).toBe(0);
    expect(applyLongNoteOverride(notes, 'FORCE_CN', 1)).toBe(2);
    expect(notes.map((note) => [note.channel, note.longNoteMode, note.sourceLongNoteMode])).toEqual([
      ['11', 2, 1],
      ['12', 2, undefined],
      ['13', 2, 4],
      ['14', undefined, undefined],
    ]);
    expect(notes.map((note) => note.endSeconds)).toEqual(tails);
  });

  test('leaves FREE ZONEs, which are no long notes', () => {
    const notes = extractPlayableNotes(
      parseBMS(['#PLAYER 1', '#BPM 120', '#00111:01', '#00117:01', '#002SF:01'].join('\n')),
    );
    expect(notes.filter((note) => note.freeZone === true || note.judgedZone === true)).toHaveLength(2);
    const before = structuredClone(notes);
    for (const override of ['FORCE_LN', 'FORCE_CN', 'FORCE_HCN'] as const)
      expect(applyLongNoteOverride(notes, override, 1)).toBe(0);
    expect(notes).toEqual(before);
  });
});
