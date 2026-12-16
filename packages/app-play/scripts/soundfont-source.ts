// The source release the default SoundFont is built from, kept in a folder between builds so that it is downloaded
// from its author's repository once (scripts/sync-soundfont.ts).

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The release to fetch: where it is, and what its bytes must hash to. */
export interface SoundFontSource {
  readonly name: string;
  readonly url: string;
  readonly sha256: string;
}

export function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The kept copy's path: named after the hash, so another release never reads as this one. */
export function keptSourceFile(dir: string, source: SoundFontSource): string {
  return join(dir, `${source.sha256}.sf2`);
}

/**
 * The path of the source release in `dir`: the kept copy when its SHA-256 matches, or else a new download, which is
 * checked and kept for the next build. A download that is not the pinned release is refused and not kept.
 */
export async function resolveSoundFontSource(
  dir: string,
  source: SoundFontSource,
  options: { fetch?: typeof fetch; log?: (message: string) => void } = {},
): Promise<string> {
  const log = options.log ?? (() => {});
  const file = keptSourceFile(dir, source);
  const kept = await readFile(file).catch(() => undefined);
  if (kept !== undefined) {
    if (sha256Of(kept) === source.sha256) {
      log(`using the kept ${source.name} (${file})`);
      return file;
    }
    log(`the kept ${file} is not ${source.name}; downloading it again`);
  }
  log(`downloading ${source.name}`);
  const response = await (options.fetch ?? fetch)(source.url);
  if (!response.ok) throw new Error(`${source.url} answered ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const sha256 = sha256Of(bytes);
  if (sha256 !== source.sha256) {
    throw new Error(`${source.url} is not ${source.name}: its SHA-256 is ${sha256}, not ${source.sha256}.`);
  }
  await mkdir(dir, { recursive: true });
  // Written under another name first, so that an interrupted run leaves no half file under the final one.
  const partial = `${file}.${process.pid}.partial`;
  await writeFile(partial, bytes);
  await rename(partial, file);
  return file;
}
