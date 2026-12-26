/**
 * The MIME type a `<video>` element is told for a BGA file. A browser picks its demuxer by this type, so it has to
 * name what the bytes are: a file may carry another format than its path says (`_bga.mpg` resolved to `_bga.mp4`, or
 * a Registry profile delivering a converted WebM under the chart's `.mpg` path).
 */

/** Bytes to hand to {@link sniffVideoMIMEType}. */
export const VIDEO_SNIFF_BYTES = 12;

/** The container the first bytes of a file show: WebM / Matroska (EBML), MP4 family (`ftyp`) or Ogg. */
export function sniffVideoMIMEType(head: Uint8Array): string | undefined {
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return 'video/webm';
  }
  if (head.length >= 12 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) {
    // `ftyp` with the QuickTime brand is a `.mov`; every other brand plays as MP4.
    const brand = String.fromCharCode(head[8]!, head[9]!, head[10]!, head[11]!);
    return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  if (head.length >= 4 && head[0] === 0x4f && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53) {
    return 'video/ogg';
  }
  return undefined;
}

/** The type a path's extension names, for a file whose first bytes do not show one. */
export function guessVideoMIMEType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.ogv') || lower.endsWith('.ogg')) return 'video/ogg';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  // Older BMS archives sometimes ship `.mpg` / `.mpeg` / `.m1v` / `.m2v` / `.avi` / `.wmv` — modern browsers won't
  // decode those so the video element will fire `error` and `loadVideoTexture` returns `undefined`. We still tag a
  // sensible MIME type so the rare browser-supported codec works.
  if (/\.(?:mpe?g|m[12]v)$/u.test(lower)) return 'video/mpeg';
  return 'video/mp4';
}

/** The type of a video file: what its first bytes show, else what its path names. */
export async function videoMIMETypeOf(path: string, file: Blob): Promise<string> {
  const head = new Uint8Array(await file.slice(0, VIDEO_SNIFF_BYTES).arrayBuffer());
  return sniffVideoMIMEType(head) ?? guessVideoMIMEType(path);
}
