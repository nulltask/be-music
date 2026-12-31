import { generateSpecs } from 'hono-openapi';
import { describe, expect, test } from 'vite-plus/test';
import { bmsSearchLookup } from '../chartsets/refresh.ts';
import { createV0API, OPENAPI_DOCUMENTATION } from './v0.ts';

const api = createV0API({ now: Date.now, newId: () => 'id', chartsetLookup: bmsSearchLookup() });

describe('OpenAPI document', () => {
  test('describes every route of /api/v0 from its schemas', async () => {
    const spec = await generateSpecs(api, { documentation: OPENAPI_DOCUMENTATION, exclude: ['/openapi.json'] });
    const documented = Object.keys(spec.paths ?? {}).sort();
    // A route without `describeRoute` is left out of the document, and no client is checked against its answers.
    const mounted = new Set(
      api.routes
        .filter(({ method, path }) => method !== 'ALL' && path !== '/openapi.json')
        .map(({ path }) => path.replaceAll(/:(\w+)/g, '{$1}')),
    );
    expect(documented).toEqual([...mounted].sort());
    expect(documented).toEqual([
      '/charts/offers',
      '/charts/summaries',
      '/charts/{chartFingerprint}/opponents',
      '/charts/{chartFingerprint}/scoreboard',
      '/charts/{chartFingerprint}/scoreboard/me',
      '/course-scores',
      '/course-scores/{id}',
      '/course-scores/{id}/card',
      '/course-scores/{id}/replay',
      '/courses/{courseFingerprint}',
      '/courses/{courseFingerprint}/scoreboard',
      '/courses/{courseFingerprint}/scoreboard/me',
      '/events',
      '/events/{id}',
      '/events/{id}/entry',
      '/library/contains',
      '/library/subscriptions',
      '/library/subscriptions/{type}/{id}',
      '/me',
      '/me/avatar',
      '/me/blocks',
      '/me/blocks/{handle}',
      '/me/events',
      '/me/near',
      '/me/overtaken',
      '/me/rivals',
      '/me/rivals/{handle}',
      '/me/rivals/{handle}/charts',
      '/me/summary',
      '/players/{handle}/tables/{tableId}',
      '/scores',
      '/scores/{id}',
      '/scores/{id}/card',
      '/scores/{id}/replay',
      '/tables',
    ]);
    const ranking = spec.paths?.['/charts/{chartFingerprint}/scoreboard']?.get;
    // The query parameters come from the validator the route runs.
    expect(ranking?.parameters?.map((parameter) => ('name' in parameter ? parameter.name : undefined))).toEqual(
      expect.arrayContaining(['ruleset', 'assisted', 'anonymous', 'played', 'rivals', 'offset', 'limit']),
    );
    // A course ranking takes the same filters as a chart's.
    const courseRanking = spec.paths?.['/courses/{courseFingerprint}/scoreboard']?.get;
    expect(courseRanking?.parameters?.map((parameter) => ('name' in parameter ? parameter.name : undefined))).toEqual(
      expect.arrayContaining(['ruleset', 'assisted', 'anonymous', 'played', 'rivals', 'offset', 'limit']),
    );
    // Committed next to the package so API changes show up in review; refresh it with `vp test run -u`.
    await expect(`${JSON.stringify(spec, null, 2)}\n`).toMatchFileSnapshot('../../openapi.json');
  });
});
