import { unzipSync } from 'fflate';
import { zipModifiedTimes } from '../src/drafts/modified-time.ts';

/** Each file's path, bytes and the `ModifiedAt` time its entry records, if any. */
export type UnpackedZIP = { files: [string, Blob, string | undefined][] } | { error: string };

async function unpack(file: File): Promise<UnpackedZIP> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const entries = unzipSync(bytes, {
      filter: (entry) => !entry.name.endsWith('/') && !entry.name.startsWith('__MACOSX/'),
    });
    const times = zipModifiedTimes(bytes);
    return {
      files: Object.entries(entries).map(([path, entry]) => [path, new Blob([entry]), times.get(path)]),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

addEventListener('message', (event: MessageEvent<File>) => {
  void unpack(event.data).then((result) => postMessage(result));
});
