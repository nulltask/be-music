import { percentDecoded } from '@be-music/service-web-theme';
import { blobSize, readBlob } from '../storage/blob-read.ts';
import { addOnSourceAvailable } from '../drafts/add-ons.ts';
import { Hono } from 'hono';
import type { AppContext, AppEnv } from '../context.ts';
import { INERT_HEADERS } from '../http/inert-headers.ts';
import { Problem } from '../http/problem.ts';
import { publicRead } from '../http/public-read.ts';
import { blobKey } from '../prepare/run.ts';
import { archiveSizeOf, archiveStream, readArchiveIndex, type ArchiveIndex } from '../prepare/archive-run.ts';
import { ORIGINAL_ARCHIVE_MEDIA_TYPE } from '../prepare/original-archive.ts';
import {
  loadPackageArchive,
  PACKAGE_ARCHIVE_FORMATS,
  packageArchiveDigest,
  packageArchiveLayout,
  packageArchiveStream,
} from '../packages/archive.ts';
import { ARCHIVE_ALLOWED, isArchiveRole } from './archive-rights.ts';
import type { Row } from '../db/rows.ts';

/** A byte range of a file: `offset` and `length` within its size. */
export interface ByteRange {
  offset: number;
  length: number;
}

/**
 * The range a `Range` header asks of a file of `size` bytes (RFC 9110 section 14): `null` for the whole file (no
 * header, a unit other than bytes, several ranges, or a malformed one, all of which a server may ignore), `'unsatisfiable'`
 * for a range that starts past the end (416).
 */
export function parseByteRange(header: string | undefined, size: number): ByteRange | null | 'unsatisfiable' {
  if (header === undefined) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (match === null) return null;
  const [, first = '', last = ''] = match;
  if (first === '' && last === '') return null;
  if (first === '') {
    const suffix = Number(last);
    if (suffix === 0) return 'unsatisfiable';
    const length = Math.min(suffix, size);
    return { offset: size - length, length };
  }
  const offset = Number(first);
  if (offset >= size) return 'unsatisfiable';
  const end = last === '' ? size - 1 : Math.min(Number(last), size - 1);
  if (end < offset) return null;
  return { offset, length: end - offset + 1 };
}

/** Whether an `If-None-Match` header matches the strong ETag `etag`. */
export function etagMatches(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  if (header.trim() === '*') return true;
  return header.split(',').some((candidate) => candidate.trim().replace(/^W\//, '') === etag);
}

/**
 * How long a client or cache may reuse a public file before checking again: short, so a takedown takes effect soon
 * (docs/registry-spec.md section 9.2).
 */
export const PUBLIC_MAX_AGE_SECONDS = 60;

/** Headers every published file carries: embeddable in any page, never run, not cached for long. */
const contentHeaders = (contentType: string, etag: string) => ({
  'content-type': contentType,
  etag,
  'accept-ranges': 'bytes',
  'cache-control': `public, max-age=${PUBLIC_MAX_AGE_SECONDS}`,
  'cross-origin-resource-policy': 'cross-origin',
  ...INERT_HEADERS,
});

/**
 * The `Content-Disposition` that saves a file as `name`: the name in UTF-8 (RFC 6266 and 8187), and an ASCII one
 * beside it for clients that read only that. Path separators, quotes and control characters never reach either.
 */
export function attachmentDisposition(name: string): string {
  let cleaned = '';
  for (let i = 0; i < name.length; i += 1) {
    const code = name.charCodeAt(i);
    cleaned += code < 0x20 || code === 0x7f || code === 0x2f || code === 0x5c || code === 0x22 ? '_' : name[i];
  }
  const safe = cleaned.trim() || 'download';
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_');
  const encoded = encodeURIComponent(safe).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * Serves `size` bytes as a published file: HEAD, the whole file or one byte range (206, 416), and 304 for a matching
 * `If-None-Match`. `body` gives the bytes of the range asked for, or null when they are gone.
 */
async function serveBytes(
  c: AppContext,
  file: { size: number; etag: string; contentType: string; extraHeaders?: Record<string, string> },
  body: (range: ByteRange | null) => Promise<ReadableStream<Uint8Array> | null>,
): Promise<Response> {
  const headers = new Headers({ ...contentHeaders(file.contentType, file.etag), ...file.extraHeaders });
  if (etagMatches(c.req.header('if-none-match'), file.etag)) return new Response(null, { status: 304, headers });
  // A download resumed after the file changed (a Package's ZIP does) starts over (RFC 9110 section 13.1.5).
  const condition = c.req.header('if-range');
  const resumable = condition === undefined || condition.trim() === file.etag;
  const range = resumable ? parseByteRange(c.req.header('range'), file.size) : null;
  if (range === 'unsatisfiable') {
    headers.set('content-range', `bytes */${file.size}`);
    return new Response(null, { status: 416, headers });
  }
  const status = range === null ? 200 : 206;
  const length = range === null ? file.size : range.length;
  headers.set('content-length', String(length));
  if (range !== null) {
    headers.set('content-range', `bytes ${range.offset}-${range.offset + range.length - 1}/${file.size}`);
  }
  if (c.req.method === 'HEAD') return new Response(null, { status, headers });
  const bytes = await body(range);
  if (bytes === null) throw new Problem(404, 'not-found', 'No such file.');
  return new Response(bytes, { status, headers });
}

/**
 * Serves an R2 object as a published file: HEAD, the whole file or one byte range (206, 416), and 304 for a matching
 * `If-None-Match`.
 */
export async function serveObject(
  c: AppContext,
  key: string,
  contentType: string,
  etagOf: (object: R2Object) => string,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  const bucket = c.env.ARTIFACTS;
  const head = await bucket?.head(key);
  if (bucket === undefined || head === null || head === undefined) throw new Problem(404, 'not-found', 'No such file.');
  return serveBytes(c, { size: head.size, etag: etagOf(head), contentType, extraHeaders }, async (range) => {
    const object = await bucket.get(key, range === null ? {} : { range });
    return object === null ? null : (object.body as ReadableStream<Uint8Array>);
  });
}

/**
 * Serves a ZIP the Registry keeps an index of, made of its files' blobs as it is read (docs/registry-spec.md section
 * 4.4): the same bytes on every request, so a byte range resumes a download as it does for a stored file.
 */
function serveArchive(
  c: AppContext,
  index: ArchiveIndex,
  sha256: string,
  contentType: string,
  extraHeaders: Record<string, string>,
): Promise<Response> {
  const bucket = c.env.ARTIFACTS!;
  return serveBytes(c, { size: archiveSizeOf(index), etag: `"${sha256}"`, contentType, extraHeaders }, async (range) =>
    archiveStream(bucket, blobKey, index, range ?? undefined),
  );
}

/** A Release the content host may serve: published and not private; a taken-down one is gone (410). */
async function servableRelease(c: AppContext, releaseId: string): Promise<{ bemusePrefix: string | null }> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(releaseId)) {
    throw new Problem(404, 'not-found', 'No such file.');
  }
  // Read on every request, never from a cache, so a takedown takes effect at once (section 9.2).
  const row = await c.env.DB.prepare(
    `select state, visibility, bemuse_prefix, held_at, (${addOnSourceAvailable('r')}) as source_available from releases r where id = ?`,
  )
    .bind(releaseId)
    .first<Row<'releases', 'state' | 'visibility' | 'bemuse_prefix' | 'held_at'> & { source_available: number }>();
  if (row === null || row.visibility === 'private') throw new Problem(404, 'not-found', 'No such file.');
  if (row.state !== 'published' || row.held_at !== null || row.source_available !== 1) {
    throw new Problem(410, 'release-taken-down', 'This release was taken down.');
  }
  return { bemusePrefix: row.bemuse_prefix };
}

const BEMUSE_MEDIA_TYPES: Record<string, string> = {
  json: 'application/json; charset=utf-8',
  bemuse: 'application/octet-stream',
  bms: 'text/plain',
  bme: 'text/plain',
  bml: 'text/plain',
};

/** The media type of a path in a Bemuse export, or `undefined` for a path that names no file of one. */
export function bemuseFileMediaType(path: string): string | undefined {
  const segments = path.split('/');
  if (path.length > 1024 || segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return undefined;
  }
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? '';
  return BEMUSE_MEDIA_TYPES[extension];
}

/**
 * The Delivery Worker's routes (docs/registry-spec.md sections 4.6 and 9.2): a published Release's blobs, only those
 * its manifest lists, and its Bemuse export. Everything is public, so any origin may read it.
 */
export function createDeliveryRoutes() {
  const delivery = new Hono<AppEnv>();

  publicRead(delivery, '/releases/:releaseId/files/:sha256', async (c) => {
    const releaseId = c.req.param('releaseId');
    const sha256 = c.req.param('sha256');
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Problem(404, 'not-found', 'No such file.');
    await servableRelease(c, releaseId);
    // A ZIP saves under the track's title; every other file is read by a player.
    const listed = await c.env.DB.prepare(
      `select b.media_type, b.role, t.title from release_blobs b
       join releases r on r.id = b.release_id join distributions d on d.id = r.distribution_id
       join tracks t on t.id = d.track_id
       where b.release_id = ? and b.sha256 = ? and ${ARCHIVE_ALLOWED}
       order by b.role in ('original-archive', 'compact-archive') desc limit 1`,
    )
      .bind(releaseId, sha256)
      .first<Row<'release_blobs', 'media_type' | 'role'> & Row<'tracks', 'title'>>();
    if (listed === null) throw new Problem(404, 'not-found', 'No such file.');
    const fileName = { 'original-archive': `${listed.title}.zip`, 'compact-archive': `${listed.title} (compact).zip` }[
      listed.role
    ];
    const extra: Record<string, string> =
      fileName === undefined ? {} : { 'content-disposition': attachmentDisposition(fileName) };
    // A ZIP is made of its files' blobs; one prepared before the Registry kept indexes is a stored blob.
    const bucket = c.env.ARTIFACTS;
    if (!bucket) throw new Problem(404, 'not-found', 'No such file.');
    const indexOf = async () => (isArchiveRole(listed.role) ? readArchiveIndex(bucket, sha256) : null);
    const index = await indexOf();
    if (index !== null) return serveArchive(c, index, sha256, listed.media_type, extra);
    const key = blobKey(sha256);
    const size = await blobSize(bucket, key);
    // Migration writes the index first. A legacy ZIP can disappear at either HEAD or GET.
    if (size === null) {
      const migrated = await indexOf();
      if (migrated) return serveArchive(c, migrated, sha256, listed.media_type, extra);
      throw new Problem(404, 'not-found', 'No such file.');
    }
    return serveBytes(
      c,
      { size, etag: `"${sha256}"`, contentType: listed.media_type, extraHeaders: extra },
      async (range) => {
        const file = await readBlob(bucket, key, range ?? undefined);
        if (file) return file.body;
        const migrated = await indexOf();
        return migrated && archiveSizeOf(migrated) === size
          ? archiveStream(bucket, blobKey, migrated, range ?? undefined)
          : null;
      },
    );
  });

  // Under /releases/, the one path the content host answers.
  publicRead(delivery, '/releases/packages/:packageId/:format', async (c) => {
    const format = PACKAGE_ARCHIVE_FORMATS.find((name) => `${name}.zip` === c.req.param('format'));
    const bucket = c.env.ARTIFACTS;
    const pkg = format && bucket ? await loadPackageArchive(c.env.DB, c.req.param('packageId'), format) : null;
    if (!bucket || pkg === null) throw new Problem(404, 'not-found', 'No such file.');
    const layout = await packageArchiveLayout(bucket, pkg.sources);
    return serveBytes(
      c,
      {
        size: layout.size,
        etag: `"${await packageArchiveDigest(pkg.sources)}"`,
        contentType: ORIGINAL_ARCHIVE_MEDIA_TYPE,
        extraHeaders: {
          'content-disposition': attachmentDisposition(`${pkg.title}${format === 'compact' ? ' (compact)' : ''}.zip`),
        },
      },
      async (range) => packageArchiveStream(bucket, layout, range ?? undefined),
    );
  });

  publicRead(delivery, '/releases/:releaseId/bemuse/*', async (c) => {
    const releaseId = c.req.param('releaseId');
    const prefix = `/releases/${releaseId}/bemuse/`;
    const path = percentDecoded(c.req.path.slice(prefix.length)) ?? '';
    const mediaType = bemuseFileMediaType(path);
    if (mediaType === undefined) throw new Problem(404, 'not-found', 'No such file.');
    const { bemusePrefix } = await servableRelease(c, releaseId);
    if (bemusePrefix === null) throw new Problem(404, 'not-found', 'No such file.');
    return serveObject(c, `${bemusePrefix}${path}`, mediaType, (object) => object.httpEtag);
  });

  return delivery;
}
