import { describe, expect, test } from 'vite-plus/test';
import { StorageMarks } from './marks.ts';

const hash = (digit: string) => digit.repeat(64);
const object = (digit: string, size = 1) => ({ key: `blobs/${hash(digit)}`, size });

describe('StorageMarks', () => {
  test('is met once every marked blob and every bundle it is a slice of was', () => {
    const marks = new StorageMarks();
    marks.mark(hash('a'));
    marks.needBundle({ key: object('b').key, bundleSize: 8 });
    expect(marks.met).toBe(false);
    expect(marks.meet(object('a'), hash('a'))).toBe(true);
    expect(marks.meet(object('b', 8), hash('b'))).toBe(true);
    expect(marks.meet(object('c'), hash('c'))).toBe(false);
    expect(marks.meet({ key: 'blobs/other', size: 1 }, undefined)).toBeUndefined();
    expect(marks.met).toBe(true);
  });

  test('keeps an archive apart from the files, and asks for none to be met', () => {
    const marks = new StorageMarks();
    marks.mark(hash('a'), true);
    expect([...marks.zips]).toEqual([hash('a')]);
    expect(marks.has(hash('a'))).toBe(true);
    expect(marks.met).toBe(true);
  });

  test('refuses what cannot be verified', () => {
    const marks = new StorageMarks();
    marks.needBundle({ key: object('b').key, bundleSize: 8 });
    const incomplete = 'The Registry could not verify all storage references.';
    expect(() => marks.mark('not a hash')).toThrow(incomplete);
    expect(() => marks.needBundle({ key: object('b').key, bundleSize: 9 })).toThrow(incomplete);
    expect(() => marks.meet(object('b', 7), hash('b'))).toThrow(incomplete);
  });

  test('refuses more marks than its limit', () => {
    const marks = new StorageMarks(1);
    marks.mark(hash('a'));
    marks.mark(hash('a'));
    expect(() => marks.mark(hash('b'), true)).toThrow('The storage report exceeds the reference limit.');
  });
});
