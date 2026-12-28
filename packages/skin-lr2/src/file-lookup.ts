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
import { peekLR2SkinInformationType } from './paths.ts';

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

const informationTypes = new WeakMap<LR2SkinFileEntry, { readonly type: number | undefined }>();

/**
 * The `#INFORMATION` type a `.lr2skin` of a skin's file map declares ({@link peekLR2SkinInformationType}). It is kept
 * with the entry: a theme load looks for each of its dozen skins among all of them, and one in a DXA archive is unpacked
 * at every read.
 */
export function readLR2SkinInformationType(entry: LR2SkinFileEntry | undefined): number | undefined {
  if (entry === undefined) return undefined;
  const kept = informationTypes.get(entry);
  if (kept !== undefined) return kept.type;
  const bytes = readLR2FileBytes(entry);
  if (bytes === undefined) return undefined;
  const type = peekLR2SkinInformationType(bytes);
  informationTypes.set(entry, { type });
  return type;
}

export async function readFilesIntoBytesMap(
  files: ReadonlyArray<LR2SkinInputFile>,
  options: ReadFilesIntoEntryMapOptions = {},
): Promise<Map<string, LR2SkinFileEntry>> {
  return readFilesIntoEntryMap(files, options);
}
