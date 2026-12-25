/**
 * What the preview recipe reads (`PREVIEW_OGG_RECIPE`): a chart and the sounds it plays, as one stream, so the video
 * Container receives them in one command however many there are. The stream is a line of JSON that lists each file's
 * path and size, then the files' bytes one after another in that order. The Durable Object writes it
 * (`previewInput`) and `container/render-preview.ts` reads it (`parsePreviewInputHeader`).
 */

/** A file of a preview's input: where the draft has it, and where the Durable Object reads it from. */
export interface PreviewInputFile {
  path: string;
  key: string;
  size: number;
}

/** A file as the input's first line lists it, with where its bytes start in the whole input. */
export interface PreviewInputEntry {
  path: string;
  size: number;
  offset: number;
}

/** The longest first line that is read: some thousand paths of a few hundred bytes. */
export const MAX_PREVIEW_HEADER_BYTES = 8 * 1024 * 1024;

/** Small files read from storage ahead of the one being sent: with one request each, the requests are the wait. */
const READ_AHEAD_FILES = 6;
/** The largest file read ahead, whole; a larger one is passed on as it arrives, so memory holds only a few small ones. */
const READ_AHEAD_FILE_BYTES = 1024 * 1024;

type ReadFile = (
  key: string,
) => Promise<{ size: number; body: ReadableStream<Uint8Array>; arrayBuffer(): Promise<ArrayBuffer> } | null>;

async function* previewInputChunks(files: readonly PreviewInputFile[], read: ReadFile): AsyncGenerator<Uint8Array> {
  yield new TextEncoder().encode(`${JSON.stringify(files.map(({ path, size }) => ({ path, size })))}\n`);
  const open = async (file: PreviewInputFile) => {
    const object = await read(file.key);
    if (object === null) throw new Error(`The stored file ${file.path} is missing from the artifacts.`);
    if (object.size === file.size) return object;
    await object.body.cancel();
    throw new Error(`The stored file ${file.path} is ${object.size} bytes, not ${file.size}.`);
  };
  const ahead = new Map<number, Promise<Uint8Array>>();
  for (const [index, file] of files.entries()) {
    for (let next = index; next < Math.min(index + READ_AHEAD_FILES, files.length); next += 1) {
      if (ahead.has(next) || files[next]!.size > READ_AHEAD_FILE_BYTES) continue;
      const bytes = open(files[next]!).then(async (object) => new Uint8Array(await object.arrayBuffer()));
      // Awaited when its turn comes; a failure of an earlier file first must not leave it unhandled.
      bytes.catch(() => undefined);
      ahead.set(next, bytes);
    }
    const small = ahead.get(index);
    if (small !== undefined) {
      yield await small;
      ahead.delete(index);
      continue;
    }
    const reader = (await open(file)).body.getReader();
    try {
      for (let part = await reader.read(); !part.done; part = await reader.read()) yield part.value;
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }
}

/**
 * The input of a preview as a stream over `files`, the chart first, each read with `read` as its turn comes. The
 * stream fails when a file is missing or has another size than the one listed.
 */
export function previewInput(files: readonly PreviewInputFile[], read: ReadFile): ReadableStream<Uint8Array> {
  const chunks = previewInputChunks(files, read);
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const next = await chunks.next();
        if (next.done === true) controller.close();
        else controller.enqueue(next.value);
      },
      async cancel() {
        await chunks.return(undefined);
      },
    },
    { highWaterMark: 0 },
  );
}

/**
 * Reads the first line of a preview's input from its first bytes, the whole input being `totalBytes` long. Throws when
 * it is not a list of files whose bytes fill the rest exactly: an input cut short is not rendered.
 */
export function parsePreviewInputHeader(head: Uint8Array, totalBytes: number): PreviewInputEntry[] {
  const end = head.indexOf(0x0a);
  if (end < 0) throw new Error('The preview input has no list of files.');
  const listed: unknown = JSON.parse(new TextDecoder().decode(head.subarray(0, end)));
  if (!Array.isArray(listed) || listed.length === 0) throw new Error('The preview input lists no files.');
  let offset = end + 1;
  const entries = listed.map((file: unknown) => {
    const { path, size } = (file ?? {}) as { path?: unknown; size?: unknown };
    if (typeof path !== 'string' || !Number.isSafeInteger(size) || (size as number) < 0) {
      throw new Error('The preview input lists a file without a path or a size.');
    }
    const entry = { path, size: size as number, offset };
    offset += entry.size;
    return entry;
  });
  if (offset !== totalBytes) throw new Error(`The preview input is ${totalBytes} bytes, not ${offset}.`);
  return entries;
}
