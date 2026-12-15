import { describe, expect, test } from 'vite-plus/test';
import { courseExports } from './course-exports.ts';

type Course = Parameters<typeof courseExports>[0];
const ID = '0d1f6a1e-1f3c-4b5a-9d2e-7c8b9a0f1e2d';
const course = (kind: Course['kind'], stages: { md5?: string }[]): Course =>
  ({ id: ID, kind, currentRevision: { definition: { stages } } }) as unknown as Course;

describe('courseExports', () => {
  test('offers LR2 and beatoraja for a course whose every stage has an MD5', () => {
    expect(courseExports(course('grade', [{ md5: 'a' }, { md5: 'b' }]))).toEqual([
      { format: 'lr2crs', label: 'Lunatic Rave 2 (LR2)', href: `/v0/courses/${ID}/export?format=lr2crs` },
      { format: 'beatoraja', label: 'beatoraja', href: `/v0/courses/${ID}/export?format=beatoraja` },
    ]);
  });

  test('leaves out LR2 when a stage has no MD5, and beatoraja for a nonstop course', () => {
    expect(courseExports(course('grade', [{ md5: 'a' }, {}])).map((file) => file.format)).toEqual(['beatoraja']);
    expect(courseExports(course('nonstop', [{ md5: 'a' }])).map((file) => file.format)).toEqual(['lr2crs']);
    expect(courseExports(course('nonstop', [{}]))).toEqual([]);
  });

  test('offers nothing before a revision is published', () => {
    expect(courseExports({ id: ID, kind: 'grade', currentRevision: null } as Course)).toEqual([]);
  });
});
