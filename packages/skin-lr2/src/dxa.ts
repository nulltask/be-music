/**
 * DxLib DXA archive reader (V3 layout) — used by the LR2 default theme to ship `*.lr2font` + `*.tga` font assets.
 *
 * Reverse-engineered from `DxaDecode.exe` (LR2 bundled tool):
 *
 * - **Cipher** — XOR with a 12-byte rolling key. The key is derived from the password by `KeyCreate` at RVA `0x401010`;
 *   when the password is NULL (LR2's default) the source bytes are all `0xAA`, then twelve byte-mangling transforms
 *   produce {@link DXA_DEFAULT_KEY}.
 * - **Header** (24 bytes, V3) — `DX` magic + version 3 + flags + five DWORDs pointing at the file/name/dir tables.
 * - **File-entry size** is 44 bytes: name address, attributes, 3 × FILETIME, data head, data size, compressed size.
 * - **Compression** — DxLib's marker-byte LZSS variant. Decoder ported from RVA `0x4015b0..0x4016fc`. See {@link
 *   decompress}.
 *
 * Browser-side path: {@link openDxaArchive} decrypts the directory + file tables and lists the entries. The payload of
 * an entry is decrypted and decompressed when it is read (one with `pressDataSize === 0xFFFFFFFF` ships raw and is only
 * decrypted). A theme can pack gigabytes of textures of which a play uses a few, so nothing is unpacked ahead of use.
 *
 * Limitation: only V3 / default-key archives are supported. LR2 encodes its theme bundles without a `-K` password so
 * this covers the common case.
 */

/** Single file extracted from a DXA archive. */
export interface DxaFile {
  /** Forward-slash separated path inside the archive. */
  path: string;
  /** Raw bytes (already decrypted + decompressed). */
  data: Uint8Array;
}

export interface DxaArchive {
  files: DxaFile[];
  /** DXA major version (3). */
  version: number;
}

/** A DXA archive whose files are still packed. */
export interface OpenDxaArchive {
  files: DxaArchivedFile[];
  /** DXA major version (3). */
  version: number;
}

/** Videos keep the bytes read, as the player tells a video it has already converted by them. */
const VIDEO_PATH = /\.(?:mp4|m4v|webm|ogv|mpg|mpeg|m1v|m2v|wmv|avi)$/iu;

/**
 * A file in a DXA archive, unpacked each time it is read. It stands in a skin's file map as a dropped file does:
 * `arrayBuffer` gives its bytes, empty when the archive is damaged there.
 */
export class DxaArchivedFile {
  /** Forward-slash separated path inside the archive. */
  public readonly path: string;
  private readonly archive: Uint8Array;
  private readonly key: ReadonlyArray<number>;
  private readonly start: number;
  private readonly storedSize: number;
  /** The size the payload decompresses to; `undefined` for one stored raw. */
  private readonly unpackedSize: number | undefined;
  private kept: Uint8Array | undefined;

  public constructor(
    path: string,
    source: { readonly archive: Uint8Array; readonly key: ReadonlyArray<number> },
    payload: { readonly start: number; readonly storedSize: number; readonly unpackedSize?: number },
  ) {
    this.path = path;
    this.archive = source.archive;
    this.key = source.key;
    this.start = payload.start;
    this.storedSize = payload.storedSize;
    this.unpackedSize = payload.unpackedSize;
  }

  public get name(): string {
    return this.path.slice(this.path.lastIndexOf('/') + 1);
  }

  /** The file's bytes, or `undefined` when its payload is damaged. */
  public read(): Uint8Array | undefined {
    if (this.kept !== undefined) return this.kept;
    const stored = decrypt(this.archive, this.start, this.start + this.storedSize, this.key);
    const bytes = this.unpackedSize === undefined ? stored : decompress(stored, this.unpackedSize);
    if (VIDEO_PATH.test(this.path)) this.kept = bytes;
    return bytes;
  }

  public async arrayBuffer(): Promise<ArrayBuffer> {
    // `read` always makes a buffer of its own that holds the file's bytes alone.
    return (this.read()?.buffer as ArrayBuffer | undefined) ?? new ArrayBuffer(0);
  }
}

/**
 * 12-byte XOR key for `Key = DxLib_KeyCreate(NULL)`. Source bytes are all `0xAA` (the V3 default), then each key byte
 * is mangled per the routine at DxaDecode.exe RVA `0x4010C5..0x401158`.
 *
 * Reference transforms: - key[0] = ~0xAA = 0x55 - key[1] = swap_nibbles(0xAA) = 0xAA - key[2] = 0xAA ^ 0x8A = 0x20 -
 * key[3] = ~swap_nibbles(0xAA) = 0x55 - key[4] = ~0xAA = 0x55 - key[5] = 0xAA ^ 0xAC = 0x06 - key[6] = ~0xAA = 0x55 -
 * key[7] = ~rot_r3(0xAA) = ~0x55 = 0xAA - key[8] = rot_l3(0xAA) = 0x55 - key[9] = 0xAA ^ 0x7F = 0xD5 - key[10] =
 * swap_nibbles(0xAA) ^ 0xD6 = 0x7C - key[11] = 0xAA ^ 0xCC = 0x66
 */
const DXA_DEFAULT_KEY: ReadonlyArray<number> = [0x55, 0xaa, 0x20, 0x55, 0x55, 0x06, 0x55, 0xaa, 0x55, 0xd5, 0x7c, 0x66];

const DXA_KEY_LENGTH = 12;
const DXA_HEADER_SIZE = 24;
const DXA_FILE_ENTRY_SIZE = 44;
const DXA_DIR_ENTRY_SIZE = 16;
const DXA_ATTR_DIRECTORY = 0x10;
const DXA_PRESS_UNCOMPRESSED = 0xffffffff;
const DXA_MAGIC_BYTE_0 = 0x44; // 'D'
const DXA_MAGIC_BYTE_1 = 0x58; // 'X'

/**
 * Reads a DXA archive (LR2 default-key encrypted, V3 layout) into individual files. Returns `undefined` when the header
 * magic is wrong (unsupported password / version) or when one of the tables is malformed.
 *
 * Every file is unpacked here, and one whose payload is damaged is left out; {@link openDxaArchive} unpacks a file when
 * it is read.
 */
export function readDxaArchive(
  bytes: Uint8Array,
  key: ReadonlyArray<number> = DXA_DEFAULT_KEY,
): DxaArchive | undefined {
  const archive = openDxaArchive(bytes, key);
  if (archive === undefined) return undefined;
  const files: DxaFile[] = [];
  for (const file of archive.files) {
    const data = file.read();
    if (data !== undefined) files.push({ path: file.path, data });
  }
  return { files, version: archive.version };
}

/** Lists the files of a DXA archive without unpacking them; `undefined` where {@link readDxaArchive} gives it. */
export function openDxaArchive(
  bytes: Uint8Array,
  key: ReadonlyArray<number> = DXA_DEFAULT_KEY,
): OpenDxaArchive | undefined {
  if (bytes.length < DXA_HEADER_SIZE) return undefined;
  if (key.length !== DXA_KEY_LENGTH) return undefined;
  const header = decrypt(bytes, 0, DXA_HEADER_SIZE, key);
  if (header[0] !== DXA_MAGIC_BYTE_0 || header[1] !== DXA_MAGIC_BYTE_1) {
    return undefined;
  }
  const version = header[2]!;
  if (version !== 3) return undefined;
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const headSize = view.getUint32(4, true);
  const dataHead = view.getUint32(8, true);
  const fileNameTableHead = view.getUint32(12, true);
  const fileTableRel = view.getUint32(16, true);
  const directoryTableRel = view.getUint32(20, true);
  if (headSize === 0 || fileNameTableHead + headSize > bytes.length || dataHead > bytes.length) {
    return undefined;
  }
  // The tables lie together from the names to the end of the archive.
  const tables = decrypt(bytes, fileNameTableHead, bytes.length, key);
  const ctx: WalkContext = {
    source: { archive: bytes, key },
    tables,
    view: new DataView(tables.buffer, tables.byteOffset, tables.byteLength),
    fileTable: fileTableRel,
    directoryTable: directoryTableRel,
    dataHead,
    walked: new Set(),
  };
  const files: DxaArchivedFile[] = [];
  walkDirectory(ctx, 0, '', files);
  return { files, version };
}

/**
 * The bytes from `start` to `end` decrypted, in a buffer of their own. The cipher XORs each byte with the key byte of its
 * place in the archive; four at a time, as an archive holds hundreds of megabytes.
 */
function decrypt(bytes: Uint8Array, start: number, end: number, key: ReadonlyArray<number>): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes.subarray(start, end));
  const turned = Uint8Array.from({ length: DXA_KEY_LENGTH }, (_, index) => key[(start + index) % DXA_KEY_LENGTH]!);
  const [first, second, third] = new Uint32Array(turned.buffer) as unknown as [number, number, number];
  const words = new Uint32Array(out.buffer, 0, Math.floor(out.length / DXA_KEY_LENGTH) * 3);
  for (let index = 0; index < words.length; index += 3) {
    words[index] = words[index]! ^ first;
    words[index + 1] = words[index + 1]! ^ second;
    words[index + 2] = words[index + 2]! ^ third;
  }
  for (let index = words.length * 4; index < out.length; index += 1) {
    out[index] = out[index]! ^ turned[index % DXA_KEY_LENGTH]!;
  }
  return out;
}

/**
 * Iterates the entries of a file map, opens every `.dxa` archive, and yields the virtual `{path, file}` entries its
 * contents should appear at in the flat file map.
 *
 * Naming rule: a DXA at `Play/parts/common.dxa` exposes inner `default.dds` at `Play/parts/common/default.dds` —
 * the directory the DXA lives in, plus the DXA's basename minus extension, plus the inner file's path. This matches
 * how LR2 transparently treats DXAs as folders during asset lookup.
 *
 * Designed for use during {@link loadLR2ThemeSkinsFromFiles}'s shared-files preparation step: callers pass the file
 * map (with on-disk entries) and add the yielded `(path, file)` pairs back into the SAME map, taking care to skip
 * paths that already exist on disk (= prefer the real file when both are present). The function itself doesn't write
 * to the map — it just yields candidates so the caller can apply its own write-vs-skip policy.
 *
 * Failures are silent — a malformed DXA produces no entries, callers don't have to special-case it.
 */
export function* openDxaArchivesAsFlatFiles(
  files: Iterable<readonly [path: string, bytes: Uint8Array]>,
  key?: ReadonlyArray<number>,
): Generator<{ path: string; file: DxaArchivedFile }> {
  for (const [path, bytes] of files) {
    if (!path.toLowerCase().endsWith('.dxa')) continue;
    const archive = openDxaArchive(bytes, key);
    if (!archive) continue;
    // `Play/parts/common.dxa` → directory `Play/parts`, stem `common`.
    const lastSlash = path.lastIndexOf('/');
    const directory = lastSlash >= 0 ? path.slice(0, lastSlash) : '';
    const baseWithExt = lastSlash >= 0 ? path.slice(lastSlash + 1) : path;
    const stem = baseWithExt.replace(/\.dxa$/iu, '');
    const prefix = directory === '' ? `${stem}/` : `${directory}/${stem}/`;
    for (const file of archive.files) {
      yield { path: `${prefix}${file.path}`, file };
    }
  }
}

interface WalkContext {
  /** The archive as it lies on disk, which the payloads are read from. */
  source: { readonly archive: Uint8Array; readonly key: ReadonlyArray<number> };
  /** The decrypted tables. The offsets below are into them. */
  tables: Uint8Array;
  view: DataView;
  fileTable: number;
  directoryTable: number;
  /** Where the payloads start in the archive. */
  dataHead: number;
  /** The directories walked, by the offset of their entry. */
  walked: Set<number>;
}

function walkDirectory(
  ctx: WalkContext,
  directoryEntryOffset: number,
  pathPrefix: string,
  files: DxaArchivedFile[],
): void {
  // A directory has one parent, so only a damaged archive leads to the same one again, and would do so without end.
  if (ctx.walked.has(directoryEntryOffset)) return;
  ctx.walked.add(directoryEntryOffset);
  const dir = readDirectoryEntry(ctx.view, ctx.directoryTable + directoryEntryOffset);
  if (!dir) return;
  for (let index = 0; index < dir.fileCount; index += 1) {
    const entryOffset = ctx.fileTable + dir.fileHead + index * DXA_FILE_ENTRY_SIZE;
    const entry = readFileEntry(ctx.view, entryOffset);
    // Past the end of the table: the entries that follow lie even further, however many a damaged directory claims.
    if (!entry) break;
    // Skip the implicit "self" entry (the root directory's own file-table slot). It has `nameAddress=0` and the
    // directory attribute set; recursing into it would loop forever.
    if (entry.isDirectory && entry.nameAddress === 0 && pathPrefix === '') {
      continue;
    }
    const name = readFileName(ctx.tables, entry.nameAddress);
    if (name === '') continue;
    const fullPath = pathPrefix === '' ? name : `${pathPrefix}/${name}`;
    if (entry.isDirectory) {
      walkDirectory(ctx, entry.dataHead, fullPath, files);
      continue;
    }
    // `entry.dataSize` is the unpacked length, `entry.pressDataSize` the on-disk length of a compressed payload.
    const raw = entry.pressDataSize === DXA_PRESS_UNCOMPRESSED;
    const start = ctx.dataHead + entry.dataHead;
    const storedSize = raw ? entry.dataSize : entry.pressDataSize;
    if (start + storedSize > ctx.source.archive.length) continue;
    files.push(
      new DxaArchivedFile(
        fullPath,
        ctx.source,
        raw ? { start, storedSize } : { start, storedSize, unpackedSize: entry.dataSize },
      ),
    );
  }
}

interface DirEntry {
  fileHead: number;
  fileCount: number;
}

function readDirectoryEntry(view: DataView, offset: number): DirEntry | undefined {
  if (offset + DXA_DIR_ENTRY_SIZE > view.byteLength) return undefined;
  // V3 DirEntry: [0..3] DirectoryAddress, [4..7] ParentDirectoryAddress, [8..11] FileNum, [12..15] FileHead.
  const fileNum = view.getUint32(offset + 8, true);
  const fileHead = view.getUint32(offset + 12, true);
  return { fileHead, fileCount: fileNum };
}

interface FileEntry {
  nameAddress: number;
  attributes: number;
  dataSize: number;
  dataHead: number;
  pressDataSize: number;
  isDirectory: boolean;
}

function readFileEntry(view: DataView, offset: number): FileEntry | undefined {
  if (offset + DXA_FILE_ENTRY_SIZE > view.byteLength) return undefined;
  // V3 FileEntry layout (44 bytes): [0..3] NameAddress (offset into FileNameTable) [4..7] Attributes (DWORD; bit 4 =
  // directory, 0x20 = archive) [8..15] CreationTime (FILETIME) — ignored [16..23] LastAccessTime (FILETIME) — ignored
  // [24..31] LastWriteTime (FILETIME) — ignored [32..35] DataHead (offset within data area, or directory index)
  // [36..39] DataSize (uncompressed bytes) [40..43] PressDataSize (compressed bytes; 0xFFFFFFFF = uncompressed)
  const nameAddress = view.getUint32(offset, true);
  const attributes = view.getUint32(offset + 4, true);
  const dataHead = view.getUint32(offset + 32, true);
  const dataSize = view.getUint32(offset + 36, true);
  const pressDataSize = view.getUint32(offset + 40, true);
  return {
    nameAddress,
    attributes,
    dataSize,
    dataHead,
    pressDataSize,
    isDirectory: (attributes & DXA_ATTR_DIRECTORY) !== 0,
  };
}

const sjisDecoder = (() => {
  try {
    return new TextDecoder('shift-jis', { fatal: false });
  } catch {
    return new TextDecoder('utf-8', { fatal: false });
  }
})();

function readFileName(bytes: Uint8Array, offset: number): string {
  // V3 FileName entry: WORD packNum + WORD reserved + packNum*4 bytes upper-case packed name + null-terminated
  // original-case name. The upper-case packed table is for case-insensitive lookup; we ignore it and read the original
  // name only.
  if (offset + 4 > bytes.length) return '';
  const packNum = bytes[offset]! | (bytes[offset + 1]! << 8);
  const nameStart = offset + 4 + packNum * 4;
  let end = nameStart;
  while (end < bytes.length && bytes[end] !== 0) end += 1;
  if (end === nameStart) return '';
  return sjisDecoder.decode(bytes.subarray(nameStart, end));
}

/**
 * The most bytes one stored byte can stand for: a back-reference of three bytes copies up to 8,195. A damaged size beyond
 * it is not worth the gigabytes it asks for.
 */
const MAX_UNPACKED_RATIO = 2_732;

/** From this length on, copying a back-reference as a block costs less than a loop over its bytes. */
const BLOCK_COPY_LENGTH = 32;

/**
 * Decompresses a DxLib V3 payload. Reverse-engineered from DxaDecode.exe RVA `0x4015b0..0x4016fc`.
 *
 * Payload layout: - `[0..3]` — uncompressed size (DWORD LE) - `[4..7]` — `unused` slot (matches `pressDataSize` in the
 * file entry; the decoder ignores it) - `[8]` — keycode (the marker byte chosen by the encoder to be rare in input) -
 * `[9..]` — body
 *
 * Body codec — each input byte is either: - **Literal** (`byte != keycode`): output byte verbatim. - **Marker** (`byte
 * == keycode`): the next byte is a code byte. If `code == keycode` the marker is escaped (output `keycode` literally).
 * Otherwise it's a back-reference: - If `code > keycode`, decrement `code` (so `code` skips over the keycode value). -
 * Length is encoded as a 5-bit low part (`code >> 3`) plus an optional 8-bit high part (1 extra byte when `code &
 * 0x04`). Combine the parts FIRST, then add the +4 base offset: - `lengthBits = code >> 3` - If `code & 0x04`: read 1
 * more byte; `lengthBits |= ext << 5`. - `length = lengthBits + 4` The "combine then +4" order is critical — applying
 * `+4` to the low 5 bits before OR'ing the extension would overflow into bit 5 whenever `code >> 3 >= 28`, corrupting
 * the extension byte's lowest bit and silently truncating the decoded output. (We hit this bug on the LR2 default
 * theme's `barfnt.dxa` font textures: the .lr2font itself decoded fine but every `font_NN.tga` came out 1500-2000 bytes
 * short.) - Offset format from `code & 0x03`: - `0` — read 1 byte - `1` — read 2 bytes (WORD LE) - `2` — read 3 bytes
 * (24-bit LE) - `3` — reuse the previous offset - Bump `offset += 1` (so min offset = 1). - Copy `length` bytes from
 * `out[len - offset]` (handling overlap so a length > offset replicates the head bytes).
 */
function decompress(src: Uint8Array, expectedSize: number): Uint8Array<ArrayBuffer> | undefined {
  if (src.length < 9 || expectedSize > src.length * MAX_UNPACKED_RATIO) return undefined;
  const keycode = src[8]!;
  const out = new Uint8Array(expectedSize);
  let outIdx = 0;
  let p = 9;
  let lastOffset = 0;
  while (outIdx < expectedSize && p < src.length) {
    const b = src[p]!;
    p += 1;
    if (b !== keycode) {
      out[outIdx] = b;
      outIdx += 1;
      continue;
    }
    if (p >= src.length) break;
    let code = src[p]!;
    p += 1;
    if (code === keycode) {
      // Escaped literal of the keycode byte itself.
      out[outIdx] = keycode;
      outIdx += 1;
      continue;
    }
    if (code > keycode) code -= 1;
    // Combine low 5 bits + optional 8-bit extension BEFORE adding the +4 base offset. See the file-header doc comment
    // for why the order matters.
    let length = code >>> 3;
    if ((code & 0x04) !== 0) {
      if (p >= src.length) break;
      length |= src[p]! << 5;
      p += 1;
    }
    length += 4;
    let offset: number;
    const offsetFormat = code & 0x03;
    if (offsetFormat === 0) {
      if (p >= src.length) break;
      offset = src[p]!;
      p += 1;
    } else if (offsetFormat === 1) {
      if (p + 1 >= src.length) break;
      offset = src[p]! | (src[p + 1]! << 8);
      p += 2;
    } else if (offsetFormat === 2) {
      if (p + 2 >= src.length) break;
      offset = src[p]! | (src[p + 1]! << 8) | (src[p + 2]! << 16);
      p += 3;
    } else {
      // Format 3 — reuse the previous offset (no new bytes consumed). Encoder's value-skipping optimization for streaks
      // of same-offset back-references.
      offset = lastOffset;
    }
    offset += 1;
    lastOffset = offset - 1;
    const end = Math.min(outIdx + length, expectedSize);
    let from = outIdx - offset;
    if (from < 0) {
      // Before the first byte lie zeros, which `out` still holds.
      outIdx = Math.min(outIdx - from, end);
      from = 0;
    }
    if (end - outIdx >= BLOCK_COPY_LENGTH) {
      // A run longer than its offset repeats what it has just written: each block copied doubles the next.
      for (let distance = outIdx - from; outIdx < end; distance = outIdx - from) {
        out.copyWithin(outIdx, from, Math.min(outIdx, from + end - outIdx));
        outIdx = Math.min(outIdx + distance, end);
      }
    } else {
      for (; outIdx < end; outIdx += 1, from += 1) out[outIdx] = out[from]!;
    }
  }
  if (outIdx !== expectedSize) return undefined;
  return out;
}
