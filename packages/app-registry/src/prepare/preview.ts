import { readStoredManifest } from './stored-manifest.ts';
import { readBlob } from '../storage/blob-read.ts';
import { addOnBaseForRelease, requireAddOnReviewer } from '../drafts/add-ons.ts';
import { serviceOrigins } from '@be-music/service-web-theme';
import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { eq } from 'drizzle-orm';
import type { Actor, AppContext } from '../context.ts';
import { drafts } from '../db/schema.ts';
import { Problem } from '../http/problem.ts';
import { base64URL } from '../publishers/invitations.ts';
import { bemuseFileMediaType } from '../releases/delivery.ts';
import { BEMUSE_SONG_URL, bemuseExportPrefix } from './bemuse-run.ts';
import { blobKey } from './run.ts';
import { latestPrepareJob, loadPrepared, loadPreparedGeneration } from './start.ts';

/** Bemuse opens a single song by its manifest URL (docs/registry-spec.md section 6.4). */
export const BEMUSE_PLAY_URL = 'https://bemuse.ninja/';

/** How long a preview link works: long enough to try every chart, short enough that a shared link soon stops. */
export const PREVIEW_TTL_MS = 60 * 60 * 1000;

interface PreviewClaims {
  /** The draft. */
  d: string;
  /** The preparation whose manifest the preview serves. */
  j: string;
  /** Expiry, Unix milliseconds. */
  e: number;
}

const encoder = new TextEncoder();

/**
 * What a preview token opens: a draft's preparation (`registry-preview`) or a Package's draft
 * (`registry-package-preview`). Each signs with its own key, so a token of one is never valid for the other.
 */
export type PreviewPurpose = 'registry-preview' | 'registry-package-preview';

async function hmacKey(c: AppContext, purpose: PreviewPurpose): Promise<CryptoKey> {
  const secret = c.env.SESSION_SECRET;
  if (secret === undefined || secret === '') throw new Problem(503, 'not-configured', 'Previews are not configured.');
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(`${purpose}:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

const fromBase64URL = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));

/** A preview token for `purpose`: the claims, signed with `SESSION_SECRET`; `e` is when it expires. */
export async function signPreviewToken(
  c: AppContext,
  purpose: PreviewPurpose,
  claims: { e: number } & Record<string, unknown>,
): Promise<string> {
  const body = base64URL(encoder.encode(JSON.stringify(claims)));
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(c, purpose), encoder.encode(body)));
  return `${body}.${base64URL(signature)}`;
}

const signPreview = (c: AppContext, claims: PreviewClaims) => signPreviewToken(c, 'registry-preview', { ...claims });

/**
 * The claims of a token this Registry signed for `purpose` and that has not expired: a token it did not sign is 404,
 * an expired one 410.
 */
export async function verifyPreviewToken<Claims extends { e: number }>(
  c: AppContext,
  purpose: PreviewPurpose,
  token: string,
): Promise<Claims> {
  const gone = new Problem(404, 'not-found', 'No such preview.');
  const match = /^([A-Za-z0-9_-]{1,512})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (match === null) throw gone;
  let valid: boolean;
  try {
    valid = await crypto.subtle.verify(
      'HMAC',
      await hmacKey(c, purpose),
      fromBase64URL(match[2]!),
      encoder.encode(match[1]!),
    );
  } catch {
    throw gone;
  }
  if (!valid) throw gone;
  const claims = JSON.parse(new TextDecoder().decode(fromBase64URL(match[1]!))) as Claims;
  if (claims.e <= c.get('deps').now()) throw new Problem(410, 'preview-expired', 'This preview link expired.');
  return claims;
}

const verifyPreview = (c: AppContext, token: string) => verifyPreviewToken<PreviewClaims>(c, 'registry-preview', token);

export const originOf = (c: AppContext) => c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;

/**
 * A short-lived link to try a prepared draft in the player (docs/registry-spec.md section 3.3): the manifest and its
 * files are served to whoever holds the link, until it expires or the draft changes. Only the draft's authors get one.
 */
export async function createPreview(c: AppContext, actor: Actor, draftId: string) {
  return previewLinks(c, draftId, await loadPrepared(c, actor, draftId));
}

export async function createAddOnReviewPreview(
  c: AppContext,
  actor: Actor,
  trackId: string,
  draftId: string,
  generation: number,
) {
  await requireAddOnReviewer(c, actor, trackId, draftId, generation);
  return previewLinks(c, draftId, await loadPreparedGeneration(c, draftId, generation));
}

async function previewLinks(
  c: AppContext,
  draftId: string,
  { job, manifest }: Awaited<ReturnType<typeof loadPrepared>>,
) {
  const expiresAt = c.get('deps').now() + PREVIEW_TTL_MS;
  const token = await signPreview(c, { d: draftId, j: job.id, e: expiresAt });
  const manifestURL = `${originOf(c)}/preview/${token}/manifest.json`;
  const play = serviceOrigins(new URL(originOf(c)).hostname).play;
  const bemuse = manifest.distributions?.bemuse;
  const bemuseSongURL = bemuse === undefined ? undefined : new URL(bemuse.manifestURL, manifestURL).href;
  return {
    manifestURL,
    playURL: `${play}?release=${encodeURIComponent(manifestURL)}`,
    /** Be-Music Play's embed playing the preview, for the draft page's frame. */
    embedURL: `${play}embed/?release=${encodeURIComponent(manifestURL)}`,
    // Bemuse reads the export from this Registry directly; the preview sends CORS headers for it (section 6.4).
    ...(bemuseSongURL === undefined
      ? {}
      : { bemuseSongURL, bemuseURL: `${BEMUSE_PLAY_URL}?server=${encodeURIComponent(bemuseSongURL)}` }),
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

/** The manifest a live preview serves: its preparation must still be the draft's latest, and the draft READY. */
async function previewManifest(c: AppContext, token: string): Promise<BMSReleaseManifestV0> {
  return (await livePreview(c, token)).manifest;
}

/** A live preview's manifest and the preparation it comes from. */
async function livePreview(
  c: AppContext,
  token: string,
): Promise<{ manifest: BMSReleaseManifestV0; draftId: string; generation: number; jobId: string }> {
  const claims = await verifyPreview(c, token);
  const draft = await c.get('db').query.drafts.findFirst({ where: eq(drafts.id, claims.d) });
  const job = draft === undefined ? undefined : await latestPrepareJob(c, draft.id, draft.generation);
  if (draft?.state !== 'READY' || job?.id !== claims.j || job.reportKey === null) {
    throw new Problem(410, 'preview-expired', 'The draft changed since this preview; open a new one.');
  }
  if (draft.addOnReleaseId !== null && (await addOnBaseForRelease(c.env.DB, draft.addOnReleaseId)) === null) {
    throw new Problem(410, 'preview-expired', 'The main BMS is no longer available.');
  }
  const object = await c.env.ARTIFACTS?.get(job.reportKey);
  if (object === null || object === undefined) throw new Problem(404, 'not-found', 'No such preview.');
  return {
    manifest: await readStoredManifest(object, 'draft'),
    draftId: draft.id,
    generation: draft.generation,
    jobId: job.id,
  };
}

/**
 * Headers of what a preview serves: any page may fetch it (the player is on another origin, and the link is the
 * credential), nothing caches it, and the browser never runs it.
 */
export const previewHeaders = (contentType: string) => ({
  'content-type': contentType,
  'access-control-allow-origin': '*',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; sandbox",
  'referrer-policy': 'no-referrer',
});

export async function servePreviewManifest(c: AppContext, token: string): Promise<Response> {
  const manifest = await previewManifest(c, token);
  return new Response(JSON.stringify(manifest), { headers: previewHeaders('application/json; charset=utf-8') });
}

/**
 * A blob the preview's manifest delivers: a source file with a URL, an asset or a bundle of a profile, or the preview
 * sound or the banner of a chart or of the release.
 */
export async function servePreviewFile(c: AppContext, token: string, sha256: string): Promise<Response> {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Problem(404, 'not-found', 'No such file.');
  const manifest = await previewManifest(c, token);
  const listed =
    manifest.sourceFiles.find((file) => file.sha256 === sha256 && file.url !== undefined)?.mediaType ??
    manifest.profiles
      .flatMap((profile) => profile.assets)
      .find((asset) => asset.blob?.sha256 === sha256 && asset.blob.url.startsWith('files/'))?.blob?.mediaType ??
    manifest.profiles
      .flatMap((profile) => profile.bundles ?? [])
      .find((bundle) => bundle.blob.sha256 === sha256 && bundle.blob.url.startsWith('files/'))?.blob.mediaType ??
    [...manifest.charts, manifest]
      .flatMap(({ presentation }) => [presentation?.preview, presentation?.banner])
      .find((blob) => blob?.sha256 === sha256)?.mediaType;
  if (listed === undefined) throw new Problem(404, 'not-found', 'No such file.');
  const object = c.env.ARTIFACTS && (await readBlob(c.env.ARTIFACTS, blobKey(sha256)));
  if (object === null || object === undefined) throw new Problem(404, 'not-found', 'No such file.');
  return new Response(object.body, {
    headers: { ...previewHeaders(listed), 'content-length': String(object.size) },
  });
}

/**
 * A file of the preview's Bemuse export (`bemuse/bemuse-song.json`, the charts, `assets/…`), when the preparation made
 * one. Paths are checked before they name an R2 key: no `..`, no empty segment, a known file type.
 */
export async function servePreviewBemuseFile(c: AppContext, token: string, path: string): Promise<Response> {
  const notFound = new Problem(404, 'not-found', 'No such file.');
  const mediaType = bemuseFileMediaType(path);
  if (mediaType === undefined) throw notFound;
  const preview = await livePreview(c, token);
  if (preview.manifest.distributions?.bemuse?.manifestURL !== BEMUSE_SONG_URL) throw notFound;
  const object = await c.env.ARTIFACTS?.get(
    `${bemuseExportPrefix(preview.draftId, preview.generation, preview.jobId)}${path}`,
  );
  if (object === null || object === undefined) throw notFound;
  return new Response(object.body, {
    headers: { ...previewHeaders(mediaType), 'content-length': String(object.size) },
  });
}
