import { sha256Hex } from '@be-music/shared-utils/hash';
import { defaultStorage, type StorageKey } from '../player-storage.ts';
import { currentLibraryOwner, storageKey, UNVERIFIED_OWNER } from './library-owner.ts';

// Only an explicit registration supplies a date. Never infer it from a cache read or folder scan.
function key(url: string): StorageKey {
  return storageKey('be-music.source-added:', sha256Hex(url));
}

export function recordSourceAddition(url: string, addedAt: number | undefined): void {
  if (currentLibraryOwner() === UNVERIFIED_OWNER || !currentLibraryOwner()) return;
  try {
    if (addedAt === undefined) defaultStorage()?.removeItem(key(url));
    else defaultStorage()?.setItem(key(url), String(addedAt));
  } catch {
    // Registration still works when browser storage is blocked.
  }
}

export function sourceAddedAt(url: string): number | undefined {
  if (currentLibraryOwner() === UNVERIFIED_OWNER || !currentLibraryOwner()) return;
  try {
    const value = Number(defaultStorage()?.getItem(key(url)));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}
