import type { CourseDefinition } from '@be-music/player-engine/course';
import type { LibraryChart, LibraryCourse } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import {
  parseRecentCourses,
  RecentCourses,
  recentCourseKey,
  serializeRecentCourse,
  type RecentCourse,
  type RecentCourseStore,
} from './recent-courses.ts';

const sha = (digit: string) => digit.repeat(64);
const definition = (name: string, overrides: Partial<CourseDefinition> = {}): CourseDefinition => ({
  name,
  kind: 'grade',
  stages: [{ sha256: sha('a') }, { sha256: sha('b'), title: 'Named' }],
  constraints: ['grade'],
  trophies: [],
  release: true,
  source: { format: 'beatoraja-json' },
  ...overrides,
});
const chart = { id: 'x', title: 'First Song' } as LibraryChart;
const course = (name: string, overrides: Partial<LibraryCourse> = {}): LibraryCourse => ({
  id: `Table#${name}`,
  definition: definition(name),
  stages: [{ title: 'First Song', chart }, { title: 'Named' }],
  playable: true,
  ...overrides,
});
const lookup = { bySHA256: (hash: string) => (hash === sha('a') ? chart : undefined), byMD5: () => undefined };

function setUp(stored: RecentCourse[] = []) {
  const save = vi.fn<RecentCourseStore['save']>(async () => undefined);
  const registry = new Set<CourseDefinition>();
  const stages = {
    has: (each: CourseDefinition) => registry.has(each),
    addCourses: (each: Iterable<CourseDefinition>) => {
      for (const item of each) registry.add(item);
    },
    withReleases: (each: LibraryCourse) => each,
  };
  const relist = vi.fn();
  let clock = 100;
  const recent = new RecentCourses({
    store: { readAll: async () => stored, save },
    stages,
    relist,
    now: () => (clock += 1),
  });
  return { recent, save, registry, relist };
}

describe('recent courses', () => {
  test('lists a course started first, once, under its own id, with the titles its row showed', () => {
    const { recent, save } = setUp();
    recent.note(course('one', { editable: true }));
    recent.note(course('two'));
    recent.note(course('one'));
    expect(recent.list().map((each) => each.definition.name)).toEqual(['one', 'two']);
    const [row] = recent.list();
    expect(row!.id).toBe(`recent-course:${recentCourseKey(definition('one'))}`);
    expect(row).not.toHaveProperty('editable');
    expect(save.mock.calls.at(-1)![0].definition.stages.map(({ title }) => title)).toEqual(['First Song', 'Named']);
  });

  test('matches its stages to the library each time, though what listed it is gone', async () => {
    const { recent, relist } = setUp([{ playedAt: 1, definition: definition('kept') }]);
    await recent.loaded;
    expect(relist).toHaveBeenCalledTimes(1);
    const [row] = recent.resolve(lookup);
    expect(row).toMatchObject({ playable: false, stages: [{ chart }, { title: 'Named' }] });
    expect(recent.list()).toEqual([row]);
  });

  test('asks the Registry for the stages of a Registry table course, on a later visit too', async () => {
    const { recent, save, registry } = setUp();
    const started = course('table');
    registry.add(started.definition);
    recent.note(started);
    const saved = save.mock.calls[0]![0];
    expect(saved.registry).toBe(true);
    const later = setUp([saved, { playedAt: 1, definition: definition('own') }]);
    await later.recent.loaded;
    expect([...later.registry].map(({ name }) => name)).toEqual(['table']);
  });

  test('lists a Registry Course opened by its link, and tells it apart for the screens without Recent', () => {
    const { recent, save, registry } = setUp();
    recent.note(course('played'));
    const id = recent.noteLinked(definition('linked'));
    expect(id).toBe(`recent-course:${recentCourseKey(definition('linked'))}`);
    expect(recent.list().map((each) => each.definition.name)).toEqual(['linked', 'played']);
    expect([...registry].every(({ name }) => name === 'linked')).toBe(true);
    expect(save.mock.calls.at(-1)![0].registry).toBe(true);
    recent.resolve(lookup);
    expect(recent.linked()).toMatchObject([{ id, stages: [{ chart }, { title: 'Named' }] }]);
  });

  test('keeps no bar that makes or draws a course', () => {
    const { recent, save } = setUp();
    recent.note(course('new', { newCourse: true }));
    recent.note(course('mix', { randomMix: true }));
    recent.note(course('random', { random: {} as LibraryCourse['random'] & object }));
    expect(save).not.toHaveBeenCalled();
    expect(recent.hasCourses).toBe(false);
  });

  test('reads stored courses back newest first, once each, leaving out anything malformed', () => {
    const stored = (name: string, playedAt: number) =>
      serializeRecentCourse({ playedAt, definition: definition(name) });
    const read = parseRecentCourses([
      stored('a', 1),
      stored('b', 3),
      stored('a', 2),
      { ...stored('c', 4), version: 9 },
      { ...stored('d', 5), definition: definition('d', { stages: [] }) },
      null,
    ]);
    expect(read.map(({ definition: { name }, playedAt }) => [name, playedAt])).toEqual([
      ['b', 3],
      ['a', 2],
    ]);
    // The same name under other rules is another course.
    expect(recentCourseKey(definition('a', { constraints: ['grade_mirror'] }))).not.toBe(
      recentCourseKey(definition('a')),
    );
  });
});
