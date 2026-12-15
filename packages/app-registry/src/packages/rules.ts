import { addOnSourceAvailable } from '../drafts/add-ons.ts';
import { computeManifestDigest } from '@be-music/registry-schema';

/** The most entries a Package holds: one catalog's worth (registry-schema `REGISTRY_LIMITS.catalogEntries`). */
export const MAX_PACKAGE_ENTRIES = 1000;

/** Where the SQL of `entryAllowed` finds the Release and the Package: aliases, columns or parameters. */
export interface EntryScope {
  /** The alias of the `releases` row. */
  release: string;
  packageId: string;
  visibility: string;
  ownerPublisherId: string;
}

/**
 * The SQL condition under which a Package may list a Release now (docs/registry-spec.md section 3.4): the Release
 * is published, not held and its Publisher active, and either
 *
 * - it is the Package owner's own, public, or unlisted in an unlisted or private Package; or
 * - it is another Publisher's public Release whose distributor allows this Package, or all public ones when the
 *   Package is public.
 *
 * Private Releases are in no Package. The same condition checks an edit, guards the publication of an Edition, and
 * hides entries from catalogs and Edition reads once a Release is taken down or its permission revoked.
 */
export function entryAllowed(scope: EntryScope): string {
  const { release: r, packageId, visibility, ownerPublisherId } = scope;
  return `(${r}.state = 'published' and ${r}.held_at is null and ${addOnSourceAvailable(r)} and exists (
    select 1 from distributions ad join publishers ap on ap.id = ad.publisher_id
    where ad.id = ${r}.distribution_id and ap.status = 'active' and (
      (ad.publisher_id = ${ownerPublisherId}
        and (${r}.visibility = 'public' or (${r}.visibility = 'unlisted' and ${visibility} in ('unlisted', 'private'))))
      or (ad.publisher_id <> ${ownerPublisherId} and ${r}.visibility = 'public' and exists (
        select 1 from release_package_grants ag where ag.release_id = ${r}.id and ag.revoked_at is null
          and ((ag.scope = 'specific_package' and ag.package_id = ${packageId})
            or (ag.scope = 'public_packages' and ${visibility} = 'public'))))
    )))`;
}

/** One entry of a Package: a Release and the charts it selects (`null`: every chart). */
export interface PackageEntryInput {
  releaseId: string;
  chartIds: readonly string[] | null;
}

/**
 * The digest of an Edition: the SHA-256 of its canonical JSON (the Package, revision, title and ordered entries),
 * so two Editions with the same content have the same digest.
 */
export function editionDigest(input: {
  packageId: string;
  revision: number;
  title: string;
  entries: readonly PackageEntryInput[];
}): string {
  return computeManifestDigest({
    packageId: input.packageId,
    revision: input.revision,
    title: input.title,
    entries: input.entries.map((entry, position) => ({
      position,
      releaseId: entry.releaseId,
      ...(entry.chartIds === null ? {} : { chartIds: [...entry.chartIds] }),
    })),
  });
}

/** What the last path segment of a grant names: `public` for all public Packages, or one by its ID. */
export type GrantTarget = { scope: 'public_packages' } | { scope: 'specific_package'; packageId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Parses a grant's path segment; `undefined` for anything else. */
export function parseGrantTarget(segment: string): GrantTarget | undefined {
  if (segment === 'public') return { scope: 'public_packages' };
  return UUID.test(segment) ? { scope: 'specific_package', packageId: segment } : undefined;
}

/** Searchable text of a Package, normalized as a Track's is: its slug and title, NFKC, lowercase. */
export const packageSearchText = (slug: string, title: string) =>
  `${slug} ${title}`.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
