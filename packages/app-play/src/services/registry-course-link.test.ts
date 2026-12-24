import { describe, expect, test, vi } from 'vite-plus/test';
import { openLinkedCourse, readLinkedCourse } from './registry-course-link.ts';
import type { SavedRegistryCourse } from './registry-course-store.ts';
import { releaseLoadFailure } from './release-load-failure.ts';

const link = { issuer: 'https://registry.example', courseId: '018bcfe5-6800-7000-8000-000000000001' };
const published = {
  id: link.courseId,
  name: 'Dan',
  currentRevision: {
    revision: 2,
    courseFingerprint: 'bmcourse0:b',
    definition: { kind: 'grade', stages: [{ sha256: 'a'.repeat(64), title: 'One' }] },
  },
};
const answer =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), { status });
const failureOf = (doFetch: typeof fetch) =>
  readLinkedCourse(link, doFetch).then(
    () => undefined,
    (error: unknown) => releaseLoadFailure(error).kind,
  );

describe('readLinkedCourse', () => {
  test('reads the Course from the Registry the link names, without credentials', async () => {
    const doFetch = vi.fn<typeof fetch>(answer(published));
    expect(await readLinkedCourse(link, doFetch)).toMatchObject({ name: 'Dan', revision: 2 });
    expect(doFetch).toHaveBeenCalledWith(`${link.issuer}/v0/courses/${link.courseId}`, { credentials: 'omit' });
  });

  test('tells why a Course does not open', async () => {
    expect(await failureOf(answer({}, 404))).toBe('not-found');
    // A draft asks who is there first.
    expect(await failureOf(answer({}, 401))).toBe('not-found');
    expect(await failureOf(answer({}, 410))).toBe('taken-down');
    expect(await failureOf(answer({}, 503))).toBe('server');
    expect(await failureOf(answer({ id: link.courseId }))).toBe('invalid');
    expect(await failureOf(() => Promise.reject(new TypeError('Failed to fetch')))).toBe('network');
  });
});

describe('openLinkedCourse', () => {
  const open = (saved: Partial<SavedRegistryCourse>[]) => {
    const noteLinked = vi.fn(() => 'recent-course:dan');
    const lists = {
      added: { loaded: async () => {}, list: () => saved as SavedRegistryCourse[] },
      recent: { loaded: Promise.resolve(), noteLinked },
    };
    return { noteLinked, navigation: openLinkedCourse(link, lists, answer(published)) };
  };

  test('opens a Course not added on the row Recent lists it on', async () => {
    const { noteLinked, navigation } = open([]);
    expect(await navigation).toMatchObject({ focusKey: 'course:recent-course:dan', locate: true });
    expect(noteLinked).toHaveBeenCalledWith(expect.objectContaining({ name: 'Dan' }));
  });

  test('notes nothing when the load was cancelled', async () => {
    const noteLinked = vi.fn(() => 'recent-course:dan');
    const lists = {
      added: { loaded: async () => {}, list: () => [] },
      recent: { loaded: Promise.resolve(), noteLinked },
    };
    const cancelled = () => {
      throw new Error('cancelled');
    };
    await expect(openLinkedCourse(link, lists, answer(published), cancelled)).rejects.toThrow('cancelled');
    expect(noteLinked).not.toHaveBeenCalled();
  });

  test('opens the revision the player added on its own row, and a newer one in Recent', async () => {
    const same = open([{ issuer: link.issuer, courseId: link.courseId, courseFingerprint: 'bmcourse0:b' }]);
    expect((await same.navigation).focusKey).toBe(`course:registry-course:${link.issuer} ${link.courseId}`);
    expect(same.noteLinked).not.toHaveBeenCalled();
    const older = open([{ issuer: link.issuer, courseId: link.courseId, courseFingerprint: 'bmcourse0:a' }]);
    expect((await older.navigation).focusKey).toBe('course:recent-course:dan');
  });
});
