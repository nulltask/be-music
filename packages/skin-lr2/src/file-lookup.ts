import {
  asLoadedFileEntryBytes,
  findCaseInsensitiveMapPath,
  loadFileEntryBytes,
  lookupCaseInsensitiveMapEntry,
  readFilesIntoEntryMap,
  type AssetFileEntry,
  type ReadFilesIntoEntryMapOptions,
} from '@be-music/shared-utils/core';
import { DxaArchivedFile } from './dxa.ts';

export interface LR2SkinInputFile {
  readonly name: string;
  readonly webkitRelativePath?: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type LR2SkinFileEntry = AssetFileEntry<LR2SkinInputFile>;

export function findCaseInsensitivePath(
  files: ReadonlyMap<string, LR2SkinFileEntry>,
  candidate: string,
): string | undefined {
  return findCaseInsensitiveMapPath(files, candidate);
}

export function lookupBytesCaseInsensitive(
  files: ReadonlyMap<string, LR2SkinFileEntry>,
  candidate: string,
): LR2SkinFileEntry | undefined {
  return lookupCaseInsensitiveMapEntry(files, candidate);
}

export async function loadAssetBytes(entry: LR2SkinFileEntry | undefined): Promise<Uint8Array | undefined> {
  return loadFileEntryBytes(entry);
}

/**
 * The bytes of an entry of a skin's file map: those read with the theme, or a file of a DXA archive, unpacked here. It is
 * `undefined` for a file still to be read from the drop (a theme's audio) and for a damaged one in an archive.
 */
export function readLR2FileBytes(entry: LR2SkinFileEntry | undefined): Uint8Array | undefined {
  return entry instanceof DxaArchivedFile ? entry.read() : asLoadedFileEntryBytes(entry);
}

export async function readFilesIntoBytesMap(
  files: ReadonlyArray<LR2SkinInputFile>,
  options: ReadFilesIntoEntryMapOptions = {},
): Promise<Map<string, LR2SkinFileEntry>> {
  return readFilesIntoEntryMap(files, options);
}
