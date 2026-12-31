import type { Hono } from 'hono';
import { currentActor, requireAccount, type AppEnv } from '../context.ts';
import { draftETag, requireIfMatch } from '../drafts/drafts.ts';
import { readJSONBody } from '../http/body.ts';
import { visibilitySchema } from '../http/visibility.ts';
import type { Row } from '../db/rows.ts';
import { TABLE_VISIBILITIES } from '../db/schema.ts';
import { runIdempotent } from '../http/idempotency.ts';
import { notFound, Problem } from '../http/problem.ts';
import { publicRead } from '../http/public-read.ts';
import { parseSearchQuery } from '../publishers/publishers.ts';
import { servedData } from '../tables/serve.ts';
import {
  createTable,
  listTableRevisions,
  loadTable,
  loadTableDraft,
  publishTable,
  searchTables,
  tableCreateSchema,
  tableDraftPatchSchema,
  updateTableDraft,
  yankTable,
  changeTableVisibility,
} from '../tables/tables.ts';
import { privateJSON, uuidParam } from './v0.ts';

/** Difficulty tables (docs/registry-spec.md sections 3.7 and 7). */
export function mountTableRoutes(v0: Hono<AppEnv>): void {
  publicRead(v0, '/tables', async (c) => {
    c.header('cache-control', 'public, max-age=60');
    return c.json(await searchTables(c, parseSearchQuery(c.req.query())));
  });

  v0.post('/tables', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, tableCreateSchema);
    return runIdempotent(c, actor, 'table.create', input, async () => ({
      status: 201,
      body: await createTable(c, actor, input),
    }));
  });

  publicRead(v0, '/tables/:id', async (c) => {
    // A draft is shown to its editors, so the answer depends on who asks. Another origin (Be-Music Play's add link)
    // sees only what anyone may.
    return privateJSON(c, await loadTable(c, await currentActor(c), uuidParam(c, 'id')));
  });

  v0.get('/tables/:id/draft', async (c) => {
    const draft = await loadTableDraft(c, await requireAccount(c), uuidParam(c, 'id'));
    c.header('etag', draftETag(draft.generation));
    return privateJSON(c, draft);
  });

  v0.patch('/tables/:id/draft', async (c) => {
    const actor = await requireAccount(c);
    const generation = requireIfMatch(c.req.header('if-match'));
    const patch = await readJSONBody(c.req.raw, tableDraftPatchSchema);
    const draft = await updateTableDraft(c, actor, uuidParam(c, 'id'), generation, patch);
    c.header('etag', draftETag(draft.generation));
    return privateJSON(c, draft);
  });

  v0.post('/tables/:id/publish', async (c) => {
    const actor = await requireAccount(c);
    const tableId = uuidParam(c, 'id');
    const generation = requireIfMatch(c.req.header('if-match'));
    return runIdempotent(c, actor, 'table.publish', { tableId, generation }, async () => ({
      status: 201,
      body: await publishTable(c, actor, tableId, generation),
    }));
  });

  v0.put('/tables/:id/visibility', async (c) => {
    const actor = await requireAccount(c);
    const { visibility } = await readJSONBody(c.req.raw, visibilitySchema(TABLE_VISIBILITIES));
    return privateJSON(c, await changeTableVisibility(c, actor, uuidParam(c, 'id'), visibility));
  });

  v0.post('/tables/:id/yank', async (c) => {
    return privateJSON(c, await yankTable(c, await requireAccount(c), uuidParam(c, 'id')));
  });

  publicRead(v0, '/tables/:id/revisions', async (c) => {
    return privateJSON(c, { items: await listTableRevisions(c, await currentActor(c), uuidParam(c, 'id')) });
  });

  publicRead(v0, '/tables/:id/revisions/:revision/data.json', async (c) => {
    const revision = c.req.param('revision');
    if (!/^[1-9]\d{0,8}$/.test(revision)) throw new Problem(404, 'not-found', 'No such revision.');
    const tableId = uuidParam(c, 'id');
    await loadTable(c, await currentActor(c), tableId);
    const row = await c.env.DB.prepare(
      'select data_key from difficulty_table_revisions where table_id = ? and revision = ?',
    )
      .bind(tableId, Number(revision))
      .first<Row<'difficulty_table_revisions', 'data_key'>>();
    if (row === null) throw notFound('The revision');
    return privateJSON(c, await servedData(c, row.data_key));
  });
}
