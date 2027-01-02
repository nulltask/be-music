import { expect, test } from 'vite-plus/test';
import { score, scoreResult } from '../db/schema.ts';
import { holdPlay } from '../moderation/plays.ts';
import { mergeAccount } from '../merge-account.ts';
import { recomputeBests } from '../scoring/bests.ts';
import { insightsFixture } from '../test-support/insights.ts';
import { ja } from './i18n/ja.ts';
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
    const queue = () => request('/admin', { headers: { cookie: moderator } });
    expect((await queue()).status).toBe(404);
    await env.DB.prepare('update user set is_anonymous=0').run();
    delete env.MODERATOR_SUBS;
    expect((await queue()).status).toBe(404);
    env.MODERATOR_SUBS = session.user.id;
    expect((await request('/admin', { headers: { cookie: reporter } })).status).toBe(404);
    // To anyone else, every path under it answers as one without a route does, a form too large to read included.
    const answer = async (path: string, init: RequestInit) => {
      const response = await request(path, init);
      const headers = [...response.headers].filter(([name]) => name !== 'server-timing');
      return [
        response.status,
        headers,
        (await response.text()).replaceAll(path, '').replaceAll(encodeURIComponent(path), ''),
      ];
    };
    for (const who of ['', reporter])
      for (const method of ['GET', 'HEAD', 'POST', 'PUT'])
        for (const path of ['', '/scores/' + scoreId, '/players/unknown', '/unknown']) {
          const init = {
            method,
            headers: { cookie: who, origin: 'https://other.example' },
            ...(method === 'POST' ? { body: 'a'.repeat(9000) } : {}),
          };
          expect(await answer('/admin' + path, init)).toEqual(await answer('/nowhere' + path, init));
        }
    const post = (who: string, path: string, fields: Record<string, string>, origin = ORIGIN) =>
      request(path, { method: 'POST', headers: { cookie: who, origin }, body: new URLSearchParams(fields) });
    const path = '/scores/' + scoreId;
    expect((await request(path + '/card')).headers.get('cache-control')).toContain('no-cache');
    expect((await request('/api/v0' + path + '/replay')).headers.get('cache-control')).toContain('no-cache');
    const report = path + '/report';
    const review = '/admin/scores/' + scoreId;
    const reason = { reason: 'please review <script>' };
    expect((await post(cookie, report, reason)).status).toBe(404);
    expect((await post(reporter, report, { reason: 'a'.repeat(8200) })).status).toBe(413);
    expect((await post(reporter, report, { reason: ' ' })).status).toBe(400);
    expect((await post(reporter, report, reason, 'https://other.example')).status).toBe(403);
    const form = await (await request(path + '?lang=ja', { headers: { cookie: reporter } })).text();
    expect(form).toContain('このプレイ記録を通報');
    expect(form).toContain('運営が内容を確認します。');
    expect(form).toContain('placeholder="例：リプレイの内容とスコアが一致していません。"');
    expect(form).toContain('通報する');
    const english = await (await request(path + '?lang=en', { headers: { cookie: reporter } })).text();
    expect(english).toContain('Report this play');
    expect(english).toContain('Our team will review your report.');
    expect(english).toContain('placeholder="Example: The score doesn’t match the replay."');
    expect(english).toContain('Submit report');
    expect(form).toContain('通報理由を入力してください。');
    expect(form).toContain('通報理由は500文字以内で入力してください。');
    const sent = await post(reporter, report, reason);
    expect(sent.status).toBe(303);
    expect(sent.headers.get('location')).toBe(path);
    // One report per viewer and play: the reporter reads that it was sent, and everyone else still gets the form.
    const reported = await (await request(path + '?lang=ja', { headers: { cookie: reporter } })).text();
    expect(reported).not.toContain('data-report-form');
    expect(reported).toContain(ja.moderation.sent);
    expect(await (await request(path, { headers: { cookie: moderator } })).text()).toContain('data-report-form');
    expect((await post(reporter, report, { reason: 'a'.repeat(501) })).status).toBe(400);
    expect(
      (
        await request(report, {
          method: 'POST',
          headers: { cookie: reporter, origin: ORIGIN, accept: 'application/json' },
          body: new URLSearchParams(reason),
        })
      ).status,
    ).toBe(204);
    expect((await (await queue()).text()).match(/please review &lt;script/g)).toHaveLength(1);
    expect((await post(reporter, review, { action: 'hold' })).status).toBe(404);
    expect((await post('', review, { action: 'hold' })).status).toBe(404);
    expect((await post(moderator, review, { action: 'hold' }, 'https://other.example')).status).toBe(403);
    const reporterId = (await env.DB.prepare('select reporter_id from score_report').first<string>('reporter_id'))!;
    expect((await post(moderator, review, { action: 'dismiss' })).status).toBe(400);
    expect((await post(moderator, review, { action: 'dismiss', reporter: reporterId })).status).toBe(303);
    expect(await (await queue()).text()).not.toContain('please review');
    await post(moderator, review, { action: 'hold' });
    expect((await request(path)).status).toBe(200);
    const other = await signInAnonymously(request);
    await post(other, report, reason);
    await post(moderator, review, { action: 'dismiss', reporter: reporterId });
    expect(await (await queue()).text()).toContain('please review');
    expect((await post(moderator, review, { action: 'hold' })).status).toBe(303);
    for (const url of [path, path + '/card', '/api/v0' + path + '/replay'])
      expect((await request(url)).status).toBe(404);
    for (const [lang, title, lead] of [
      ['ja', '運営により非表示になっています', '運営が制限を解除するまで、表示に戻すことはできません。'],
      ['en', 'A moderator has hidden this play', 'once a moderator lifts the restriction.'],
    ] as const) {
      const held = await (await request(path + '?lang=' + lang, { headers: { cookie } })).text();
      expect(held.split(title)).toHaveLength(2);
      expect(held).toContain(lead);
      expect(held).not.toContain('data-account-action="show-score"');
      expect(held).not.toContain('data-report-form');
    }
    const own = await request('/api/v0' + path + '/replay', { headers: { cookie } });
    expect(own.headers.get('cache-control')).toBe('private, no-store');
    env.ENABLE_PUBLIC_API = 'true';
    const ranking = () => request('/api/public/v0/charts/' + fingerprint).then((r) => r.json());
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
    const released = await (await request(path + '?lang=ja', { headers: { cookie } })).text();
    expect(released).toContain('このプレイ記録を非表示にしています');
    expect(released.match(/data-account-action="show-score"/gu)).toHaveLength(2);
    expect(released).not.toContain('運営により非表示になっています');
    expect((await show()).status).toBe(200);
    expect(await ranking()).toMatchObject({ players: 1 });
  } finally {
    await dispose();
  }
});

test('a hold rolls back on failure and keeps the same independent bests as a full rebuild', async () => {
  const { db, env, request, dispose, scoreId } = await insightsFixture();
  try {
    const original = (await db.select().from(score))[0]!;
    const result = (await db.select().from(scoreResult))[0]!;
    for (const [i, lamp] of [10, 4, 4].entries()) {
      const id = 'copy' + i;
      await db.insert(score).values({ ...original, id, submissionId: id, createdAt: new Date(100 + i) });
      await db
        .insert(scoreResult)
        .values({ ...result, scoreId: id, clearLamp: lamp, exScore: 10 - i, missCount: 3 - i, outcome: null });
    }
    const guest = await signInAnonymously(request);
    const recipient = await signInAnonymously(request);
    const userId = async (cookie: string) =>
      ((await (await request('/api/auth/get-session', { headers: { cookie } })).json()) as { user: { id: string } })
        .user.id;
    const from = await userId(guest);
    const to = await userId(recipient);
    await env.DB.prepare('insert into score_report(score_id,reporter_id,reason) values (?,?,?)')
      .bind(scoreId, from, 'check')
      .run();
    await mergeAccount(db, from, to);
    await env.DB.prepare('delete from user where id=?').bind(from).run();
    const report = () => env.DB.prepare('select reporter_id,resolved_at from score_report').first();
    expect(await report()).toMatchObject({ reporter_id: to, resolved_at: null });
    const bests = () =>
      env.DB.prepare('select * from best_score order by ruleset')
        .all()
        .then((r) => r.results);
    const previous = await bests();
    await env.DB.prepare(
      "create trigger fail_hold before insert on best_score begin select raise(abort,'test rollback'); end",
    ).run();
    await expect(holdPlay(db, 'score', scoreId, { moderatorId: to, note: '', now: 500 })).rejects.toThrow();
    expect(await report()).toMatchObject({ resolved_at: null });
    expect(await bests()).toEqual(previous);
    expect((await request('/scores/' + scoreId)).status).toBe(200);
    await env.DB.prepare('drop trigger fail_hold').run();
    await holdPlay(db, 'score', scoreId, { moderatorId: to, note: '', now: 500 });
    const actual = await bests();
    expect(actual).toMatchObject([
      { best_ex_score_id: 'copy0', best_lamp_score_id: 'copy1', min_miss_score_id: 'copy2', play_count: 3 },
    ]);
    await db.batch(recomputeBests(db, 'chart', { userIds: [original.userId] }, 500));
    expect(actual).toEqual(await bests());
  } finally {
    await dispose();
  }
});
