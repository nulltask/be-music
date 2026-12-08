import type { LibraryEntry } from '@be-music/player-skin-sdk';

/**
 * What the list shows, as its header names it: search results, the folders of the root or of a folder of folders, or
 * the charts (or courses) of a folder.
 */
export function listScope(
  searchQuery: string | undefined,
  folderLabel: string | undefined,
  entries: readonly LibraryEntry[],
): 'SEARCH RESULTS' | 'CHARTS' | 'FOLDERS' {
  if (searchQuery) return 'SEARCH RESULTS';
  if (!folderLabel) return 'FOLDERS';
  return entries.length > 0 && entries.every((entry) => entry.kind === 'folder') ? 'FOLDERS' : 'CHARTS';
}
