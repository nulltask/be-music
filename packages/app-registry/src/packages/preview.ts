// A Package draft's preview (docs/registry-spec.md section 3.4): a short-lived link to a catalog of the draft's
// entries as its next Edition would list them, which Be-Music Play's embed reads as it reads a published
// Package's catalog. Only the Package's authors get one; the link serves whoever holds it, until it expires
// or the draft changes.
import { serviceOrigins } from '@be-music/service-web-theme';
import type { Actor, AppContext } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { packageDraftCatalog } from '../catalogs/build.ts';
import { originOf, previewHeaders, PREVIEW_TTL_MS, signPreviewToken, verifyPreviewToken } from '../prepare/preview.ts';
import { loadPackageDraft, readDraft } from './packages.ts';
import type { Row } from '../db/rows.ts';

const PURPOSE = 'registry-package-preview';

interface PackagePreviewClaims {
  /** The Package. */
  c: string;
  /** The draft generation the preview shows. */
  g: number;
  /** Expiry, Unix milliseconds. */
  e: number;
}

/** A link to the Package draft's catalog, and Be-Music Play's embed of it. */
export async function createPackagePreview(c: AppContext, actor: Actor, packageId: string) {
  const draft = await loadPackageDraft(c, actor, packageId);
  const expiresAt = c.get('deps').now() + PREVIEW_TTL_MS;
  const claims: PackagePreviewClaims = { c: packageId, g: draft.generation, e: expiresAt };
  const token = await signPreviewToken(c, PURPOSE, { ...claims });
  const catalogURL = `${originOf(c)}/preview/packages/${token}/catalog.json`;
  const play = serviceOrigins(new URL(originOf(c)).hostname).play;
  return {
    catalogURL,
    embedURL: `${play}embed/?catalog=${encodeURIComponent(catalogURL)}`,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

/** `/preview/packages/:token/catalog.json`: the draft's catalog, while the draft is still the one previewed. */
export async function servePackagePreviewCatalog(c: AppContext, token: string): Promise<Response> {
  const claims = await verifyPreviewToken<PackagePreviewClaims>(c, PURPOSE, token);
  const row = await c.env.DB.prepare('select owner_publisher_id from packages where id = ?')
    .bind(claims.c)
    .first<Row<'packages', 'owner_publisher_id'>>();
  if (row === null) throw new Problem(404, 'not-found', 'No such preview.');
  const draft = await readDraft(c, claims.c);
  if (draft.generation !== claims.g) {
    throw new Problem(410, 'preview-expired', 'The Package changed since this preview; open a new one.');
  }
  const catalog = await packageDraftCatalog(
    { env: c.env, now: c.get('deps').now },
    {
      id: claims.c,
      ownerPublisherId: row.owner_publisher_id,
      visibility: draft.visibility,
      title: draft.title,
      generation: draft.generation,
    },
    draft.entries,
  );
  return new Response(JSON.stringify(catalog), { headers: previewHeaders('application/json; charset=utf-8') });
}
