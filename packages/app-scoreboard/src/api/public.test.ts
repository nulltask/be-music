import { expect, test } from 'vite-plus/test';
import { insightsFixture } from '../test-support/insights.ts';

test('the public chart API and script-free embed ignore cookies and include only listed rankings', async () => {
  const { env, dispose, request, list, fingerprint, cookie, scoreId } = await insightsFixture();
  try {
    const api = '/api/public/v0/charts/' + encodeURIComponent(fingerprint);
    const embed = '/embed/charts/' + encodeURIComponent(fingerprint);
    expect((await request('/api/public/v0/openapi.json')).status).toBe(404);
    expect((await request(api + '?ruleset=invalid')).status).toBe(404);
    env.ENABLE_PUBLIC_API = 'true';
    for (const url of [api, embed]) {
      expect((await request(url)).status).toBe(404);
      expect((await request(url + '?ruleset=invalid')).status).toBe(400);
    }
    await list();
    env.ENABLE_PUBLIC_API = 'false';
    expect((await request(api, { headers: { cookie } })).status).toBe(404);
    expect((await request(embed)).status).toBe(200);
    const hidden = await (await request('/charts/' + fingerprint)).text();
    expect(hidden).not.toContain('/api/public/v0/');
    expect(hidden).not.toContain('Get JSON');
    expect(hidden).toContain('Copy HTML');
    env.ENABLE_PUBLIC_API = 'true';
    const res = await request(api, { headers: { cookie } });
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.has('set-cookie')).toBe(false);
    expect(await res.json()).toMatchObject({ entries: [], statistics: { plays: 1 } });
    await env.DB.prepare('update user set is_anonymous=0').run();
    await env.DB.prepare('update profile set display_name=?').bind('<script>alert(1)</script>').run();
    expect(await (await request(api)).json()).toMatchObject({ players: 1, entries: [{ rank: 1, scoreId }] });
    const page = await request(embed + '?lang=ja');
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
    const body = await page.text();
    expect(body).not.toContain('<script>');
    expect(body).toContain('/scores/' + scoreId);
    const chart = await (await request('/charts/' + fingerprint)).text();
    expect(chart).toContain('/embed/charts/');
    expect(chart).toContain('Copy HTML');
    expect(chart).toContain('Get JSON');
    const ja = await (
      await request('/charts/' + fingerprint + '?lang=ja', { headers: { cookie: 'lb-ruleset=beatoraja' } })
    ).text();
    expect(ja).toContain('この譜面の上位10人');
    expect(ja).toContain('beatoraja ルールでの順位');
    expect(ja).toContain('HTML をコピー');
    expect(ja).toContain('JSON 形式で取得');
    expect(ja).toContain(api + '?ruleset=beatoraja');
    expect(ja).toContain(embed + '?ruleset=beatoraja&amp;lang=ja');
    expect(ja).toContain(embed + '?ruleset=beatoraja&amp;amp;lang=ja');
    const spec = (await (await request('/api/public/v0/openapi.json')).json()) as { paths: object };
    expect(Object.keys(spec.paths)).toEqual(['/charts/{chartFingerprint}']);
  } finally {
    await dispose();
  }
});
