import { describe, expect, test } from 'vite-plus/test';
import { canStartCourse } from './entries.ts';
import { makeCourse } from '../test-support/library.ts';

describe('canStartCourse', () => {
  test('a course with every stage in the collection can start', () => {
    expect(canStartCourse(makeCourse('ok'))).toBe(true);
  });

  test('a course with a stage missing cannot start', () => {
    expect(canStartCourse(makeCourse('missing', { playable: false }))).toBe(false);
    expect(canStartCourse(makeCourse('empty', { playable: false, registryReleases: [] }))).toBe(false);
  });

  test('a course whose missing stages the Registry delivers can start', () => {
    const course = makeCourse('registry', { playable: false, registryReleases: ['https://registry.test/m.json'] });
    expect(canStartCourse(course)).toBe(true);
  });
});
