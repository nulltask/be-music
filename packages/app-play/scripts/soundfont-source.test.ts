import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { keptSourceFile, resolveSoundFontSource, sha256Of } from './soundfont-source.ts';

const BYTES = new Uint8Array([1, 2, 3, 4]);
const SOURCE = { name: 'A Font 1.0', url: 'https://example.test/font.sf2', sha256: sha256Of(BYTES) };

function answering(bytes: Uint8Array, status = 200): typeof fetch {
  return vi.fn(async () => new Response(bytes.slice().buffer, { status })) as unknown as typeof fetch;
}

describe('SoundFont source', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'be-music-soundfont-source-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test('downloads the release once and reads the kept copy afterwards', async () => {
    const fetch = answering(BYTES);
    const folder = join(dir, 'nested');
    const file = await resolveSoundFontSource(folder, SOURCE, { fetch });
    expect(file).toBe(keptSourceFile(folder, SOURCE));
    expect(new Uint8Array(await readFile(file))).toEqual(BYTES);

    expect(await resolveSoundFontSource(folder, SOURCE, { fetch })).toBe(file);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test('downloads again over a kept copy that is not the release', async () => {
    await writeFile(keptSourceFile(dir, SOURCE), new Uint8Array([9]));
    const fetch = answering(BYTES);
    const file = await resolveSoundFontSource(dir, SOURCE, { fetch });
    expect(new Uint8Array(await readFile(file))).toEqual(BYTES);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test('refuses a download that is not the release and keeps nothing', async () => {
    await expect(resolveSoundFontSource(dir, SOURCE, { fetch: answering(new Uint8Array([9])) })).rejects.toThrow(
      /is not A Font 1\.0/u,
    );
    await expect(resolveSoundFontSource(dir, SOURCE, { fetch: answering(BYTES, 404) })).rejects.toThrow(
      /answered 404/u,
    );
    await expect(readFile(keptSourceFile(dir, SOURCE))).rejects.toThrow();
  });
});
