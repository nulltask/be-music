import { createChartHashLookup } from '@be-music/player-browser';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import { RegistryCourseStages } from './registry-course-stages.ts';
import type { RegistryCourseStore, SavedRegistryCourse } from './registry-course-store.ts';
import { registryCourseOf, type LibraryAnswer, type RegistryCourse } from './registry-library.ts';
import { RegistryCourses, registryCourseRowId } from './registry-courses.ts';

const ISSUER = 'https://registry.example';
const SHA = 'a'.repeat(64);

function registryCourse(id: string, revision: number, kind = 'grade'): RegistryCourse {
  return registryCourseOf({
    id,
    name: `Course ${id}`,
    currentRevision: {
      revision,
      courseFingerprint: `${id}-${revision}`,
      definition: { kind, stages: [{ sha256: SHA, title: 'One' }] },
    },
  })!;
}

function memoryStore(initial: SavedRegistryCourse[] = []) {
  const records = new Map(initial.map((saved) => [`${saved.issuer} ${saved.courseId}`, saved]));
  const store: RegistryCourseStore = {
    readAll: async () => [...records.values()],
    put: async (saved) => void records.set(`${saved.issuer} ${saved.courseId}`, saved),
    delete: async (issuer, courseId) => void records.delete(`${issuer} ${courseId}`),
  };
  return { store, records };
}

function setUp(
  initial: SavedRegistryCourse[] = [],
  current: Record<string, RegistryCourse | undefined> = {},
  origin: string | null = ISSUER,
) {
  const { store, records } = memoryStore(initial);
  const relist = vi.fn(async () => {});
  const fetchCourse = vi.fn(async (_origin: string, courseId: string): Promise<LibraryAnswer<RegistryCourse>> =>
    current[courseId] === undefined ? { ok: false, failure: 'not-found' } : { ok: true, value: current[courseId]! },
  );
  let now = 100;
  const courses = new RegistryCourses({
    store,
    origin: () => origin ?? undefined,
    fetchCourse,
    relist,
    stages: new RegistryCourseStages(
      () => ISSUER,
      () => Promise.resolve(undefined),
    ),
    now: () => now++,
    warn: () => {},
  });
  return { courses, records, relist, fetchCourse };
}

const saved = (course: RegistryCourse, addedAt: number, issuer = ISSUER): SavedRegistryCourse => ({
  ...course,
  issuer,
  addedAt,
});

describe('RegistryCourses', () => {
  test('lists the saved Courses newest first, under their kind’s Registry folder', async () => {
    const { courses, relist } = setUp([saved(registryCourse('c1', 1), 1), saved(registryCourse('c2', 1, 'expert'), 2)]);
    await courses.start();
    expect(relist).toHaveBeenCalled();
    expect(courses.list().map((course) => course.courseId)).toEqual(['c2', 'c1']);
    const chart = { id: 'one', title: 'One' } as LibraryChart;
    const folders = courses.folders(createChartHashLookup([{ chart, sha256: SHA }]), {
      expert: 'Registry EXPERT',
      grade: 'Registry DAN',
      nonstop: 'Registry NONSTOP',
    });
    expect(folders.map((folder) => folder.label)).toEqual(['Registry EXPERT', 'Registry DAN']);
    expect(folders[1]!.courses).toMatchObject([
      { id: registryCourseRowId(ISSUER, 'c1'), playable: true, definition: { name: 'Course c1', kind: 'grade' } },
    ]);
    // A Registry Course is not one of the player's own: the course maker does not edit it.
    expect(folders[1]!.courses![0]).not.toHaveProperty('editable');
  });

  test('adds a Course, replacing a revision kept before, and removes it', async () => {
    const { courses, records } = setUp([saved(registryCourse('c1', 1), 1)]);
    await courses.start();
    await courses.add(ISSUER, registryCourse('c1', 2));
    expect([...records.values()]).toMatchObject([{ courseId: 'c1', revision: 2, addedAt: 100 }]);
    expect(courses.list()).toHaveLength(1);
    await courses.remove(ISSUER, 'c1');
    expect(records.size).toBe(0);
    expect(courses.list()).toEqual([]);
  });

  test('offers a newer revision once a session, and never takes it on its own', async () => {
    const { courses, records, fetchCourse, relist } = setUp(
      [saved(registryCourse('c1', 1), 1), saved(registryCourse('c2', 3), 2), saved(registryCourse('c3', 1), 3)],
      { c1: registryCourse('c1', 2), c2: registryCourse('c2', 3) },
    );
    await courses.start();
    await courses.start();
    // c3 is gone from the Registry: it keeps the revision saved.
    expect(fetchCourse.mock.calls.map(([, id]) => id).sort()).toEqual(['c1', 'c2', 'c3']);
    expect(relist).toHaveBeenCalledTimes(2);
    const row = { id: registryCourseRowId(ISSUER, 'c1') };
    expect(courses.offerOf(row)).toMatchObject({ courseId: 'c1', revision: 1, newer: { revision: 2 } });
    expect(courses.offerOf({ id: registryCourseRowId(ISSUER, 'c2') })).not.toHaveProperty('newer');
    expect(courses.offerOf({ id: 'maker:grade#0' })).toBeUndefined();
    expect(records.get(`${ISSUER} c1`)?.revision).toBe(1);

    expect(await courses.update(ISSUER, 'c1')).toBe(true);
    expect(records.get(`${ISSUER} c1`)).toMatchObject({ revision: 2, courseFingerprint: 'c1-2' });
    expect(courses.offerOf(row)).toMatchObject({ revision: 2 });
    expect(courses.offerOf(row)).not.toHaveProperty('newer');
    expect(await courses.update(ISSUER, 'c1')).toBe(false);
  });

  test('asks only this page’s Registry about its own Courses', async () => {
    const other = setUp([saved(registryCourse('c1', 1), 1, 'https://other.example')], { c1: registryCourse('c1', 2) });
    await other.courses.start();
    expect(other.fetchCourse).not.toHaveBeenCalled();
    const none = setUp([saved(registryCourse('c1', 1), 1)], { c1: registryCourse('c1', 2) }, null);
    await none.courses.start();
    expect(none.fetchCourse).not.toHaveBeenCalled();
  });
});
