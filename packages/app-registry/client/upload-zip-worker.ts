import { unzipEntries } from '@be-music/shared-utils/zip';
import { zipModifiedTimes } from '../src/drafts/modified-time.ts';
import { isSystemMetadata } from '../src/scan/system-metadata.ts';

/** Each file's path, bytes and the `ModifiedAt` time its entry records, if any. */
export type UnpackedZIP = { files: [string, Blob, string | undefined][] } | { error: string };
/** The paths of a ZIP's files, read without unpacking them. */
export type ListedZIP = { names: string[] } | { error: string };
export interface ZIPRequest {
  zip: Blob;
  listOnly?: boolean;
}

/** Folders and the metadata macOS and Windows add are not files of a BMS. */
const isFile = ({ name }: { name: string }) => !name.endsWith('/') && !isSystemMetadata(name);

async function unpack({ zip, listOnly = false }: ZIPRequest): Promise<UnpackedZIP | ListedZIP> {
  try {
    const bytes = new Uint8Array(await zip.arrayBuffer());
    if (listOnly) {
      const names: string[] = [];
      unzipEntries(bytes, (entry) => {
        if (isFile(entry)) names.push(entry.name);
        return false;
      });
      return { names };
    }
    const entries = unzipEntries(bytes, isFile);
    const times = zipModifiedTimes(bytes);
    return {
      files: entries.map(({ name, rawName, bytes: file }) => [name, new Blob([file]), times.get(rawName)]),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

addEventListener('message', (event: MessageEvent<ZIPRequest>) => {
  void unpack(event.data).then((result) => postMessage(result));
});
