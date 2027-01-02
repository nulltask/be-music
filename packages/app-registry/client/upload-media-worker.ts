import { chartPathsToRead } from '../src/scan/analyze.ts';
import { unreferencedMedia } from '../src/scan/unreferenced-media.ts';

/** The paths of a pick, with the files' sizes and bytes; only the charts' bytes are read. */
export type MediaRequest = { path: string; file: Blob }[];
/** The sounds, images and videos no chart of the pick names. */
export type MediaResult = { unreferenced: string[] } | { error: string };

async function find(files: MediaRequest): Promise<MediaResult> {
  try {
    const readable = chartPathsToRead(files.map(({ path, file }) => ({ path, size: file.size })));
    const chartBytes = new Map<string, Uint8Array>();
    for (const { path, file } of files) {
      if (readable.has(path)) chartBytes.set(path, new Uint8Array(await file.arrayBuffer()));
    }
    return {
      unreferenced: unreferencedMedia(
        files.map(({ path }) => path),
        chartBytes,
      ),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

addEventListener('message', (event: MessageEvent<MediaRequest>) => {
  void find(event.data).then((result) => postMessage(result));
});
