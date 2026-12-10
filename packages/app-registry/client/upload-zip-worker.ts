import { unzipSync } from 'fflate';

export type UnpackedZIP = { files: [string, Blob][] } | { error: string };

async function unpack(file: File): Promise<UnpackedZIP> {
  try {
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) => !entry.name.endsWith('/') && !entry.name.startsWith('__MACOSX/'),
    });
    return { files: Object.entries(entries).map(([path, bytes]) => [path, new Blob([bytes])]) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

addEventListener('message', (event: MessageEvent<File>) => {
  void unpack(event.data).then((result) => postMessage(result));
});
