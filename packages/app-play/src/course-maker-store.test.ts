import {
  createCourseDraft,
  DEFAULT_LR2_RANDOM_MIX_SETTINGS,
  finishCourseDraft,
  withCourseConstraints,
  withNonstopConnection,
} from '@be-music/player-engine/course';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import {
  MadeCourseStore,
  mergeMadeCourses,
  parseMadeCourses,
  serializeMadeCourses,
  type MadeCourses,
} from './course-maker-store.ts';

const MIX = DEFAULT_LR2_RANDOM_MIX_SETTINGS;

function made(kind: 'nonstop' | 'grade', name: string) {
  const draft = createCourseDraft(kind, name);
  draft.stages.push(
    { md5: '1'.repeat(32), keyMode: 7, title: 'One' },
    { md5: '2'.repeat(32), keyMode: 7, title: 'Two' },
  );
  return finishCourseDraft(draft)!;
}

describe('made courses storage', () => {
  test('round-trips the courses, their stage titles and the default connection', () => {
    const nonstop = withNonstopConnection(made('nonstop', 'Mine'), 0, 'blank1');
    const grade = withCourseConstraints(made('grade', 'Dan'), ['grade', 'no_speed', 'gauge_7k']);
    const read = parseMadeCourses(
      JSON.parse(
        JSON.stringify(
          serializeMadeCourses({
            courses: [nonstop, grade],
            defaultConnection: 'cut',
            randomMixSettings: MIX,
            randomMixes: [],
          }),
        ),
      ),
    );
    expect(read.defaultConnection).toBe('cut');
    expect(read.courses).toEqual([nonstop, grade]);
    const legacy = JSON.parse(
      JSON.stringify(
        serializeMadeCourses({
          courses: [nonstop],
          defaultConnection: 'cut',
          randomMixSettings: MIX,
          randomMixes: [],
        }),
      ),
    );
    legacy.version = 1;
    expect(parseMadeCourses(legacy)).toEqual({
      courses: [],
      defaultConnection: 'fade',
      randomMixSettings: MIX,
      randomMixes: [],
    });
  });

  test('keeps each course flagged for IR or not across a reload', () => {
    const unranked = made('nonstop', 'Mine');
    const ranked = { ...made('grade', 'Dan'), release: true };
    expect(unranked.release).toBe(false);
    const stored = JSON.parse(
      JSON.stringify(
        serializeMadeCourses({
          courses: [unranked, ranked],
          defaultConnection: 'fade',
          randomMixSettings: MIX,
          randomMixes: [],
        }),
      ),
    );
    expect(parseMadeCourses(stored).courses.map((course) => course.release)).toEqual([false, true]);
    // A record saved before the flag was kept reads its courses back unflagged: an absent flag is not an IR flag, so no
    // course turns read-only without the player flagging it.
    const { release: _release, ...older } = stored;
    expect(parseMadeCourses(older).courses.map((course) => course.release)).toEqual([false, false]);
    // So does a course the flags do not reach, or a flag that is not a boolean.
    expect(parseMadeCourses({ ...stored, release: ['yes'] }).courses.map((course) => course.release)).toEqual([
      false,
      false,
    ]);
  });

  test('keeps the RANDOM MIX settings and which courses are a folder last RANDOM MIX', () => {
    const mix = made('nonstop', 'RANDOM MIX');
    const mine = made('grade', 'Dan');
    const settings = { ...MIX, maxBPM: 200, stageCount: 0 };
    const stored = JSON.parse(
      JSON.stringify(
        serializeMadeCourses({
          courses: [mix, mine],
          defaultConnection: 'fade',
          randomMixSettings: settings,
          randomMixes: [mix],
        }),
      ),
    );
    const read = parseMadeCourses(stored);
    expect(read.randomMixSettings).toEqual(settings);
    expect(read.randomMixes).toEqual([read.courses[0]]);
    // A record saved before RANDOM MIX reads LR2's defaults and no draw.
    const { randomMix: _randomMix, randomMixSettings: _settings, ...older } = stored;
    expect(parseMadeCourses(older)).toMatchObject({ randomMixSettings: MIX, randomMixes: [] });
  });

  test('keeps the RANDOM MIX dialog conditions, endless counts included', () => {
    const conditions = {
      keyMode: 14,
      by: 'difficulty' as const,
      minLevel: 3,
      maxLevel: 12,
      difficulties: [4, 5],
      estimateDifficulty: false,
      allowBPMChanges: false,
      count: 'infinity' as const,
    };
    const stored = JSON.parse(
      JSON.stringify(
        serializeMadeCourses({
          courses: [],
          defaultConnection: 'fade',
          randomMixSettings: MIX,
          randomMixConditions: conditions,
          randomMixes: [],
        }),
      ),
    );
    expect(parseMadeCourses(stored).randomMixConditions).toEqual(conditions);
    // A record saved before the dialog has none: the dialog opens on its defaults.
    const { randomMixConditions: _conditions, ...older } = stored;
    expect(parseMadeCourses(older).randomMixConditions).toBeUndefined();
  });

  test('keeps every stage of a long course and a NONSTOP course connections past the hash', () => {
    const draft = createCourseDraft('nonstop', 'Long');
    const base = finishCourseDraft({
      ...draft,
      stages: [{ md5: '1'.repeat(32), keyMode: 7 }],
    })!;
    const md5s = Array.from({ length: 12 }, (_, index) => index.toString(16).padStart(32, '0'));
    const header = base.source.format === 'lr2crs' ? base.source.header : '';
    const long = {
      ...base,
      stages: md5s.map((md5, index) => ({ md5, title: `Stage ${index + 1}` })),
      connections: Array.from({ length: 11 }, (_, index) => (index % 2 === 0 ? 'cut' : 'blank2') as 'cut' | 'blank2'),
      source: { ...base.source, header, hash: `${header}${md5s.join('')}` },
    } as typeof base;
    const read = parseMadeCourses(
      JSON.parse(
        JSON.stringify(
          serializeMadeCourses({ courses: [long], defaultConnection: 'fade', randomMixSettings: MIX, randomMixes: [] }),
        ),
      ),
    );
    expect(read.courses[0]!.stages).toEqual(long.stages);
    expect(read.courses[0]!.connections).toEqual(long.connections);
    // The hash holds them too, whatever it was saved with.
    const { source } = read.courses[0]!;
    expect(source.format === 'lr2crs' && source.hash.slice(0, 11)).toBe('25252525251');
    // A record saved before the connections were kept reads them from the hash.
    const stored = serializeMadeCourses({
      courses: [long],
      defaultConnection: 'fade',
      randomMixSettings: MIX,
      randomMixes: [],
    });
    const { connections: _connections, ...older } = stored;
    expect(parseMadeCourses(older).courses[0]!.connections).toHaveLength(10);
  });

  test('reads nothing from a missing, foreign or older record', () => {
    const empty = { courses: [], defaultConnection: 'fade', randomMixSettings: MIX, randomMixes: [] };
    expect(parseMadeCourses(undefined)).toEqual(empty);
    expect(parseMadeCourses({ version: 2, lr2crs: '<courselist/>', defaultConnection: 'cut' })).toEqual(empty);
    expect(parseMadeCourses({ version: 1, lr2crs: '<courselist/>', defaultConnection: 'blank1' })).toEqual(empty);
  });
});

describe('mergeMadeCourses', () => {
  const of = (courses: MadeCourses['courses'], over: Partial<MadeCourses> = {}): MadeCourses => ({
    courses,
    defaultConnection: 'fade',
    randomMixSettings: MIX,
    randomMixes: [],
    ...over,
  });
  /** The same courses as another tab holds them: read back from the store. */
  const readBack = (courses: MadeCourses) => parseMadeCourses(structuredClone(serializeMadeCourses(courses)));
  const [a, b, c, d] = [
    made('nonstop', 'A'),
    withCourseConstraints(made('grade', 'B'), ['grade', 'no_speed']),
    made('grade', 'C & <D>'),
    made('nonstop', 'D'),
  ] as const;
  const names = ({ courses }: MadeCourses) => courses.map((course) => course.name);

  test("adds the other tab's courses after the ones just made here, and drops what either tab deleted", () => {
    const base = of([a, b, c]);
    const theirs = readBack(of([d, a, c]));
    const merged = mergeMadeCourses(base, of([made('grade', 'Newest'), b, c]), theirs);
    expect(names(merged)).toEqual(['Newest', 'D', 'C & <D>']);
    // This tab's screens hold its own objects.
    expect(merged.courses[2]).toBe(c);
  });

  test("takes the other tab's order while nothing changed here, and keeps an edit of either tab", () => {
    const base = of([a, b, c]);
    const renamed = { ...b, name: 'B2' };
    expect(names(mergeMadeCourses(base, of([a, b, c]), readBack(of([d, a, renamed, c]))))).toEqual([
      'D',
      'A',
      'B2',
      'C & <D>',
    ]);
    expect(names(mergeMadeCourses(base, of([a, renamed, c]), readBack(of([d, a, b, c]))))).toEqual([
      'D',
      'A',
      'B2',
      'C & <D>',
    ]);
  });

  test('counts the copies of a course saved twice, and keeps which are a RANDOM MIX', () => {
    const base = of([a, a, b], { randomMixes: [b] });
    const merged = mergeMadeCourses(
      base,
      of([a, b], { randomMixes: [b] }),
      readBack(of([d, a, a, b], { randomMixes: [b] })),
    );
    expect(names(merged)).toEqual(['D', 'A', 'B']);
    const drawn = readBack(of([d, a, a], { randomMixes: [d] }));
    const other = mergeMadeCourses(base, base, drawn);
    expect(names(other)).toEqual(['D', 'A', 'A']);
    expect(names({ ...other, courses: other.randomMixes })).toEqual(['D']);
  });

  test('keeps the settings changed here, and takes the others', () => {
    const merged = mergeMadeCourses(
      of([]),
      of([], { defaultConnection: 'cut' }),
      of([], { defaultConnection: 'blank1', randomMixSettings: { ...MIX, maxLevel: 5 } }),
    );
    expect(merged.defaultConnection).toBe('cut');
    expect(merged.randomMixSettings.maxLevel).toBe(5);
  });
});

describe('MadeCourseStore', () => {
  afterEach(() => vi.unstubAllGlobals());
  const only = (course: MadeCourses['courses'][number]): MadeCourses => ({
    courses: [course],
    defaultConnection: 'fade',
    randomMixSettings: MIX,
    randomMixes: [],
  });

  test('answers the same courses unless another tab saved, and saves over a record it cannot read', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const store = new MadeCourseStore();
    expect((await store.load()).courses).toEqual([]);
    const mine = only(made('grade', 'Mine'));
    expect(await store.save(mine)).toBe(mine);
    expect(await store.save(mine)).toBe(mine);
    const other = new MadeCourseStore();
    // It never read the courses, so it knows of none to have deleted.
    expect((await other.save(only(made('grade', 'Other')))).courses.map(({ name }) => name)).toEqual(['Other', 'Mine']);
    expect((await store.save(mine)).courses.map(({ name }) => name)).toEqual(['Other', 'Mine']);

    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('be-music', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const write = open.result.transaction('courses', 'readwrite');
        write.objectStore('courses').put({ version: 99 }, 'made');
        write.oncomplete = () => {
          open.result.close();
          resolve();
        };
      };
    });
    expect(await store.save(mine)).toBe(mine);
  });
});
