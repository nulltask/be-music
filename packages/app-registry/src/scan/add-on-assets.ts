import { checkDistributionPath, type BMSReleaseManifestV0, type Profile } from '@be-music/registry-schema';
import type { ScanFileInput } from './analyze.ts';

type Asset = Profile['assets'][number];
type Bundle = NonNullable<Profile['bundles']>[number];

export interface InheritedAssets {
  assets: Record<string, Asset>;
  bundles: Bundle[];
  capabilities: string[];
}

/**
 * Makes the main BMS's playable assets available under the paths used by the add-on chart. Exact paths take
 * precedence. A shorter path can match a unique suffix so a chart uploaded alone can use a sound folder of the main BMS.
 * The mappings keep the main BMS's delivery URLs, including bundle ranges.
 */
export function addOnAssetLookup(manifest: Pick<BMSReleaseManifestV0, 'profiles'>) {
  const profile = manifest.profiles.find(({ kind }) => kind === 'original') ?? manifest.profiles[0];
  if (profile === undefined) return undefined;
  const exact = new Map<string, Asset>();
  const suffixes = new Map<string, Asset | null>();
  const bundles = new Map((profile.bundles ?? []).map((bundle) => [bundle.id, bundle]));
  const used = new Map<string, { asset: Asset; bundle?: Bundle; file: ScanFileInput }>();
  for (const asset of profile.assets) {
    const path = asset.sourcePath.toLowerCase();
    exact.set(path, asset);
    const segments = path.split('/');
    for (let index = 1; index < segments.length; index += 1) {
      const suffix = segments.slice(index).join('/');
      suffixes.set(suffix, suffixes.has(suffix) ? null : asset);
    }
  }

  return {
    lookup(candidate: string): string | undefined {
      const path = candidate.replaceAll('\\', '/');
      if (checkDistributionPath(path) !== undefined) return undefined;
      const key = path.toLowerCase();
      const existing = used.get(key);
      if (existing !== undefined) return existing.file.path;
      const asset = exact.get(key) ?? suffixes.get(key);
      if (asset == null) return undefined;
      const blob = asset.blob;
      const slice = asset.bundleSlice;
      if (blob !== undefined) {
        used.set(key, { asset: { sourcePath: path, blob }, file: { path, sha256: blob.sha256, size: blob.size } });
        return path;
      }
      if (slice === undefined) return undefined;
      const bundle = bundles.get(slice.bundleId);
      if (bundle === undefined) return undefined;
      const id = `base-${bundle.id}`;
      used.set(key, {
        asset: { sourcePath: path, bundleSlice: { ...slice, bundleId: id } },
        bundle: { ...bundle, id },
        file: { path, sha256: slice.sha256, size: slice.length },
      });
      return path;
    },
    selected(refs: ReadonlySet<string>): { files: ScanFileInput[]; inherited: InheritedAssets } {
      const files: ScanFileInput[] = [];
      const selectedBundles = new Map<string, Bundle>();
      const assets: [string, Asset][] = [];
      for (const { asset, file, bundle } of used.values()) {
        if (!refs.has(file.path)) continue;
        files.push(file);
        assets.push([file.path, asset]);
        if (bundle !== undefined) selectedBundles.set(bundle.id, bundle);
      }
      return {
        files,
        inherited: {
          assets: Object.fromEntries(assets),
          bundles: [...selectedBundles.values()],
          capabilities: profile.requiredCapabilities.filter(
            (capability) =>
              capability.startsWith('audio-') || capability.startsWith('video-') || capability === 'event-bga',
          ),
        },
      };
    },
  };
}
