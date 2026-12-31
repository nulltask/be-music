import { describe, expect, test } from 'vite-plus/test';
import { pageInfo, parseListCursor } from './list-page.ts';

const id = '00000000-0000-4000-8000-000000000001';

describe('parseListCursor', () => {
  test('reads the creation time and ID', () => {
    expect(parseListCursor(`12.${id}`)).toEqual({ time: 12, id });
    expect(parseListCursor(undefined)).toBeUndefined();
  });

  test.each(['', 'nope', `x.${id}`, '12.', `12.${id}0`])('refuses %j', (cursor) => {
    expect(() => parseListCursor(cursor)).toThrow('The search parameters are invalid.');
  });
});

describe('pageInfo', () => {
  const base = { size: 2, total: 5, previous: null, last: { time: 12, id } };

  test('leads on from the first page', () => {
    expect(pageInfo({ ...base, skipped: 0, shown: 2, paged: false })).toEqual({
      total: 5,
      page: 1,
      pages: 3,
      paged: false,
      previousCursor: null,
      nextCursor: `12.${id}`,
    });
  });

  test('ends at the last page', () => {
    const previous = { time: 20, id };
    expect(pageInfo({ ...base, skipped: 4, shown: 1, paged: true, previous })).toMatchObject({
      page: 3,
      previousCursor: `20.${id}`,
      nextCursor: null,
    });
  });

  test('is one page when there is nothing', () => {
    const empty = pageInfo({ ...base, total: 0, skipped: 0, shown: 0, paged: false, last: undefined });
    expect(empty).toMatchObject({ page: 1, pages: 1, nextCursor: null });
  });
});
