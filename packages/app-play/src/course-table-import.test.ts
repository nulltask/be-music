import type { CourseDefinitionGroup } from '@be-music/player-browser/collection';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import {
  COURSE_TABLE_URLS_STORAGE_KEY,
  REMOVED_DEFAULT_COURSE_TABLE_URLS_STORAGE_KEY,
  removedDefaultCourseTableURLs,
  courseTableList,
  DEFAULT_COURSE_TABLE_URLS,
  describeCourseTableImportError,
  createCachedCourseTableFetchText,
  fetchCourseTableText,
  importCourseTable,
  isTableHeaderFilePath,
  mergeCourseGroup,
  normalizeCourseTableURL,
  parseStoredCourseTableURLs,
  readStoredCourseTableURLs,
  readTableHeaderFile,
  rememberCourseTableURL,
} from './course-table-import.ts';
import { createMemoryRemoteStore } from './services/remote-cache.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

const MD5_A = '0123456789abcdef0123456789abcdef';

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

describe('course table URLs', () => {
  test('normalizeCourseTableURL accepts absolute http(s) URLs only', () => {
    expect(normalizeCourseTableURL('  https://example.com/sl/table.html ')).toBe('https://example.com/sl/table.html');
    expect(normalizeCourseTableURL('http://example.com')).toBe('http://example.com/');
    expect(normalizeCourseTableURL('')).toBeUndefined();
    expect(normalizeCourseTableURL('table.html')).toBeUndefined();
    expect(normalizeCourseTableURL('javascript:alert(1)')).toBeUndefined();
  });

  test('parseStoredCourseTableURLs keeps valid, distinct URLs', () => {
    expect(parseStoredCourseTableURLs(null)).toEqual([]);
    expect(parseStoredCourseTableURLs('{')).toEqual([]);
    expect(parseStoredCourseTableURLs('{"a":1}')).toEqual([]);
    expect(parseStoredCourseTableURLs('["https://a.example/t.html", 1, "nope", "https://a.example/t.html"]')).toEqual([
      'https://a.example/t.html',
    ]);
  });

  test('the well-known tables are distinct https page URLs', () => {
    expect(DEFAULT_COURSE_TABLE_URLS.length).toBeGreaterThan(0);
    expect(new Set(DEFAULT_COURSE_TABLE_URLS).size).toBe(DEFAULT_COURSE_TABLE_URLS.length);
    for (const url of DEFAULT_COURSE_TABLE_URLS) {
      expect(normalizeCourseTableURL(url)).toBe(url);
      expect(new URL(url).protocol).toBe('https:');
    }
  });

  test('reads the well-known tables until a list is stored, and reads a stored empty list as none', () => {
    const storage = memoryStorage();
    expect(readStoredCourseTableURLs(storage)).toEqual(DEFAULT_COURSE_TABLE_URLS);
    // Earlier builds stored an empty list with every Options save, and synced it to the account.
    storage.setItem(COURSE_TABLE_URLS_STORAGE_KEY, '[]');
    expect(readStoredCourseTableURLs(storage)).toEqual(DEFAULT_COURSE_TABLE_URLS);
    storage.setItem(COURSE_TABLE_URLS_STORAGE_KEY, '["nope"]');
    expect(readStoredCourseTableURLs(storage)).toEqual(DEFAULT_COURSE_TABLE_URLS);
    storage.setItem(COURSE_TABLE_URLS_STORAGE_KEY, '["https://a.example/t.html"]');
    expect(readStoredCourseTableURLs(storage)).toEqual(['https://a.example/t.html']);
    expect(readStoredCourseTableURLs(undefined)).toEqual([]);
  });

  test('rememberCourseTableURL stores each URL once, after the well-known tables on first use', () => {
    const storage = memoryStorage();
    rememberCourseTableURL('https://a.example/t.html', storage);
    expect(rememberCourseTableURL('https://a.example/t.html', storage)).toEqual([
      ...DEFAULT_COURSE_TABLE_URLS,
      'https://a.example/t.html',
    ]);
    rememberCourseTableURL('https://b.example/h.json', storage);
    expect(JSON.parse(storage.getItem(COURSE_TABLE_URLS_STORAGE_KEY)!)).toEqual([
      ...DEFAULT_COURSE_TABLE_URLS,
      'https://a.example/t.html',
      'https://b.example/h.json',
    ]);
    storage.setItem(COURSE_TABLE_URLS_STORAGE_KEY, '[]');
    expect(rememberCourseTableURL('https://c.example/t.html', storage)).toEqual([
      ...DEFAULT_COURSE_TABLE_URLS,
      'https://c.example/t.html',
    ]);
  });

  test('an edit of courseTableList records the removed well-known tables, so even an empty list stays empty', () => {
    const storage = memoryStorage();
    const [first, second, ...rest] = DEFAULT_COURSE_TABLE_URLS;
    expect(courseTableList.change(() => [second!, ...rest, 'https://a.example/t.html', 'nope'], storage)).toEqual([
      second,
      ...rest,
      'https://a.example/t.html',
    ]);
    expect(JSON.parse(storage.getItem(REMOVED_DEFAULT_COURSE_TABLE_URLS_STORAGE_KEY)!)).toEqual([first]);
    expect(readStoredCourseTableURLs(storage)).toEqual([second, ...rest, 'https://a.example/t.html']);
    expect(courseTableList.change(() => [], storage)).toEqual([]);
    expect(readStoredCourseTableURLs(storage)).toEqual([]);
    // Adding a removed well-known table back takes it off the removed list.
    expect(rememberCourseTableURL(first!, storage)).toEqual([first]);
    expect(JSON.parse(storage.getItem(REMOVED_DEFAULT_COURSE_TABLE_URLS_STORAGE_KEY)!)).toEqual([second, ...rest]);
    expect(removedDefaultCourseTableURLs(DEFAULT_COURSE_TABLE_URLS)).toEqual([]);
  });

  test('blocked storage reads as empty and still returns the URL', () => {
    const blocked: Pick<Storage, 'getItem' | 'setItem'> = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readStoredCourseTableURLs(blocked)).toEqual([]);
    expect(rememberCourseTableURL('https://a.example/t.html', blocked)).toEqual(['https://a.example/t.html']);
  });
});

describe('mergeCourseGroup', () => {
  const group = (label: string, name: string): CourseDefinitionGroup => ({
    label,
    courses: [
      {
        name,
        kind: 'grade',
        stages: [],
        constraints: [],
        trophies: [],
        release: true,
        source: { format: 'table', legacyGrade: false },
      },
    ],
  });

  test('appends a new label and replaces an existing one in place', () => {
    const groups = [group('A', 'a1'), group('B', 'b1')];
    expect(mergeCourseGroup(groups, group('C', 'c1')).map((g) => g.label)).toEqual(['A', 'B', 'C']);
    const replaced = mergeCourseGroup(groups, group('A', 'a2'));
    expect(replaced.map((g) => [g.label, g.courses[0]!.name])).toEqual([
      ['A', 'a2'],
      ['B', 'b1'],
    ]);
    expect(groups[0]!.courses[0]!.name).toBe('a1');
  });
});

describe('importCourseTable', () => {
  test('reads a table page into one labelled group', async () => {
    const pages: Record<string, string> = {
      'https://example.com/t/table.html': '<meta name="bmstable" content="header.json">',
      'https://example.com/t/header.json': JSON.stringify({
        name: 'Example',
        course: [[{ name: 'ex0', md5: [MD5_A] }]],
      }),
    };
    const imported = await importCourseTable('https://example.com/t/table.html', async (url) => pages[url]!);
    expect(imported.headerURL).toBe('https://example.com/t/header.json');
    expect(imported.group).toMatchObject({ label: 'Example', kind: 'difficulty-table' });
    expect(imported.group.courses.map((course) => course.name)).toEqual(['ex0']);
  });

  test('reads a table that only lists charts, with its symbol and levels', async () => {
    const header = '{"name":"Songs","symbol":"★","data_url":"data.json","level_order":[1,2]}';
    const imported = await importCourseTable('https://example.com/h.json', async () => header);
    expect(imported).toMatchObject({
      dataURL: 'https://example.com/data.json',
      symbol: '★',
      levelOrder: ['1', '2'],
      group: { label: 'Songs', courses: [] },
    });
  });

  test('rejects a table with neither courses nor a song list', async () => {
    await expect(importCourseTable('https://example.com/h.json', async () => '{"name":"Empty"}')).rejects.toThrow(
      /no chart/u,
    );
  });

  test('describes a blocked fetch with what to do instead', () => {
    expect(describeCourseTableImportError(new TypeError('Failed to fetch'))).toMatch(/drop it here/u);
    expect(describeCourseTableImportError(new Error('HTTP 404'))).toBe('Course table import failed: HTTP 404');
  });
});

describe('fetchCourseTableText', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('fetches a cross-origin table through the same-origin proxy and a same-origin one directly', async () => {
    vi.stubGlobal('location', { href: 'https://play.example/' });
    const fetch = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchCourseTableText('https://table.example/sl/table.html')).resolves.toBe('{}');
    expect(fetch).toHaveBeenLastCalledWith(
      'https://play.example/__url-load-proxy?url=https%3A%2F%2Ftable.example%2Fsl%2Ftable.html',
    );
    await fetchCourseTableText('https://play.example/tables/header.json');
    expect(fetch).toHaveBeenLastCalledWith('https://play.example/tables/header.json');
  });

  test('rejects a failed response with its status', async () => {
    vi.stubGlobal('location', { href: 'https://play.example/' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('bad gateway', { status: 502 })),
    );
    await expect(fetchCourseTableText('https://table.example/h.json')).rejects.toThrow(
      'HTTP 502 for https://table.example/h.json',
    );
  });
});

describe('createCachedCourseTableFetchText', () => {
  const DAY = 24 * 60 * 60 * 1000;

  function setup() {
    const store = createMemoryRemoteStore();
    const calls: Array<{ url: string; cache: RequestCache | undefined }> = [];
    let body = 'v1';
    let failing = false;
    const fetchText = async (url: string, init?: RequestInit) => {
      calls.push({ url, cache: init?.cache });
      if (failing) throw new TypeError('Failed to fetch');
      return body;
    };
    const sources: string[] = [];
    let nowMs = 0;
    const reader = (refreshedSince?: number) =>
      createCachedCourseTableFetchText({
        store,
        fetchText,
        now: () => nowMs,
        onRead: (_url, source) => sources.push(source),
        ...(refreshedSince !== undefined ? { refreshedSince } : {}),
      });
    return {
      calls,
      sources,
      reader,
      setBody: (next: string) => (body = next),
      setFailing: (next: boolean) => (failing = next),
      setNow: (next: number) => (nowMs = next),
    };
  }

  test('asks a table’s site once a day, as a revalidation', async () => {
    const h = setup();
    expect(await h.reader()('https://t.example/h.json')).toBe('v1');
    h.setBody('v2');
    h.setNow(DAY - 1);
    expect(await h.reader()('https://t.example/h.json')).toBe('v1');
    h.setNow(DAY);
    expect(await h.reader()('https://t.example/h.json')).toBe('v2');
    expect(h.calls).toEqual([
      { url: 'https://t.example/h.json', cache: 'no-cache' },
      { url: 'https://t.example/h.json', cache: 'no-cache' },
    ]);
    expect(h.sources).toEqual(['network', 'cache', 'network']);
  });

  test('asks again after a reload, and keeps the kept copy while the site is down', async () => {
    const h = setup();
    await h.reader()('https://t.example/h.json');
    h.setBody('v2');
    h.setNow(10);
    expect(await h.reader(10)('https://t.example/h.json')).toBe('v2');
    h.setFailing(true);
    h.setNow(20);
    expect(await h.reader(20)('https://t.example/h.json')).toBe('v2');
    expect(h.sources).toEqual(['network', 'network', 'stale']);
  });
});

describe('saved table headers', () => {
  const header = JSON.stringify({
    name: 'Insane',
    course: [[{ name: 'Dan 1', md5: [MD5_A], constraint: ['grade_mirror'] }]],
  });

  test('isTableHeaderFilePath matches header.json in any folder', () => {
    expect(isTableHeaderFilePath('tables/insane/header.json')).toBe(true);
    expect(isTableHeaderFilePath('HEADER.JSON')).toBe(true);
    expect(isTableHeaderFilePath('skin/play.json')).toBe(false);
  });

  test('readTableHeaderFile reads the courses under the table name', () => {
    const group = readTableHeaderFile(header, 'insane');
    expect(group).toMatchObject({ label: 'Insane', kind: 'difficulty-table' });
    expect(group?.courses.map((course) => course.name)).toEqual(['Dan 1']);
    expect(readTableHeaderFile(JSON.stringify({ symbol: '★', course: JSON.parse(header).course }), 'x')?.label).toBe(
      '★',
    );
    expect(readTableHeaderFile(JSON.stringify({ course: JSON.parse(header).course }), 'insane')?.label).toBe('insane');
  });

  test('readTableHeaderFile leaves files that are not table headers with courses', () => {
    expect(readTableHeaderFile('not json', 'x')).toBeUndefined();
    expect(readTableHeaderFile('[1]', 'x')).toBeUndefined();
    expect(readTableHeaderFile(JSON.stringify({ name: 'No courses' }), 'x')).toBeUndefined();
  });
});
