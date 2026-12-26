import { expect, test } from 'vite-plus/test';
import { LEGACY_DX_RULESET_ID } from '@be-music/player-engine/ruleset';
import { insightsFixture } from '../test-support/insights.ts';

test('the public chart API and script-free embed ignore cookies and include only listed rankings', async () => {
  const { env, dispose, request, list, fingerprint, cookie, scoreId } = await insightsFixture();
  try {
    const api = '/api/v1/charts/' + encodeURIComponent(fingerprint);
    const embed = '/embed/charts/' + encodeURIComponent(fingerprint);
    for (const url of [api, embed]) {
      expect((await request(url)).status).toBe(404);
      expect((await request(url + '?ruleset=invalid')).status).toBe(400);
    }
    await list();
    const res = await request(api, { headers: { cookie } });
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.has('set-cookie')).toBe(false);
    expect(await res.json()).toMatchObject({ entries: [], statistics: { plays: 1 } });
    await env.DB.prepare('update user set is_anonymous=0').run();
    await env.DB.prepare('update profile set display_name=?').bind('<script>alert(1)</script>').run();
    expect(await (await request(api)).json()).toMatchObject({ players: 1, entries: [{ rank: 1, scoreId }] });
    // A link made before DX Mode had its name (ADR 0067).
    expect(await (await request(api + `?ruleset=${LEGACY_DX_RULESET_ID}`)).json()).toEqual(
      await (await request(api + '?ruleset=dx')).json(),
    );
    expect((await request(embed + `?ruleset=${LEGACY_DX_RULESET_ID}`)).status).toBe(200);
    const page = await request(embed + '?lang=ja');
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
    const body = await page.text();
    expect(body).not.toContain('<script>');
    expect(body).toContain('/scores/' + scoreId);
    expect(await (await request('/charts/' + fingerprint)).text()).toContain('/embed/charts/');
    const spec = (await (await request('/api/v1/openapi.json')).json()) as { paths: object };
    expect(Object.keys(spec.paths)).toEqual(['/charts/{chartFingerprint}']);
  } finally {
    await dispose();
  }
});
