import { describe, expect, it } from 'vite-plus/test';
import { bmsLibraryCatalogJSONSchema, bmsPackageManifestJSONSchema } from './json-schema.ts';

const ORIGIN = 'https://registry.be-music.app';

describe('bmsPackageManifestJSONSchema', () => {
  const schema = bmsPackageManifestJSONSchema(ORIGIN) as {
    $schema: string;
    $id: string;
    required: string[];
    properties: Record<string, { type?: string; required?: string[]; properties?: Record<string, unknown> }>;
  };

  it('is a Draft 2020-12 schema with the published $id', () => {
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(schema.$id).toBe(`${ORIGIN}/schemas/bms-package/0.0.0.json`);
  });

  it('requires the fields the data model requires', () => {
    expect(schema.required.sort()).toEqual(
      [
        'schemaVersion',
        'issuer',
        'distributionId',
        'trackId',
        'releaseId',
        'revision',
        'publishedAt',
        'publisher',
        'track',
        'rights',
        'sourceFiles',
        'charts',
        'profiles',
      ].sort(),
    );
    expect(Object.keys(schema.properties)).toEqual(
      expect.arrayContaining(['$schema', 'presentation', 'distributions', 'extensions']),
    );
  });

  it('keeps patterns and integer ranges', () => {
    const chart = (schema.properties.charts as unknown as { items: { properties: Record<string, unknown> } }).items;
    expect(chart.properties.md5).toEqual({ type: 'string', pattern: '^[0-9a-f]{32}$' });
    expect(chart.properties.durationMs).toEqual({ type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
  });
});

describe('bmsLibraryCatalogJSONSchema', () => {
  it('is a Draft 2020-12 schema with the published $id', () => {
    const schema = bmsLibraryCatalogJSONSchema(ORIGIN);
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(schema.$id).toBe(`${ORIGIN}/schemas/bms-catalog/0.1.0.json`);
    expect(schema.title).toBe('BMS Library Catalog');
  });
});
