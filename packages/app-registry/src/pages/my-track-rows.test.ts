import { renderHTML } from '@be-music/service-web-theme/server';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { DraftSummary } from '../drafts/list.ts';
import type { MyTrack } from '../drafts/tracks.ts';
import type { Env } from '../env.ts';
import { draftSteps } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { myTrackRow } from './my-track-rows.ts';

const publisher = { id: 'p-1', kind: 'artist', slug: 'ann', displayName: 'Ann' } as const;
const draft = (id: string, state: DraftSummary['state'], more: Partial<DraftSummary> = {}): DraftSummary => ({
  id,
  publisher,
  state,
  generation: 1,
  title: 'Northern Lights',
  updatedAt: '2026-09-01T00:00:00.000Z',
  ...more,
});
const latest = (more: Partial<NonNullable<MyTrack['latest']>> = {}): NonNullable<MyTrack['latest']> => ({
  releaseId: 'rel-2',
  draft: draft('r-2', 'PUBLISHED'),
  revision: 2,
  visibility: 'public',
  state: 'published',
  held: false,
  ...more,
});
/** A row's text as it reads, without its markup. */
const read = (locale: 'en' | 'ja', track: MyTrack) =>
  renderHTML(myTrackRow(locale, track, undefined, publisher.id))
    .replaceAll(/<svg[^]*?<\/svg>|<!--[^]*?-->|<(?:"[^"]*"|[^">])*>/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();

describe('a track’s row in Studio', () => {
  test('shows who can play the latest revision', () => {
    expect(read('ja', { latest: latest(), drafts: [] })).toMatch(/^Northern Lights リビジョン 2 · .+ 更新 公開$/);
    expect(read('en', { latest: latest(), drafts: [] })).toMatch(/^Northern Lights Revision 2 · Updated .+ Public$/);
    expect(read('ja', { latest: latest({ visibility: 'unlisted' }), drafts: [] })).toMatch(/ 限定公開$/);
    expect(read('en', { latest: latest({ visibility: 'private' }), drafts: [] })).toMatch(/ Private$/);
  });

  test('names the artist and the genre, where the track has them', () => {
    const named = draft('r-2', 'PUBLISHED', { artist: 'Ann', genre: 'Techno' });
    expect(read('ja', { latest: latest({ draft: named }), drafts: [] })).toMatch(
      /^Northern Lights Ann · Techno · リビジョン 2 · /,
    );
  });

  test('offers a checkbox only where the visibility can change', () => {
    const row = (track: MyTrack, selecting = true) =>
      renderHTML(myTrackRow('ja', track, undefined, publisher.id, selecting));
    const box = row({ latest: latest({ visibility: 'unlisted' }), drafts: [] });
    expect(box).toMatch(/<input[^>]*id="select-rel-2-unlisted"[^>]*name="release"[^>]*value="rel-2"/);
    expect(box).toContain('「Northern Lights」を選択');
    for (const track of [
      { latest: latest({ state: 'yanked' }), drafts: [] },
      { latest: latest({ held: true }), drafts: [] },
      { drafts: [draft('d', 'SCANNED')] },
    ] satisfies MyTrack[])
      expect(row(track)).not.toContain('<input');
    expect(row({ latest: latest(), drafts: [] }, false)).not.toContain('<input');
  });

  test('never calls a track public while it is taken down or held for review', () => {
    expect(read('ja', { latest: latest({ state: 'yanked' }), drafts: [] })).toMatch(/ 取り下げ済み$/);
    expect(read('en', { latest: latest({ held: true }), drafts: [] })).toMatch(/ Under review$/);
  });

  test('names the next step of a new registration', () => {
    expect(read('ja', { drafts: [draft('d', 'SCANNED')] })).toMatch(
      /^Northern Lights 新規登録 · .+ 登録内容の確認待ち$/,
    );
    expect(read('en', { drafts: [draft('d', 'SCANNED')] })).toMatch(/ New · .+ Waiting for your review$/);
    // Once sent, the Registry carries on without the author.
    const sent = { drafts: [draft('d', 'SCANNED', { publishing: true })] };
    expect(read('ja', sent)).toMatch(/ 配信準備中$/);
    expect(renderHTML(myTrackRow('ja', sent, undefined))).toContain('registry-waiting-ring');
    // A moderator decides first, so the author has nothing to do.
    expect(read('ja', { drafts: [draft('d', 'READY', { held: true })] })).toMatch(/ 確認待ち$/);
    const stopped = renderHTML(myTrackRow('ja', { drafts: [draft('d', 'NEEDS_FIX')] }, undefined));
    expect(stopped).toMatch(/data-variant="destructive"[^]*lucide-triangle[^]*要修正/);
  });

  test('says whether a title is still to come or is missing', () => {
    expect(read('ja', { drafts: [draft('d', 'SCANNING', { title: null })] })).toMatch(/^新しい楽曲 新規登録 /);
    expect(read('ja', { drafts: [draft('d', 'SCANNED', { title: null })] })).toMatch(/^曲名未設定 新規登録 /);
  });

  test('links the update in progress from the row of the track it updates', () => {
    const track = { latest: latest(), drafts: [draft('u-3', 'SCANNED', { updatedAt: '2026-09-02T00:00:00.000Z' })] };
    const row = renderHTML(myTrackRow('ja', track, undefined));
    expect(row).toMatch(/data-row-link[^>]*href="\/drafts\/r-2"/);
    expect(row).toMatch(/href="\/drafts\/u-3"\s+data-update-draft/);
    expect(read('ja', track)).toContain('更新の下書きあり：登録内容の確認待ち');
    expect(read('en', track)).toContain('Update draft: Waiting for your review');
    const stopped = renderHTML(myTrackRow('ja', { latest: latest(), drafts: [draft('u-3', 'FAILED')] }, undefined));
    expect(stopped.slice(stopped.indexOf('data-update-draft'))).toMatch(/text-destructive[^]*lucide-triangle/);
  });
});

describe('Studio’s tracks', () => {
  let env: Env;
  let dispose: () => Promise<void>;
  let registry: ReturnType<typeof createTestRegistry>;

  beforeAll(async () => {
    ({ env, dispose } = await startTestBindings());
    registry = createTestRegistry(env);
  }, 60_000);
  afterAll(() => dispose());

  test('keep every revision and update of a track in one row, with the earlier revisions on its page', async () => {
    const as = 'rows-ann';
    const steps = draftSteps(registry);
    const ready = await steps.readyDraft(as);
    const published = await registry.request(`/v0/drafts/${ready.id}/publish`, {
      method: 'POST',
      as,
      key: steps.key(),
      headers: { 'if-match': `"${ready.generation}"` },
      json: { visibility: 'private' },
    });
    expect(published.status).toBe(201);
    // A second revision, as another publication would leave it.
    const second = '00000000-0000-4000-8000-000000000002';
    await env.DB.batch([
      env.DB.prepare(
        `insert into drafts (id, publisher_id, distribution_id, created_by_account_sub, state, config_json, created_at, updated_at)
         select ?1, publisher_id, distribution_id, created_by_account_sub, 'PUBLISHED', config_json, created_at + 1, updated_at + 1
         from drafts where id = ?2`,
      ).bind(second, ready.id),
      env.DB.prepare(
        `insert into releases (id, distribution_id, draft_id, revision, manifest_key, manifest_digest, visibility, rights_json, published_at)
         select ?1, distribution_id, ?1, 2, manifest_key, manifest_digest, 'public', rights_json, published_at + 1
         from releases where draft_id = ?2`,
      ).bind(second, ready.id),
      env.DB.prepare(
        `update distributions set next_revision = 3, current_release_id = ?1
         where id = (select distribution_id from drafts where id = ?1)`,
      ).bind(second),
    ]);
    const update = await registry.request(`/drafts/${second}/update`, { method: 'POST', as, redirect: 'manual' });
    expect(update.status).toBe(303);
    const updateHref = update.headers.get('location')!;

    const html = async (path: string) => (await registry.request(`${path}?lang=ja`, { as })).text();
    const list = await html('/studio/tracks');
    expect(list).toMatch(/data-registration-total>全1曲</);
    expect(list).toContain('リビジョン 2');
    expect(list).not.toContain('リビジョン 1');
    expect(list).toContain(`href="/drafts/${second}"`);
    expect(list).toContain(`href="${updateHref}"`);
    expect(list).not.toContain(`/drafts/${ready.id}`);
    // Studio's overview counts the same way.
    const studio = await html('/studio');
    expect(studio).toMatch(/data-studio-list="tracks"[^]*?data-studio-total>全1曲</);
    expect(studio).toContain('リビジョン 2');
    expect(studio).toContain(`href="${updateHref}"`);
    expect(studio).not.toContain(`/drafts/${ready.id}`);

    const page = await html(`/drafts/${second}`);
    expect(page).toContain('過去のリビジョン（1件）');
    expect(page).toContain(`href="/drafts/${ready.id}"`);
    expect(await html(`/drafts/${ready.id}`)).not.toContain('data-earlier-revisions');

    // Without a title of its own, an update and the revision it updates go by the title the track is published under.
    await env.DB.batch([
      env.DB.prepare(`update tracks set title = 'Published Name'`),
      env.DB.prepare(`update drafts set config_json = json_remove(config_json, '$.track')`),
    ]);
    expect(await html('/studio/tracks')).toContain('Published Name');
    for (const path of [updateHref, `/drafts/${second}`]) {
      const named = await html(path);
      expect(named).toMatch(/<h1[^>]*>Published Name<\/h1>/);
      expect(named).toMatch(/<title>Published Name /);
      expect(named.slice(named.indexOf('data-breadcrumbs'), named.indexOf('</header>'))).toContain('Published Name');
    }
  });
});
