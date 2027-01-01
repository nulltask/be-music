import type { BlobDescriptor, BMSReleaseManifestV0, Profile, Rights } from '@be-music/registry-schema';
import { blobURL, defaultProfilePlan, type DeliveredFile } from '../prepare/manifest.ts';
import type { ReadableBundle } from '../prepare/stored-blobs.ts';
import { releaseContentPath } from './stamp.ts';

/**
 * The uses a published Release's publisher may change without a new revision (ADR 0079): they decide what is offered
 * beside the play, so neither changes what a play loads.
 */
export const CHANGEABLE_USES = ['originalDownload', 'bemuseDistribution'] as const;
export type ChangeableUse = (typeof CHANGEABLE_USES)[number];
export type ChangeableUses = Readonly<Record<ChangeableUse, boolean>>;

export const changeableUsesOf = (rights: Pick<Rights, ChangeableUse>): ChangeableUses => ({
  originalDownload: rights.originalDownload,
  bemuseDistribution: rights.bemuseDistribution,
});

/** In a failed job's details: the Registry does not have every file, so only an update of the track can allow the use. */
export const FILES_MISSING = 'files-missing';

/** What was made for the uses a change allows; its URLs are relative, as a preparation writes them. */
export interface PermissionArtifacts {
  originalArchive?: BlobDescriptor;
  compactArchive?: BlobDescriptor;
  bemuse?: { manifestURL: string; chartIds: string[] };
}

/** Whether a profile delivers the files as they were uploaded, which only a downloadable Release has. */
const deliversOriginals = (profile: Profile) => profile.kind === 'original' || profile.id === 'native-original';

/**
 * The profiles without the one that offers the originals. Where nothing else delivers every file in a form any browser
 * plays (`native-web`), that profile stays as the one that passes the files through, as a preparation makes it.
 */
function profilesWithoutOriginals(profiles: readonly Profile[]): Profile[] {
  const hasWeb = profiles.some(({ id }) => id === 'native-web');
  const plan = defaultProfilePlan({ originalDownload: false });
  return profiles.flatMap((profile) => {
    if (!deliversOriginals(profile)) return [profile];
    return hasWeb ? [] : [{ ...profile, id: plan.id, kind: plan.kind, conversion: plan.conversion! }];
  });
}

/**
 * The manifest of a Release once its publisher allows `uses`, from the one it has now: a copy, as a published manifest
 * is never written again (docs/registry-spec.md section 4.6). `made` holds what a use allowed now needs, `borrowed` the
 * paths of an add-on's files that are the main BMS's, and `contentOrigin` is where the Release's files are served.
 */
export function permissionsManifest(
  manifest: BMSReleaseManifestV0,
  uses: ChangeableUses,
  options: { contentOrigin: string; made?: PermissionArtifacts; borrowed?: ReadonlySet<string> },
): BMSReleaseManifestV0 {
  const { contentOrigin, made = {}, borrowed } = options;
  const base = `${contentOrigin}${releaseContentPath(manifest.releaseId)}`;
  const own = (blob: BlobDescriptor | undefined) => blob && { ...blob, url: `${base}${blob.url}` };
  const charts = new Set(manifest.charts.map((chart) => chart.sourcePath));
  const { originalDownload, bemuseDistribution } = uses;
  const allowsDownload = originalDownload && !manifest.rights.originalDownload;
  const { distributions, ...rest } = manifest;
  const originalArchive = originalDownload ? (own(made.originalArchive) ?? distributions?.originalArchive) : undefined;
  const compactArchive = originalDownload ? (own(made.compactArchive) ?? distributions?.compactArchive) : undefined;
  const bemuse = !bemuseDistribution
    ? undefined
    : made.bemuse === undefined
      ? distributions?.bemuse
      : { ...made.bemuse, manifestURL: `${base}${made.bemuse.manifestURL}` };
  return {
    ...rest,
    rights: { ...manifest.rights, originalDownload, bemuseDistribution },
    sourceFiles: manifest.sourceFiles.map((file) => {
      if (charts.has(file.path)) return file;
      if (!originalDownload) {
        const { url: _url, ...described } = file;
        return described;
      }
      return allowsDownload && !borrowed?.has(file.path) ? { ...file, url: `${base}${blobURL(file.sha256)}` } : file;
    }),
    profiles: originalDownload ? manifest.profiles : profilesWithoutOriginals(manifest.profiles),
    ...(originalArchive === undefined && compactArchive === undefined && bemuse === undefined
      ? {}
      : {
          distributions: {
            ...(originalArchive === undefined ? {} : { originalArchive }),
            ...(compactArchive === undefined ? {} : { compactArchive }),
            ...(bemuse === undefined ? {} : { bemuse }),
          },
        }),
  };
}

/** The files the download profile (`native-web`) converted, by the SHA-256 of what they were made from. */
export function downloadConversions(manifest: BMSReleaseManifestV0): Map<string, DeliveredFile> {
  const sources = new Map(manifest.sourceFiles.map((file) => [file.path, file.sha256]));
  const converted = new Map<string, DeliveredFile>();
  for (const { sourcePath, blob, bundleSlice } of manifest.profiles.find(({ id }) => id === 'native-web')?.assets ??
    []) {
    const source = sources.get(sourcePath);
    const file = blob ?? (bundleSlice && { ...bundleSlice, size: bundleSlice.length });
    if (source === undefined || file === undefined || file.sha256 === source) continue;
    converted.set(source, { sha256: file.sha256, size: file.size, mediaType: file.mediaType });
  }
  return converted;
}

/** The bundles the Release's own small files are in, which a reader of many files takes them from. */
export function ownBundles(manifest: BMSReleaseManifestV0): ReadableBundle[] {
  const path = releaseContentPath(manifest.releaseId);
  return manifest.profiles.flatMap((profile) =>
    (profile.bundles ?? [])
      .filter(({ blob }) => blob.url.includes(path))
      .map(({ id, blob }) => ({
        sha256: blob.sha256,
        size: blob.size,
        offsets: new Map(
          profile.assets.flatMap(({ bundleSlice }) =>
            bundleSlice?.bundleId === id ? [[bundleSlice.sha256, bundleSlice.offset] as const] : [],
          ),
        ),
      })),
  );
}
