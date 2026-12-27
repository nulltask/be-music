import { createRandomMixCourse } from '@be-music/player-engine/course';
import { expect, test } from 'vite-plus/test';
import { madeCourseConnections } from './course-maker-panel.ts';

test('the panel lists the connection a NONSTOP course has after every stage but the last', () => {
  const stages = Array.from({ length: 12 }, (_, index) => ({ md5: `${index}`.padStart(32, '0'), keyMode: 7 }));
  const course = createRandomMixCourse('nonstop', stages, { defaultConnection: 'cut' })!;
  expect(madeCourseConnections(course)).toEqual(Array(11).fill('cut'));
  // A record saved without them has the ten its hash holds; the course plays on with FADE.
  expect(madeCourseConnections({ ...course, connections: course.connections!.slice(0, 10) })).toEqual([
    ...Array(10).fill('cut'),
    'fade',
  ]);
  expect(madeCourseConnections(createRandomMixCourse('expert', stages)!)).toEqual([]);
});
