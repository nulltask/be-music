import { describe, expect, test } from 'vite-plus/test';
import { parseStageLines, parseTrophyLines, stageLines, trophyLines } from './form.ts';

describe('Course form fields', () => {
  test('reads stage lines by hash, then title', () => {
    const md5 = 'A'.repeat(32);
    const sha256 = 'b'.repeat(64);
    const stages = parseStageLines(`${md5} First Song\n\n${sha256} ${'c'.repeat(32)}\nno hash here\n${'d'.repeat(32)}`);
    expect(stages).toEqual([
      { md5: 'a'.repeat(32), title: 'First Song' },
      { sha256, md5: 'c'.repeat(32) },
      { md5: 'd'.repeat(32) },
    ]);
    expect(parseStageLines(stageLines(stages))).toEqual(stages);
  });

  test('reads trophy lines of a name and two rates', () => {
    const trophies = parseTrophyLines('Gold Medal 5 80\nSilver 7.5 70\nbroken 5');
    expect(trophies).toEqual([
      { name: 'Gold Medal', missRate: 5, scoreRate: 80 },
      { name: 'Silver', missRate: 7.5, scoreRate: 70 },
    ]);
    expect(parseTrophyLines(trophyLines(trophies))).toEqual(trophies);
  });
});
