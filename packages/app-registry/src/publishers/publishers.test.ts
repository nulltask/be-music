import { describe, expect, test } from 'vite-plus/test';
import { base64URL } from './invitations.ts';
import { RESERVED_ORGANIZATION_SLUGS, organizationSlugSchema } from './organizations.ts';
import { containsPattern, isUniqueViolation, page, parseSearchQuery } from './publishers.ts';
import * as v from 'valibot';

describe('containsPattern', () => {
  test('takes LIKE wildcards and the escape character literally', () => {
    expect(containsPattern('a_b%c\\d')).toBe('%a\\_b\\%c\\\\d%');
  });
});

describe('page', () => {
  test('returns the cursor of the next page only when there is one', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(page(rows, 2)).toEqual({ items: [{ id: 'a' }, { id: 'b' }], nextCursor: 'b' });
    expect(page(rows, 3)).toEqual({ items: rows, nextCursor: null });
  });
});

describe('parseSearchQuery', () => {
  test('reads the limit as a number and refuses anything out of range', () => {
    expect(parseSearchQuery({ q: ' x ', limit: '10' })).toEqual({ q: 'x', limit: 10 });
    expect(() => parseSearchQuery({ limit: '0' })).toThrow('search parameters');
    expect(() => parseSearchQuery({ cursor: 'nope' })).toThrow('search parameters');
  });
});

describe('isUniqueViolation', () => {
  test('finds the constraint error through wrapping causes', () => {
    const d1 = new Error('D1_ERROR: UNIQUE constraint failed: publishers.kind, publishers.slug');
    expect(isUniqueViolation(new Error('Failed query', { cause: d1 }))).toBe(true);
    expect(isUniqueViolation(new Error('FOREIGN KEY constraint failed'))).toBe(false);
    expect(isUniqueViolation('UNIQUE constraint failed')).toBe(false);
  });
});

describe('organizationSlugSchema', () => {
  test('accepts lowercase names with single hyphens and refuses reserved ones', () => {
    for (const slug of ['abc', 'team-1', 'a1b2c3']) expect(v.is(organizationSlugSchema, slug)).toBe(true);
    for (const slug of ['ab', '-ab', 'ab-', 'a--b', 'Team', 'a_b', 'a'.repeat(41)]) {
      expect(v.is(organizationSlugSchema, slug)).toBe(false);
    }
    for (const slug of RESERVED_ORGANIZATION_SLUGS) expect(v.is(organizationSlugSchema, slug)).toBe(false);
  });
});

describe('base64URL', () => {
  test('encodes without padding in the URL-safe alphabet', () => {
    expect(base64URL(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe('-__-');
    expect(base64URL(new Uint8Array(32))).toHaveLength(43);
  });
});
