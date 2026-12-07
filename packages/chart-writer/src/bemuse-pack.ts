import { md5HexOfBytes } from '@be-music/shared-utils/hash';

/**
 * The largest payload the official packer puts in one chunk (`max` in bemuse-tools `packer.js`). A file larger than
 * this gets a chunk of its own and is never split.
 */
export const BEMUSE_CHUNK_MAX_BYTES = 1_474_560;

const MAGIC = new TextEncoder().encode('BEMUSEPACK');

export interface BemusePackInput {
  /** The name a chart's `#WAV` resolves to (Bemuse looks names up lower-cased). */
  name: string;
  bytes: Uint8Array;
}

/** `assets/metadata.json`: where each file sits in which chunk (docs/bemuse-spec.md). */
export interface BemuseAssetMetadata {
  files: { name: string; ref: [number, number, number] }[];
  refs: { path: string; hash: string }[];
}

export interface BemuseChunk {
  /** `<group>.<seq>.<md5-8>.bemuse`, relative to `metadata.json`. */
  path: string;
  /** MD5 of the payload only, as `refs[].hash`; the player caches a chunk only when it matches. */
  hash: string;
  bytes: Uint8Array;
}

export interface BemusePackOptions {
  /** The chunk group, `ogg` for the keysounds as the official tools name it. */
  group?: string;
  maxChunkBytes?: number;
}

/**
 * Writes one `.bemuse` chunk: `BEMUSEPACK`, a UInt32LE metadata length, the metadata (empty, as the official tools
 * write it) and the payload.
 */
export function writeBemuseChunk(payload: Uint8Array, metadata: Uint8Array = new Uint8Array(0)): Uint8Array {
  const bytes = new Uint8Array(14 + metadata.length + payload.length);
  bytes.set(MAGIC, 0);
  new DataView(bytes.buffer).setUint32(10, metadata.length, true);
  bytes.set(metadata, 14);
  bytes.set(payload, 14 + metadata.length);
  return bytes;
}

/**
 * Packs files into `.bemuse` chunks the way bemuse-tools does: largest first, each into the current chunk until the
 * next would pass the limit (next fit), chunks numbered from 1, named by their payload's MD5. Ties in size keep the
 * names' order, so the same files always pack the same. `refs[].size` is not written, as the official packer does not.
 * Names that collide when lower-cased are refused: Bemuse would load only one of them.
 */
export function packBemuseAssets(
  files: readonly BemusePackInput[],
  options: BemusePackOptions = {},
): { metadata: BemuseAssetMetadata; chunks: BemuseChunk[] } {
  const group = options.group ?? 'ogg';
  const max = options.maxChunkBytes ?? BEMUSE_CHUNK_MAX_BYTES;
  const seen = new Map<string, string>();
  for (const file of files) {
    const key = file.name.toLowerCase();
    const other = seen.get(key);
    if (other !== undefined)
      throw new Error(`Bemuse cannot tell ${other} from ${file.name}: names differ only in case.`);
    seen.set(key, file.name);
  }
  const sorted = [...files].sort(
    (a, b) => b.bytes.length - a.bytes.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  const groups: BemusePackInput[][] = [];
  let current: BemusePackInput[] = [];
  let size = 0;
  for (const file of sorted) {
    if (size > 0 && size + file.bytes.length > max) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(file);
    size += file.bytes.length;
  }
  if (current.length > 0) groups.push(current);

  const metadata: BemuseAssetMetadata = { files: [], refs: [] };
  const chunks: BemuseChunk[] = [];
  groups.forEach((members, index) => {
    const payload = new Uint8Array(members.reduce((sum, file) => sum + file.bytes.length, 0));
    let offset = 0;
    for (const file of members) {
      payload.set(file.bytes, offset);
      metadata.files.push({ name: file.name, ref: [index, offset, offset + file.bytes.length] });
      offset += file.bytes.length;
    }
    const hash = md5HexOfBytes(payload);
    const path = `${group}.${index + 1}.${hash.slice(0, 8)}.bemuse`;
    metadata.refs.push({ path, hash });
    chunks.push({ path, hash, bytes: writeBemuseChunk(payload) });
  });
  return { metadata, chunks };
}
