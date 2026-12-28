/// <reference types="@cloudflare/workers-types" />

// Files the player reads from the R2 bucket instead of Workers Static Assets: the ffmpeg.wasm core, which is over the
// 25 MiB a static asset may have, and the default SoundFont of KaleidBeat `.bmd` charts (`/soundfont/<file>`), which is
// built in the deploy workflow and kept out of the repository (docs/adr/0057-bmd-synthesis.md).

/** Where the player, the terminal player and the offline renderer fetch the default SoundFont. */
export const SOUND_FONT_PREFIX = '/soundfont/';

/**
 * The bucket key of the SoundFont served at `pathname`, or `undefined` when the path does not name one: only a file
 * directly under `/soundfont/`, so a request cannot reach the bucket's other objects.
 */
export function soundFontBucketKey(pathname: string): string | undefined {
  if (!pathname.startsWith(SOUND_FONT_PREFIX)) return undefined;
  const name = pathname.slice(SOUND_FONT_PREFIX.length);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:sfe|sf2|sf3)$/.test(name)) return undefined;
  return `soundfont/${name}`;
}

/** Where the player fetches the ffmpeg.wasm core. */
export const FFMPEG_CORE_PREFIX = '/ffmpeg-core/';

/**
 * The bucket key of the core file served at `pathname`, or `undefined` when the path does not name one: only the two
 * files of a version, `/ffmpeg-core/<version>/ffmpeg-core.{js,wasm}`, so a request cannot reach the bucket's other
 * objects. The earlier paths without a version still map to the objects uploaded for them: a page opened, or an app
 * installed, before the version was in the path asks for those.
 */
export function ffmpegCoreBucketKey(pathname: string): string | undefined {
  const match = /^\/ffmpeg-core\/(\d[0-9A-Za-z.-]*\/)?(ffmpeg-core\.(?:js|wasm))$/.exec(pathname);
  if (match === null) return undefined;
  const [, version, name] = match;
  return version === undefined ? name : `ffmpeg-core/${version}${name}`;
}

/**
 * Answers a `GET` or `HEAD` with the bucket object `key`, cached for good: every file served this way is named or
 * pinned by its version, so its bytes never change.
 */
export async function serveBucketFile(
  request: Request,
  bucket: R2Bucket,
  key: string,
  contentType: string | undefined,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const object = await bucket.get(key);
  if (object === null) {
    return new Response('Not Found', { status: 404 });
  }
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  if (contentType) {
    headers.set('content-type', contentType);
  }
  headers.set('content-length', String(object.size));
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  // The page lives on the same origin as this Worker, but state the policy explicitly. A client that is not a browser
  // (the terminal player, the offline renderer) is not bound by it.
  headers.set('cross-origin-resource-policy', 'same-origin');
  return new Response(request.method === 'HEAD' ? null : object.body, { headers });
}
