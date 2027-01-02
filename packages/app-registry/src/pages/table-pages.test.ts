import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { draftSteps, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  env.SHOW_COURSES_AND_TABLES = 'true';
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const post = (path: string, as: string, fields: Record<string, string>) =>
  registry.request(path, { method: 'POST', as, body: new URLSearchParams(fields), redirect: 'manual' });

const generationOn = (page: string) => /name="generation" value="(\d+)"/.exec(page)![1]!;

describe('Difficulty table pages', () => {
  test('create a table, add a release and charts by line, publish it and show its page', async () => {
    const as = 'table-page';
    const draft = await steps.readyDraft(as, { rights: WEB_ONLY, config: { track: { title: 'Page Song' } } });
    const release = (await (
      await registry.request(`/v0/drafts/${draft.id}/publish`, {
        method: 'POST',
        as,
        key: 'table-page-publish',
        headers: { 'if-match': `"${draft.generation}"` },
        json: { visibility: 'public' },
      })
    ).json()) as { id: string };

    const created = await post('/tables', as, {
      ownerPublisherId: draft.publisherId,
      slug: 'page-table',
      name: 'Page Table',
      symbol: '◆',
    });
    expect(created.status).toBe(303);
    const edit = created.headers.get('location')!;
    const id = /\/tables\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
    // The author pages' earlier list leads to the author's own list; the list anyone reads holds none of it.
    const moved = await registry.request('/tables', { as, redirect: 'manual' });
    expect([moved.status, moved.headers.get('location')]).toEqual([303, '/studio/tables']);
    expect(await (await registry.request('/studio/tables', { as })).text()).toContain(`href="/tables/${id}/edit"`);
    const publicList = await (await registry.request('/difficulty-tables', { as })).text();
    expect(publicList).not.toContain(`/tables/${id}/edit`);
    expect(publicList).not.toContain('method="post" action="/tables"');
    expect(await (await registry.request('/difficulty-tables')).text()).not.toContain('page-table');

    let page = await (await registry.request(edit, { as })).text();
    expect(page).toContain('data-editor="entries"');
    const suggestions = `/tables/${id}/release-suggestions?q=Page`;
    expect(await (await registry.request(suggestions, { as })).json()).toMatchObject({ items: [{ id: release.id }] });
    expect((await registry.request(suggestions)).status).toBe(404);
    expect((await registry.request('/users/table-page')).status).toBe(200);
    expect(await (await registry.request('/users/table-page')).text()).not.toContain('/difficulty-tables/page-table');
    const added = await post(`/tables/${id}/release`, as, {
      generation: generationOn(page),
      releaseId: release.id,
      level: '5',
    });
    expect(added.headers.get('location')).toBe(`/tables/${id}/edit?notice=saved`);
    page = await (await registry.request(edit, { as })).text();
    // The chart's own title and artist, with its hashes and the release.
    expect(page).toMatch(new RegExp(`5\\t[0-9a-f]{32}\\t[0-9a-f]{64}\\tSong\\tAnn\\t\\t\\t\\t${release.id}`));

    const tsv = /<textarea[^>]*name="entries"[^>]*>\n?([^<]*)<\/textarea/.exec(page)![1]!;
    const refused = await post(`/tables/${id}/draft`, as, {
      generation: generationOn(page),
      name: 'Page Table',
      symbol: '◆',
      visibility: 'public',
      entries: `${tsv}\n7\t${'f'.repeat(32)}\t\tOutside\t\thttp://example.com/`,
    });
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain('entries.1.url');

    const saved = await post(`/tables/${id}/draft`, as, {
      generation: generationOn(page),
      name: 'Page Table',
      symbol: '◆',
      visibility: 'public',
      levelOrder: '7 5',
      entries: `${tsv}\n7\t${'f'.repeat(32)}\t\tOutside`,
    });
    expect(saved.headers.get('location')).toBe(`/tables/${id}/edit?notice=saved`);
    page = await (await registry.request(edit, { as })).text();
    const published = await post(`/tables/${id}/publish`, as, { generation: generationOn(page) });
    expect(published.headers.get('location')).toBe(`/tables/${id}/edit?notice=saved`);

    // Its edit page changes its visibility at once, to private and back.
    expect(await (await registry.request(edit, { as })).text()).toContain(`action="/tables/${id}/visibility"`);
    expect((await post(`/tables/${id}/visibility`, as, { visibility: 'private' })).status).toBe(303);
    expect((await registry.request('/tables/page-table/')).status).toBe(404);
    expect((await post(`/tables/${id}/visibility`, as, { visibility: 'public' })).status).toBe(303);

    const profile = await (await registry.request('/users/table-page')).text();
    expect(profile).toContain('href="/difficulty-tables/page-table"');
    expect(profile).toContain('Page Song');
    const table = await (await registry.request('/tables/page-table/')).text();
    // Search engines list the page for readers, which both name; the URL players add stays out.
    const readers = await (await registry.request('/difficulty-tables/page-table')).text();
    expect([table.includes('noindex'), readers.includes('noindex')]).toEqual([true, false]);
    for (const page of [table, readers]) {
      expect(page).toMatch(/og:url" content="[^"]+\/difficulty-tables\/page-table"/);
    }
    expect(table).toContain('<meta name="bmstable" content="header.json"');
    expect(table.indexOf('◆7')).toBeLessThan(table.indexOf('◆5'));
    expect(table).toContain('Outside');
    expect(table).toMatch(
      new RegExp(`href="https://play[^"]*/library/add\\?type=table&amp;id=${id}"[^>]*>[\\s\\S]*?Register the table`),
    );

    // Published, anyone finds it in the list, by part of its name, which leads to the table's page for readers.
    const listed = await (await registry.request('/difficulty-tables?q=page%20tab')).text();
    expect(listed).toContain('href="/difficulty-tables/page-table"');
    // Its row copies the URL players add.
    expect(listed).toMatch(/data-copy="http:\/\/localhost\/tables\/page-table\/"[^>]*data-copied="Copied"/);
    expect(listed).not.toContain(`href="/tables/${id}/edit"`);
    expect(await (await registry.request('/difficulty-tables?q=nothing-like-it')).text()).not.toContain('page-table');
    // The readers' page: the same charts, with the track the Registry hosts linked and ready to try, and the URL
    // players add. It is a page of the Registry, not the table itself.
    const detail = await registry.request('/difficulty-tables/page-table');
    expect(detail.status).toBe(200);
    const reader = await detail.text();
    expect(reader).not.toContain('<meta name="bmstable"');
    expect(reader).toContain('/tables/page-table/</code>');
    expect(reader).toContain('Outside');
    expect(reader).toMatch(
      /data-row-link\s+href="\/tracks\/[0-9a-f-]+"\s*>(?:(?!<\/a>)[\s\S])*?data-entity="track"(?:(?!<\/a>)[\s\S])*?Song/,
    );
    // Its play link opens the chart itself, in the table's level folder.
    expect(reader).toMatch(
      new RegExp(
        `href="https://play[^"]*\\?release=[0-9a-f-]{36}&amp;chart=[0-9a-f-]{36}&amp;from=table%3A${id}%3A[^"]+"\\s+data-try`,
      ),
    );
    expect(reader).toMatch(new RegExp(`href="https://play[^"]*/library/add\\?type=table&amp;id=${id}"`));
    expect(reader).toMatch(/href="\/artists\/[^"]+"\s*><span[^>]*data-entity="artist"/);
    // Its link preview has a picture of its own, which says its name and how much is in it.
    expect(reader).toMatch(new RegExp(`og:image" content="http://localhost/cards/difficulty-tables/${id}\\?`));
    expect((await registry.request(`/cards/difficulty-tables/${id}?lang=en`)).status).toBe(200);
    const { card } = registry.state.cards.at(-1)!;
    expect(card).toMatchObject({
      title: 'Page Table',
      facts: expect.arrayContaining([expect.objectContaining({ value: '2' })]),
    });
    // The table's ID leads there too; anything else is not found.
    const byId = await registry.request(`/difficulty-tables/${id}`, { redirect: 'manual' });
    expect([byId.status, byId.headers.get('location')]).toEqual([302, '/difficulty-tables/page-table']);
    expect((await registry.request('/difficulty-tables/no-such-table')).status).toBe(404);
  });

  test('refuse an edit form opened before the visibility changed, which would change it back', async () => {
    const as = 'table-stale';
    const created = await post('/tables', as, {
      ownerPublisherId: await registry.artistOf(as),
      name: 'Stale Table',
      symbol: '◆',
    });
    const edit = created.headers.get('location')!;
    const id = /\/tables\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
    const form = {
      generation: generationOn(await (await registry.request(edit, { as })).text()),
      name: 'Stale Table, renamed',
      symbol: '◆',
      visibility: 'public',
      entries: '',
    };
    expect((await post(`/tables/${id}/visibility`, as, { visibility: 'private' })).status).toBe(303);
    expect((await post(`/tables/${id}/draft`, as, form)).headers.get('location')).toBe(`${edit}?notice=stale`);
    const draft = await env.DB.prepare(
      `select json_extract(metadata_json, '$.visibility') as visibility from difficulty_table_drafts where table_id = ?`,
    )
      .bind(id)
      .first();
    expect(draft).toEqual({ visibility: 'private' });
  });

  test('add entries from chart files the Registry does not host, at one level', async () => {
    const as = 'table-files-page';
    const created = await post('/tables', as, {
      ownerPublisherId: await registry.artistOf(as),
      slug: 'files-table',
      name: 'Files Table',
      symbol: '★',
    });
    const edit = created.headers.get('location')!;
    const id = /\/tables\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
    let page = await (await registry.request(edit, { as })).text();
    const form = new FormData();
    form.set('generation', generationOn(page));
    form.set('level', '12');
    form.append('files', new File(['#TITLE Far\n#ARTIST Cy\n#00111:01'], 'far.bme'));
    const added = await registry.request(`/tables/${id}/chart-files`, {
      method: 'POST',
      as,
      body: form,
      redirect: 'manual',
    });
    expect(added.headers.get('location')).toBe(`/tables/${id}/edit?notice=saved`);
    page = await (await registry.request(edit, { as })).text();
    expect(page).toMatch(/12\t[0-9a-f]{32}\t[0-9a-f]{64}\tFar\tCy/);
    const draft = (await (await registry.request(`/v0/tables/${id}/draft`, { as })).json()) as {
      entries: { chartFingerprint?: string }[];
    };
    expect(draft.entries[0]?.chartFingerprint).toMatch(/^bmfp0:/);
  });
});
