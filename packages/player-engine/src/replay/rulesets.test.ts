import { describe, expect, test } from 'vite-plus/test';
import type { ReplayNote } from './format.ts';
import { countReplayNotes } from './rulesets.ts';

function note(rest: Partial<ReplayNote> = {}): ReplayNote {
  return { channel: '11', type: 'normal', timeUs: 1_000_000, ...rest };
}

describe('countReplayNotes', () => {
  test('counts a long note once whatever its mode, and no mine, invisible note or FREE ZONE', () => {
    const notes = [
      note(),
      note({ type: 'long', endTimeUs: 2_000_000, lnMode: 1 }),
      note({ type: 'long', endTimeUs: 2_000_000, lnMode: 3 }),
      note({ type: 'mine', damage: 2 }),
      note({ type: 'invisible' }),
      note({ type: 'freezone', endTimeUs: 2_000_000 }),
    ];
    expect(countReplayNotes({ notes })).toBe(3);
  });

  test('counts a judged FREE ZONE as one note, and none of its inner notes', () => {
    const notes = [
      note({ channel: '16', type: 'freezone', endTimeUs: 2_000_000, zone: true }),
      note({ channel: '16', zoneInner: true }),
      note({ channel: '16', timeUs: 1_500_000, zoneInner: true }),
    ];
    expect(countReplayNotes({ notes })).toBe(1);
  });

  test('counts a `#CONDITIONAL` chart with its `#DEFAULT` branches, whichever the play took', () => {
    const notes = [
      note(),
      note({ timeUs: 3_000_000, conditional: { block: 0, branch: 0 } }),
      note({ timeUs: 3_100_000, conditional: { block: 0, branch: 0 } }),
      note({ timeUs: 3_000_000, conditional: { block: 0, branch: 1 } }),
    ];
    const conditionalBlocks = [{ timeUs: 2_000_000, defaultBranch: 1, branch: 0 }];
    expect(countReplayNotes({ notes, conditionalBlocks })).toBe(2);
  });
});
