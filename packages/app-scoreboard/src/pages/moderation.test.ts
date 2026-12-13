import { expect, test } from 'vite-plus/test';
import { insightsFixture } from '../test-support/insights.ts';
import { signInAnonymously, ORIGIN } from '../test-support/support.ts';

test('reporting, dismissal, moderator hold and owner-controlled republication', async () => {
  const { env, dispose, request, cookie, scoreId, list, fingerprint } = await insightsFixture();
  try {
    await list();
    const reporter = await signInAnonymously(request);
    const moderator = await signInAnonymously(request);
    const session = (await (await request('/api/auth/get-session', { headers: { cookie: moderator } })).json()) as {
      user: { id: string };
    };
    env.MODERATOR_SUBS = session.user.id;
    const queue = () => request('/moderation', { headers: { cookie: moderator } });
    expect((await queue()).status).toBe(404);
    await env.DB.prepare('update user set is_anonymous=0').run();
    expect((await request('/moderation', { headers: { cookie: reporter } })).status).toBe(404);
    const post = (who: string, path: string, fields: Record<string, string>, origin = ORIGIN) =>
      request(path, { method: 'POST', headers: { cookie: who, origin }, body: new URLSearchParams(fields) });
    const path = '/scores/' + scoreId;
    expect((await request(path + '/card')).headers.get('cache-control')).toContain('no-cache');
    expect((await request('/api/v0' + path + '/replay')).headers.get('cache-control')).toContain('no-cache');
    const report = path + '/report';
    const review = '/moderation/' + scoreId;
    const reason = { reason: 'please review <script>' };
    expect((await post(cookie, report, reason)).status).toBe(404);
    expect((await post(reporter, report, { reason: 'a'.repeat(8200) })).status).toBe(413);
    expect((await post(reporter, report, { reason: ' ' })).status).toBe(400);
    expect((await post(reporter, report, reason, 'https://other.example')).status).toBe(403);
    expect((await post(reporter, report, reason)).status).toBe(303);
    await post(reporter, report, reason);
    expect((await (await queue()).text()).match(/please review &lt;script/g)).toHaveLength(1);
    expect((await post(reporter, review, { action: 'hold' })).status).toBe(403);
    expect((await post(moderator, review, { action: 'dismiss' })).status).toBe(303);
    expect(await (await queue()).text()).not.toContain('please review');
    await post(moderator, review, { action: 'hold' });
    expect((await request(path)).status).toBe(200);
    const other = await signInAnonymously(request);
    await post(other, report, reason);
    expect((await post(moderator, review, { action: 'hold' })).status).toBe(303);
    for (const url of [path, path + '/card', '/api/v0' + path + '/replay'])
      expect((await request(url)).status).toBe(404);
    const own = await request('/api/v0' + path + '/replay', { headers: { cookie } });
    expect(own.headers.get('cache-control')).toBe('private, no-store');
    const ranking = () => request('/api/v1/charts/' + fingerprint).then((r) => r.json());
    expect(await ranking()).toMatchObject({ entries: [], statistics: null });
    const show = () =>
      request('/api/v0' + path, {
        method: 'PATCH',
        headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ hidden: false }),
      });
    expect((await show()).status).toBe(403);
    await post(moderator, review, { action: 'release' });
    expect((await request(path)).status).toBe(404);
    expect((await show()).status).toBe(200);
    expect(await ranking()).toMatchObject({ players: 1 });
  } finally {
    await dispose();
  }
});
