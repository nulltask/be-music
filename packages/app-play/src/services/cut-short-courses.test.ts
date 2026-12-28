import { parseLR2CourseFile } from '@be-music/player-engine/course';
import { expect, test } from 'vite-plus/test';
import { describeCutShortCourses } from './cut-short-courses.ts';

/** The course of an `.lr2crs` list with `stages` stages. */
function course(title: string, stages: number) {
  const hash = '0'.repeat(32) + 'a'.repeat(32 * stages);
  return parseLR2CourseFile(
    `<courselist><course><title>${title}</title><line>7</line><hash>${hash}</hash><type>0</type></course></courselist>`,
  );
}

test('names the courses LR2 plays only the first stages of', () => {
  const groups = [{ courses: course('FIVE', 5) }, { courses: [...course('SEVEN', 7), ...course('', 6)] }];
  expect(describeCutShortCourses(groups)).toEqual({
    log: 'read as the first 5 stages LR2 plays: SEVEN, (untitled)',
    status: '2 course(s) list more than 5 stages; LR2 plays only the first 5, so the rest were left out',
  });
  expect(describeCutShortCourses(groups.slice(0, 1))).toBeUndefined();
});
