import { TRACK_SORTS } from '../browse/track-sort.ts';
import { CATALOG_JSON_SCHEMA_PATH, MANIFEST_JSON_SCHEMA_PATH } from '@be-music/registry-schema';

const uuid = { type: 'string', format: 'uuid' };
const text = { type: 'string' };
const sha256 = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const dateTime = { type: 'string', format: 'date-time' };
const reference = { type: 'string', format: 'uri-reference' };
const json = (schema: object) => ({ 'application/json': { schema } });
const path = (name: string, schema: object = uuid) => ({ name, in: 'path', required: true, schema });
const query = (name: string, schema: object = text) => ({ name, in: 'query', schema });
const ifNoneMatch = { name: 'If-None-Match', in: 'header', schema: text };
const problem = (description: string) => ({
  description,
  content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
});
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const success = (description: string, schema: object) => ({ description, content: json(schema) });
const cached = (description: string, schema: object, headers?: Record<string, object>) => ({
  '200': { ...success(description, schema), headers: { ETag: { schema: text }, ...headers } },
  '304': { description: 'Cached representation is current', headers: { ETag: { schema: text }, ...headers } },
});
const array = (items: object) => ({ type: 'array', items });
/** What `/v0/discover/new` says of its releases beside their catalog entries, by release ID. */
const byRelease = {
  publicationYears: { type: 'object', additionalProperties: { type: 'integer' } },
  genres: { type: 'object', additionalProperties: text },
  filesModifiedAt: { type: 'object', additionalProperties: { type: 'string', format: 'date-time' } },
};

const releaseProperties = {
  id: uuid,
  revision: { type: 'integer', minimum: 1 },
  manifestURL: reference,
  publishedAt: dateTime,
  filesModifiedAt: { type: ['string', 'null'], format: 'date-time' },
};
const releaseDetails = {
  type: 'object',
  required: [
    'id',
    'distributionId',
    'revision',
    'state',
    'visibility',
    'manifestURL',
    'manifestDigest',
    'publishedAt',
    'filesModifiedAt',
    'held',
    'yankedAt',
  ],
  properties: {
    ...releaseProperties,
    distributionId: uuid,
    state: { const: 'published' },
    visibility: { enum: ['public', 'unlisted'] },
    manifestDigest: sha256,
    held: { const: false },
    yankedAt: { type: 'null' },
    originalArchive: ref('BlobDescriptor'),
    compactArchive: ref('BlobDescriptor'),
  },
};
const chartCandidate = {
  type: 'object',
  required: ['chartId', 'sha256', 'md5', 'chartFingerprint', 'sourcePath', 'title', 'artist', 'mode', 'release'],
  properties: {
    chartId: uuid,
    sha256,
    md5: { type: 'string', pattern: '^[a-f0-9]{32}$' },
    chartFingerprint: text,
    sourcePath: text,
    title: { type: ['string', 'null'] },
    artist: { type: ['string', 'null'] },
    mode: { type: ['string', 'null'] },
    release: {
      type: 'object',
      required: [...Object.keys(releaseProperties), 'distributionId'],
      properties: { ...releaseProperties, distributionId: uuid },
    },
  },
};
const track = {
  id: uuid,
  title: text,
  artist: text,
  genre: { type: ['string', 'null'] },
};
/** `/v0/pages/resolve`: a page's address has a slug, and a catalog or an add link needs the ID. */
const resolvePagePath = {
  get: {
    summary: 'Resolve the path of a public page to what the page is about',
    parameters: [query('path')],
    responses: {
      '200': success('The subject of the page', {
        type: 'object',
        required: ['type', 'id', 'name'],
        properties: {
          type: { type: 'string', enum: ['artist', 'team', 'package', 'course', 'table'] },
          id: uuid,
          name: text,
        },
      }),
      '400': problem('Provide the path of a page'),
      '404': problem('No such page, or not published'),
    },
  },
};

export function registryOpenAPI(origin: string) {
  const manifest = cached(
    'Immutable release manifest',
    { $ref: `${origin}${MANIFEST_JSON_SCHEMA_PATH}` },
    {
      'X-Manifest-Digest': { schema: sha256 },
    },
  );
  const notFound = problem('Resource unavailable to the reader');
  const takenDown = problem('Release taken down');
  const manifestResponse = { ...manifest, '404': notFound, '410': takenDown };
  return {
    openapi: '3.1.0',
    info: { title: 'Be-Music Registry public reading API', version: '0.0.0' },
    servers: [{ url: origin }],
    paths: {
      '/v0/tracks': {
        get: {
          summary: 'Search public tracks',
          parameters: [
            query('q'),
            query('cursor'),
            query('limit', { type: 'integer', minimum: 1, maximum: 100 }),
            query('sort', { enum: [...TRACK_SORTS] }),
          ],
          responses: {
            '200': success('Track search page', {
              type: 'object',
              required: ['items', 'nextCursor'],
              properties: {
                items: array({
                  type: 'object',
                  required: [...Object.keys(track), 'publisherId', 'distributionId', 'release'],
                  properties: {
                    ...track,
                    publisherId: uuid,
                    distributionId: uuid,
                    release: {
                      type: 'object',
                      required: Object.keys(releaseProperties),
                      properties: releaseProperties,
                    },
                  },
                }),
                nextCursor: { type: ['string', 'null'] },
              },
            }),
            '400': problem('Invalid query'),
            '429': problem('Search rate limit reached'),
          },
        },
      },
      '/v0/tracks/{id}': {
        get: {
          summary: 'List the track’s releases and charts',
          parameters: [path('id')],
          responses: {
            '200': success('Track detail', {
              type: 'object',
              required: [...Object.keys(track), 'publisher', 'distributions'],
              properties: {
                ...track,
                publisher: { type: ['object', 'null'] },
                distributions: array({
                  type: 'object',
                  required: ['distributionId', 'publisherId', 'release', 'charts'],
                  properties: {
                    distributionId: uuid,
                    publisherId: uuid,
                    release: releaseDetails,
                    charts: array(chartCandidate),
                  },
                }),
              },
            }),
            '404': notFound,
          },
        },
      },
      '/v0/catalogs/{type}/{id}': {
        get: {
          summary: 'Read a page of the selected catalog',
          parameters: [
            path('type', { enum: ['artist', 'team', 'package', 'track', 'chart'] }),
            path('id'),
            query('cursor'),
            ifNoneMatch,
          ],
          responses: {
            ...cached('Catalog snapshot page', { $ref: `${origin}${CATALOG_JSON_SCHEMA_PATH}` }),
            '400': problem('Invalid cursor'),
            '404': notFound,
            '409': problem('Catalog snapshot expired. Restart from the first page.'),
          },
        },
      },
      '/v0/discover/new': {
        get: {
          summary: 'List the newest public releases as catalog entries, newest first',
          parameters: [query('cursor'), query('limit', { type: 'integer', minimum: 1, maximum: 50 })],
          responses: {
            '200': success('Newest releases page', {
              type: 'object',
              required: ['issuer', 'entries', 'nextCursor'],
              properties: {
                issuer: text,
                entries: array({ $ref: `${origin}${CATALOG_JSON_SCHEMA_PATH}#/properties/entries/items` }),
                ...byRelease,
                nextCursor: { type: ['string', 'null'] },
              },
            }),
            '400': problem('Invalid query'),
          },
        },
      },
      '/v0/discover/packages': {
        get: {
          summary: 'List the public Packages with their catalogs, newest first',
          parameters: [query('cursor'), query('limit', { type: 'integer', minimum: 1, maximum: 100 })],
          responses: {
            '200': success('Packages page', {
              type: 'object',
              required: ['items', 'nextCursor'],
              properties: {
                items: array({
                  type: 'object',
                  required: ['id', 'title', 'owner', 'catalogURL'],
                  properties: {
                    id: uuid,
                    title: text,
                    owner: { type: 'object', required: ['name'], properties: { name: text } },
                    catalogURL: text,
                  },
                }),
                nextCursor: { type: ['string', 'null'] },
              },
            }),
            '400': problem('Invalid query'),
          },
        },
      },
      '/v0/releases/{id}': {
        get: {
          summary: 'Read the release’s manifest pointer and available original ZIP',
          parameters: [path('id')],
          responses: { '200': success('Release detail', releaseDetails), '404': notFound, '410': takenDown },
        },
      },
      '/v0/releases/{id}/manifest': {
        get: {
          summary: 'Read the current manifest by release ID',
          parameters: [path('id'), query('metadata', sha256), ifNoneMatch],
          responses: manifestResponse,
        },
      },
      '/v0/distributions/{id}/releases/{revision}/manifest': {
        get: {
          summary: 'Read the original manifest or its enriched copy for a fixed distribution revision',
          parameters: [
            path('id'),
            path('revision', { type: 'integer', minimum: 1 }),
            query('metadata', sha256),
            ifNoneMatch,
          ],
          responses: manifestResponse,
        },
      },
      '/v0/charts/resolve': {
        get: {
          summary: 'Resolve a chart by exactly one hash or fingerprint',
          parameters: [query('sha256', sha256), query('md5'), query('fingerprint')],
          responses: {
            '200': success('Matching delivery candidates', {
              type: 'object',
              required: ['items'],
              properties: { items: array(chartCandidate) },
            }),
            '400': problem('Provide exactly one valid lookup key'),
            '429': problem('Search rate limit reached'),
          },
        },
      },
      '/v0/pages/resolve': resolvePagePath,
    },
    components: {
      schemas: {
        BlobDescriptor: {
          type: 'object',
          required: ['url', 'sha256', 'size', 'mediaType'],
          properties: { url: reference, sha256, size: { type: 'integer', minimum: 0 }, mediaType: text },
        },
        Problem: {
          type: 'object',
          required: ['type', 'title', 'status', 'code'],
          properties: { type: text, title: text, status: { type: 'integer' }, code: text, detail: text },
        },
      },
    },
  };
}
