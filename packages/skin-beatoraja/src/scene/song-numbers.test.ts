import { describe, expect, it } from 'vite-plus/test';
import { beatorajaPlayLevelNumber, beatorajaSongLength, beatorajaSongNumber } from './song-numbers.ts';

describe('beatorajaSongNumber', () => {
  it("reads the chart's BPMs, level, length, note kinds and densities", () => {
    const song = {
      facts: {
        mainBPM: 150.9,
        bpmRange: { min: 75.5, max: 300 },
        lengthSeconds: 3_725.8,
        total: 312.5,
        noteBreakdown: { normal: 600, ln: 100, scratch: 70, bss: 7 },
        density: {
          peak: { whole: 21, afterDot: 4 },
          end: { whole: 9, afterDot: 1 },
          average: { whole: 6, afterDot: 5 },
        },
      },
      playLevel: '11+',
      bpm: 130,
    };
    const read = (id: number): number | undefined => beatorajaSongNumber(id, song);
    expect([92, 90, 91, 96].map(read)).toEqual([150, 300, 75, 11]);
    // The minutes wrap at an hour, as beatoraja's `% 60` does.
    expect([1163, 1164].map(read)).toEqual([2, 5]);
    expect([350, 351, 352, 353].map(read)).toEqual([600, 100, 70, 7]);
    expect([360, 361, 362, 363, 364, 365].map(read)).toEqual([21, 4, 9, 1, 6, 5]);
    expect(read(368)).toBe(312);
    expect(read(999)).toBeUndefined();
    // A difficulty's own folder level (45-49) is the chart's.
    expect([45, 46, 47, 48, 49].map(read)).toEqual(Array(5).fill(11));
    // beatoraja's parser starts a chart without `#RANK` at NORMAL.
    expect(read(400)).toBe(2);
    expect(beatorajaSongNumber(400, { facts: { judgeRank: 75 } })).toBe(75);
  });

  it('falls back on the header BPM, and hides what the chart does not say', () => {
    expect([90, 91, 92].map((id) => beatorajaSongNumber(id, { bpm: 130.7 }))).toEqual([130, 130, 130]);
    expect(beatorajaSongNumber(92, { facts: { mainBPM: 0 }, bpm: 130 })).toBe(130);
    expect([92, 350, 360, 368, 1163].map((id) => beatorajaSongNumber(id, {}))).toEqual(Array(5).fill(undefined));
    expect(beatorajaSongNumber(96, {})).toBe(0);
  });
});

describe('beatorajaPlayLevelNumber / beatorajaSongLength', () => {
  it('reads a level as a whole number and a length in minutes and seconds', () => {
    expect([12.7, '11+', '☆12', '', undefined].map(beatorajaPlayLevelNumber)).toEqual([
      12,
      11,
      undefined,
      undefined,
      undefined,
    ]);
    expect(beatorajaSongLength(1163, 125.9)).toBe(2);
    expect(beatorajaSongLength(1164, 125.9)).toBe(5);
    expect(beatorajaSongLength(1163, Number.NaN)).toBeUndefined();
  });
});
