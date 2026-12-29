import { describe, expect, test } from 'vite-plus/test';
import { countCourseStages, listCoursePlays, type CoursePlays } from './course-plays.ts';
import type { BeMusicReplay } from './format.ts';

const replay = (title: string) => ({ chart: { title } }) as BeMusicReplay;

describe('the plays of a course replay', () => {
  test('are the stages played, in order, of a course played stage by stage', () => {
    const [first, second] = [replay('A'), replay('B')];
    const log = {
      stages: [{ played: true, replay: first }, { played: true, replay: second }, { played: false }],
    } as CoursePlays;
    expect(listCoursePlays(log)).toEqual([first, second]);
    expect(countCourseStages(log)).toBe(3);
  });

  test('are the one stitched play of a NONSTOP run', () => {
    const stitched = replay('Course');
    const log = { nonstop: { replay: stitched, stages: [{}, {}] } } as CoursePlays;
    expect(listCoursePlays(log)).toEqual([stitched]);
    expect(countCourseStages(log)).toBe(2);
  });
});
