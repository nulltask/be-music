import { describe, expect, it } from 'vite-plus/test';
import type { LibraryEntry } from '@be-music/player-skin-sdk';
import { listScope } from './select-scope.ts';

const folder: LibraryEntry = { kind: 'folder', folder: { label: 'F', charts: [] } };
const course = { kind: 'course', course: { id: 'c' } } as unknown as LibraryEntry;

describe('listScope', () => {
  it('names search results, folders at the root and in a folder of folders, else charts', () => {
    expect(listScope('abc', 'F', [folder])).toBe('SEARCH RESULTS');
    expect(listScope(undefined, undefined, [folder])).toBe('FOLDERS');
    expect(listScope(undefined, 'Registry', [folder, folder])).toBe('FOLDERS');
    expect(listScope(undefined, 'Dan', [course])).toBe('CHARTS');
    expect(listScope(undefined, 'Empty', [])).toBe('CHARTS');
  });
});
