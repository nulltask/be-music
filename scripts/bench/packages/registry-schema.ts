import * as api from '@be-music/registry-schema';
import { sampleManifest } from '../../../packages/registry-schema/src/test-fixture.ts';
import type { BenchmarkPackageDefinition } from '../exports.types.ts';

export const registrySchemaBenchmarkPackage: BenchmarkPackageDefinition = {
  module: api,
  registerCases(define) {
    const manifest = sampleManifest();
    const text = JSON.stringify(manifest);
    const random = new Uint8Array(api.UUID_V7_RANDOM_BYTES).fill(0x5a);
    const catalog = JSON.stringify({
      schemaVersion: api.CATALOG_SCHEMA_VERSION,
      issuer: 'https://registry.be-music.app',
      target: { type: 'artist', id: manifest.publisher.id, name: manifest.publisher.name },
      revision: 1,
      updatedAt: manifest.publishedAt,
      entries: [
        {
          trackId: manifest.trackId,
          distributionId: manifest.distributionId,
          releaseId: manifest.releaseId,
          manifestURL: `https://registry.be-music.app/v0/releases/${manifest.releaseId}/manifest`,
          manifestDigest: api.computeManifestDigest(manifest),
          title: manifest.track.title,
          artist: manifest.track.artist,
          publisher: manifest.publisher,
        },
      ],
    });
    define('registry-schema.parseBMSReleaseManifest', {
      run: () => {
        api.parseBMSReleaseManifest(text);
      },
    });
    define('registry-schema.validateBMSReleaseManifest', {
      run: () => {
        api.validateBMSReleaseManifest(manifest);
      },
    });
    define('registry-schema.checkManifestReferences', {
      run: () => {
        api.checkManifestReferences(manifest);
      },
    });
    // Revision 2: the catalog was of a major version the parser refuses, so revision 1 timed the refusal.
    define('registry-schema.parseBMSLibraryCatalog', {
      revision: 2,
      run: () => {
        api.parseBMSLibraryCatalog(catalog);
      },
    });
    define('registry-schema.validateBMSLibraryCatalog', {
      revision: 2,
      run: () => {
        api.validateBMSLibraryCatalog(JSON.parse(catalog) as unknown);
      },
    });
    define('registry-schema.validateCatalogEntries', {
      run: () => {
        api.validateCatalogEntries((JSON.parse(catalog) as { entries: unknown }).entries);
      },
    });
    define('registry-schema.canonicalizeJSON', {
      run: () => {
        api.canonicalizeJSON(manifest);
      },
    });
    define('registry-schema.computeManifestDigest', {
      run: () => {
        api.computeManifestDigest(manifest);
      },
    });
    define('registry-schema.parseStrictJSON', {
      run: () => {
        api.parseStrictJSON(text);
      },
    });
    define('registry-schema.isWellFormedUTF16', {
      run: () => {
        api.isWellFormedUTF16(text);
      },
    });
    define('registry-schema.checkDistributionPath', {
      run: () => {
        api.checkDistributionPath('example/sounds/kick.wav');
      },
    });
    define('registry-schema.distributionPathCollisionKey', {
      run: () => {
        api.distributionPathCollisionKey('Example/Sounds/Kick.WAV');
      },
    });
    define('registry-schema.checkManifestURL', {
      run: () => {
        api.checkManifestURL('https://usercontent.be-music.app/releases/x/files/abc');
      },
    });
    define('registry-schema.isHTTPSOrigin', {
      run: () => {
        api.isHTTPSOrigin('https://registry.be-music.app');
      },
    });
    define('registry-schema.createUUIDv7', {
      run: () => {
        api.createUUIDv7(1_700_000_000_000, random);
      },
    });
    define('registry-schema.readUUIDv7Time', {
      run: () => {
        api.readUUIDv7Time('017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
      },
    });
    const capabilities = new Set<string>(api.REQUIRED_CAPABILITIES);
    define('registry-schema.selectManifestProfile', {
      run: () => {
        api.selectManifestProfile(manifest, capabilities);
      },
    });
    define('registry-schema.resolveProfileFiles', {
      run: () => {
        api.resolveProfileFiles(
          manifest,
          manifest.profiles[1]!,
          'https://registry.be-music.app/v0/releases/r/manifest',
        );
      },
    });
    define('registry-schema.bmsReleaseManifestJSONSchema', {
      run: () => {
        api.bmsReleaseManifestJSONSchema('https://registry.be-music.app');
      },
    });
    define('registry-schema.bmsLibraryCatalogJSONSchema', {
      run: () => {
        api.bmsLibraryCatalogJSONSchema('https://registry.be-music.app');
      },
    });
    const fingerprints = Array.from({ length: 50 }, (_, i) => `bmfp0:${i.toString(16).padStart(64, '0')}`);
    const hashes = Array.from({ length: api.MAX_BINDING_HASHES }, (_, index) =>
      index % 2 === 0
        ? { kind: 'sha256', hash: index.toString(16).padStart(64, '0') }
        : { kind: 'md5', hash: index.toString(16).padStart(32, '0') },
    );
    define('registry-schema.bindingHashes', {
      run: () => {
        api.bindingHashes(hashes);
      },
    });
    define('registry-schema.bindingFingerprints', {
      run: () => {
        api.bindingFingerprints(fingerprints);
      },
    });
    define('registry-schema.askBinding', {
      run: async () => {
        await api.askBinding(async () => 1, 0);
      },
    });
    define('registry-schema.chartHashKey', {
      run: () => {
        api.chartHashKey({ kind: 'md5', hash: 'd41d8cd98f00b204e9800998ecf8427e' });
      },
    });
  },
};
