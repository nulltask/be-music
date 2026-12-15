import type { CourseDefinition, CourseStageRef } from '@be-music/player-engine/course';
import type { LibraryChart, LibraryCourse, LibraryFolder } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import {
  findListedCourse,
  missingCourseStageRefs,
  registryStageKey,
  RegistryCourseStages,
  withRegistryReleases,
  type FindRegistryStageRelease,
} from './registry-course-stages.ts';

const REGISTRY = 'https://registry.test';
const MD5_A = 'a'.repeat(32);
const MD5_B = 'b'.repeat(32);
const SHA_C = 'c'.repeat(64);

const chart = { title: 'here' } as LibraryChart;

function course(id: string, stages: { ref: CourseStageRef; found?: boolean }[]): LibraryCourse {
  const definition: CourseDefinition = {
    name: id,
    kind: 'grade',
    stages: stages.map(({ ref }) => ref),
    constraints: [],
  } as unknown as CourseDefinition;
  return {
    id,
    definition,
    stages: stages.map(({ found }) => (found === true ? { title: 'here', chart } : { title: 'missing' })),
    playable: stages.every(({ found }) => found === true),
  };
}

const folderOf = (...courses: LibraryCourse[]): LibraryFolder => ({ label: 'Table', charts: [], courses });

describe('registryStageKey', () => {
  test('keys a stage by its SHA-256, else its MD5, lower-cased', () => {
    expect(registryStageKey({ sha256: SHA_C.toUpperCase(), md5: MD5_A })).toBe(SHA_C);
    expect(registryStageKey({ md5: MD5_A.toUpperCase() })).toBe(MD5_A);
    expect(registryStageKey({ path: 'a.bms' })).toBeUndefined();
  });
});

describe('missingCourseStageRefs', () => {
  test('gives the stages no chart was found for', () => {
    const dan = course('dan', [{ ref: { md5: MD5_A }, found: true }, { ref: { md5: MD5_B } }]);
    expect(missingCourseStageRefs(dan)).toEqual([{ md5: MD5_B }]);
  });

  test('gives none for a playable or random course', () => {
    expect(missingCourseStageRefs(course('ok', [{ ref: { md5: MD5_A }, found: true }]))).toEqual([]);
    const random = { ...course('r', [{ ref: { md5: MD5_A } }]), random: {} } as unknown as LibraryCourse;
    expect(missingCourseStageRefs(random)).toEqual([]);
  });
});

describe('withRegistryReleases', () => {
  test('sets each release once when the Registry delivers every missing stage', () => {
    const dan = course('dan', [{ ref: { md5: MD5_A } }, { ref: { md5: MD5_B } }, { ref: { sha256: SHA_C } }]);
    const releases = new Map([
      [MD5_A, `${REGISTRY}/1`],
      [MD5_B, `${REGISTRY}/1`],
      [SHA_C, `${REGISTRY}/2`],
    ]);
    expect(withRegistryReleases(dan, (ref) => releases.get(registryStageKey(ref)!)).registryReleases).toEqual([
      `${REGISTRY}/1`,
      `${REGISTRY}/2`,
    ]);
  });

  test('leaves a course alone when a missing stage is not on the Registry', () => {
    const dan = course('dan', [{ ref: { md5: MD5_A } }, { ref: { md5: MD5_B } }]);
    const result = withRegistryReleases(dan, (ref) => (ref.md5 === MD5_A ? `${REGISTRY}/1` : undefined));
    expect(result).toBe(dan);
  });
});

describe('findListedCourse', () => {
  test('finds a course by id in folders of folders', () => {
    const dan = course('table/dan#1', [{ ref: { md5: MD5_A } }]);
    const folders: LibraryFolder[] = [
      { label: 'Registry', charts: [], folders: [{ label: 'Tables', charts: [], folders: [folderOf(dan)] }] },
    ];
    expect(findListedCourse(folders, 'table/dan#1')).toBe(dan);
    expect(findListedCourse(folders, 'other')).toBeUndefined();
  });
});

describe('RegistryCourseStages', () => {
  function setup(found: Record<string, string>) {
    const find = vi.fn<FindRegistryStageRelease>(async (ref) => {
      const manifestURL = found[ref.sha256 ?? ref.md5 ?? ''];
      return manifestURL === undefined ? undefined : { manifestURL, sha256: SHA_C };
    });
    return { find, stages: new RegistryCourseStages(() => REGISTRY, find) };
  }

  test('asks only for the courses of tables on the Registry', async () => {
    const { find, stages } = setup({ [MD5_A]: `${REGISTRY}/1` });
    const onRegistry = course('dan', [{ ref: { md5: MD5_A } }]);
    const elsewhere = course('other', [{ ref: { md5: MD5_B } }]);
    stages.addTable(`${REGISTRY}/tables/x/header.json`, [onRegistry.definition]);
    stages.addTable('https://example.test/table.html', [elsewhere.definition]);
    expect(await stages.lookUp([folderOf(onRegistry, elsewhere)])).toBe(true);
    expect(find.mock.calls.map(([ref]) => ref)).toEqual([{ md5: MD5_A }]);
    expect(stages.withReleases(onRegistry).registryReleases).toEqual([`${REGISTRY}/1`]);
    expect(stages.withReleases(elsewhere)).toBe(elsewhere);
  });

  test('asks for each stage once a session, found or not', async () => {
    const { find, stages } = setup({});
    const dan = course('dan', [{ ref: { md5: MD5_A } }, { ref: { md5: MD5_A } }]);
    stages.addTable(`${REGISTRY}/tables/x/header.json`, [dan.definition]);
    expect(await stages.lookUp([folderOf(dan)])).toBe(false);
    expect(await stages.lookUp([folderOf(dan)])).toBe(false);
    expect(find).toHaveBeenCalledTimes(1);
    expect(stages.withReleases(dan)).toBe(dan);
  });
});
