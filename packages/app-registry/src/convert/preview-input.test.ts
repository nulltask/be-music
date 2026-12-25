import { describe, expect, test } from 'vite-plus/test';
import { parsePreviewInputHeader, previewInput, type PreviewInputFile } from './preview-input.ts';

const MIB = 1024 * 1024;

/** A storage of `contents` by key that counts the reads in flight. */
function storage(contents: Record<string, Uint8Array>) {
  const state = { reads: [] as string[], inFlight: 0, maxInFlight: 0 };
  const read = async (key: string) => {
    state.reads.push(key);
    const bytes = contents[key];
    if (bytes === undefined) return null;
    state.inFlight += 1;
    state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    await new Promise((resolve) => setTimeout(resolve, 1));
    state.inFlight -= 1;
    const blob = new Blob([new Uint8Array(bytes)]);
    return { size: bytes.length, body: blob.stream(), arrayBuffer: () => blob.arrayBuffer() };
  };
  return { state, read };
}

const collect = async (stream: ReadableStream<Uint8Array>) =>
  new Uint8Array(await new Response(stream as ReadableStream<Uint8Array<ArrayBuffer>>).arrayBuffer());
const filled = (size: number, value: number) => new Uint8Array(size).fill(value);
const fileOf = (path: string, key: string, size: number): PreviewInputFile => ({ path, key, size });

describe('previewInput', () => {
  test('lists the files and holds their bytes in order, large ones between small ones and empty ones', async () => {
    const contents: Record<string, Uint8Array> = {
      chart: filled(12, 1),
      large: filled(3 * MIB, 2),
      empty: new Uint8Array(0),
    };
    const files = [
      fileOf('曲/a.bms', 'chart', 12),
      fileOf('曲/bgm.wav', 'large', 3 * MIB),
      fileOf('e.wav', 'empty', 0),
    ];
    for (let index = 0; index < 20; index += 1) {
      contents[`small-${index}`] = filled(100 + index, 10 + index);
      files.push(fileOf(`曲/s ${index}.ogg`, `small-${index}`, 100 + index));
    }
    const { state, read } = storage(contents);
    const input = await collect(previewInput(files, read));
    const entries = parsePreviewInputHeader(input, input.length);
    expect(entries.map(({ path, size }) => ({ path, size }))).toEqual(files.map(({ path, size }) => ({ path, size })));
    for (const [index, entry] of entries.entries()) {
      expect(input.slice(entry.offset, entry.offset + entry.size)).toEqual(contents[files[index]!.key]);
    }
    // Each file is read once, a few at a time.
    expect(state.reads).toHaveLength(files.length);
    expect(new Set(state.reads).size).toBe(files.length);
    expect(state.maxInFlight).toBeGreaterThan(1);
    expect(state.maxInFlight).toBeLessThanOrEqual(6);
  });

  test('fails when a file is gone or has another size', async () => {
    const { read } = storage({ chart: filled(12, 1), short: filled(3, 1) });
    const chart = fileOf('a.bms', 'chart', 12);
    await expect(collect(previewInput([chart, fileOf('b.wav', 'gone', 4)], read))).rejects.toThrow('b.wav is missing');
    await expect(collect(previewInput([chart, fileOf('c.wav', 'short', 4)], read))).rejects.toThrow('3 bytes, not 4');
  });
});

describe('parsePreviewInputHeader', () => {
  const head = (text: string) => new TextEncoder().encode(text);

  test('refuses an input that is cut short or longer than it says', () => {
    const line = '[{"path":"a.bms","size":4}]\n';
    expect(parsePreviewInputHeader(head(line), line.length + 4)).toEqual([
      { path: 'a.bms', size: 4, offset: line.length },
    ]);
    expect(() => parsePreviewInputHeader(head(line), line.length + 3)).toThrow('bytes, not');
    expect(() => parsePreviewInputHeader(head(line), line.length + 5)).toThrow('bytes, not');
  });

  test('refuses a first line that lists no files', () => {
    expect(() => parsePreviewInputHeader(head('[{"path":"a.bms"'), 16)).toThrow('no list');
    expect(() => parsePreviewInputHeader(head('[]\n'), 3)).toThrow('lists no files');
    expect(() => parsePreviewInputHeader(head('[{"path":"a.bms","size":-1}]\n'), 29)).toThrow(
      'without a path or a size',
    );
    expect(() => parsePreviewInputHeader(head('[{"size":1}]\n'), 14)).toThrow('without a path or a size');
  });
});
