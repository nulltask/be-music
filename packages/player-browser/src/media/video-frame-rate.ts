/**
 * The frame rate a video file has of its own, which `#VIDEOf/s` and `#VIDEODLY` count in. A `<video>` element does not
 * tell it, so it is read from the file's headers: AVI and MPEG-1 / 2 here, which old charts ship and mediabunny does not
 * read, and the containers a browser plays through mediabunny.
 */

/** How much of the file the headers are looked for in. */
const HEAD_BYTES = 1 << 20;
/** Packets the rate of a container without a rate field is averaged over. */
const SAMPLED_PACKETS = 240;

/** ISO/IEC 13818-2 table 6-4, `frame_rate_code` 1 to 8. */
const MPEG_FRAME_RATES = [24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60];

/** The frame rate in the first bytes of an AVI file or an MPEG-1 / 2 stream; `undefined` for anything else. */
export function parseVideoFrameRate(head: Uint8Array): number | undefined {
  const rate = isAVI(head) ? parseAVIFrameRate(head) : parseMPEGFrameRate(head);
  return rate !== undefined && Number.isFinite(rate) && rate > 0 ? rate : undefined;
}

/** The frame rate of `file`, or `undefined` when its headers do not tell. */
export async function readVideoFrameRate(file: Blob | Uint8Array): Promise<number | undefined> {
  const blob = file instanceof Blob ? file : new Blob([file as Uint8Array<ArrayBuffer>]);
  const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const parsed = parseVideoFrameRate(new Uint8Array(await blob.slice(0, HEAD_BYTES).arrayBuffer()));
    if (parsed !== undefined) return parsed;
    const track = await input.getPrimaryVideoTrack();
    const rate = (await track?.computePacketStats(SAMPLED_PACKETS))?.averagePacketRate;
    return rate !== undefined && Number.isFinite(rate) && rate > 0 ? rate : undefined;
  } catch {
    // Not a container mediabunny reads.
    return undefined;
  } finally {
    input.dispose();
  }
}

function isAVI(head: Uint8Array): boolean {
  return matches(head, 0, 'RIFF') && matches(head, 8, 'AVI ');
}

function matches(bytes: Uint8Array, offset: number, text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

/** `dwRate / dwScale` of the video stream's `strh`, else `dwMicroSecPerFrame` of the file's `avih`. */
function parseAVIFrameRate(head: Uint8Array): number | undefined {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  let fromFileHeader: number | undefined;
  for (let offset = 12; offset + 36 <= head.length; offset += 1) {
    if (fromFileHeader === undefined && matches(head, offset, 'avih')) {
      fromFileHeader = 1_000_000 / view.getUint32(offset + 8, true);
    }
    if (matches(head, offset, 'strh') && matches(head, offset + 8, 'vids')) {
      const scale = view.getUint32(offset + 28, true);
      const rate = view.getUint32(offset + 32, true);
      if (scale > 0 && rate > 0) return rate / scale;
    }
  }
  return fromFileHeader;
}

/** The rate of the first sequence header, with the factor an MPEG-2 sequence extension after it gives. */
function parseMPEGFrameRate(head: Uint8Array): number | undefined {
  const sequence = findStartCode(head, 0, 0xb3);
  if (sequence === undefined || sequence + 8 > head.length) return undefined;
  const rate = MPEG_FRAME_RATES[(head[sequence + 7]! & 15) - 1];
  if (rate === undefined) return undefined;
  const extension = findStartCode(head, sequence + 4);
  if (extension === undefined || head[extension + 3] !== 0xb5 || head[extension + 4]! >> 4 !== 1) return rate;
  const factors = head[extension + 9] ?? 0;
  return (rate * (((factors >> 5) & 3) + 1)) / ((factors & 31) + 1);
}

/** Where the next start code (`00 00 01`, of `code` when given) begins at or after `from`. */
function findStartCode(bytes: Uint8Array, from: number, code?: number): number | undefined {
  for (let offset = from; offset + 3 < bytes.length; offset += 1) {
    if (bytes[offset] !== 0 || bytes[offset + 1] !== 0 || bytes[offset + 2] !== 1) continue;
    if (code === undefined || bytes[offset + 3] === code) return offset;
  }
  return undefined;
}
