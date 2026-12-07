import { describe, expect, test } from 'vite-plus/test';
import { parseSubscriptionTarget } from '../library/subscriptions.ts';
import { compilationSearchText, editionDigest, parseGrantTarget } from './rules.ts';

const ID = '018bcfe5-6800-7000-8000-000000000010';
const OTHER = '018bcfe5-6800-7000-8000-000000000011';

describe('parseGrantTarget', () => {
  test('names all public Compilations or one', () => {
    expect(parseGrantTarget('public')).toEqual({ scope: 'public_compilations' });
    expect(parseGrantTarget(ID)).toEqual({ scope: 'specific_compilation', compilationId: ID });
    expect(parseGrantTarget('PUBLIC')).toBeUndefined();
    expect(parseGrantTarget(ID.toUpperCase())).toBeUndefined();
  });
});

describe('editionDigest', () => {
  const entries = [
    { releaseId: ID, chartIds: null },
    { releaseId: OTHER, chartIds: [ID] },
  ];
  const base = { compilationId: ID, revision: 1, title: 'Pack', entries };

  test('is stable and follows order, selection and revision', () => {
    expect(editionDigest(base)).toMatch(/^[0-9a-f]{64}$/);
    expect(editionDigest({ ...base, entries: [...entries] })).toBe(editionDigest(base));
    expect(editionDigest({ ...base, entries: [...entries].reverse() })).not.toBe(editionDigest(base));
    expect(editionDigest({ ...base, entries: [entries[0]!, { releaseId: OTHER, chartIds: null }] })).not.toBe(
      editionDigest(base),
    );
    expect(editionDigest({ ...base, revision: 2 })).not.toBe(editionDigest(base));
  });
});

describe('compilationSearchText', () => {
  test('normalizes as Track search does', () => {
    expect(compilationSearchText('starter-pack', '  ＢＭＳ  Starter\tPack ')).toBe('starter-pack bms starter pack');
  });
});

describe('parseSubscriptionTarget', () => {
  test('accepts the subscribable kinds with an ID', () => {
    expect(parseSubscriptionTarget('compilation', ID)).toEqual({ kind: 'compilation', id: ID });
    expect(parseSubscriptionTarget('bemuse', ID)).toBeUndefined();
    expect(parseSubscriptionTarget('artist', 'ann')).toBeUndefined();
  });
});
