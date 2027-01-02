import { recomputeFingerprints, recomputeSchema } from '../charts/recompute.ts';
import { migrateStorage, migrationSchema } from '../gc/migrate.ts';
import { reportBlobGC } from '../gc/report.ts';
import type { Hono } from 'hono';
import type { AppContext, AppEnv } from '../context.ts';
import { DRAFT_QUOTA, draftQuotaSchema, listDraftQuotas, resetDraftQuota, setDraftQuota } from '../drafts/quotas.ts';
import { readJSONBody } from '../http/body.ts';
import {
  decideReport,
  decisionSchema,
  listReports,
  moderatorTakedown,
  requireModerator,
  takedownSchema,
} from '../moderation/moderation.ts';
import { intakeSchema, readIntake, setIntake } from '../operations/intake.ts';
import { deliverOutbox } from './v0-releases.ts';
import { privateJSON, uuidParam } from './v0.ts';

/**
 * The moderators' API (docs/registry-spec.md section 10): reports, takedowns and maintenance. Anyone who is not a
 * moderator gets 404, as for a route that does not exist.
 */
export function mountAdminRoutes(v0: Hono<AppEnv>): void {
  v0.get('/admin/gc/report', async (c) => {
    await requireModerator(c);
    return privateJSON(c, await reportBlobGC(c.env, c.get('deps').now()));
  });

  v0.post('/admin/storage/migrate', async (c) => {
    const actor = await requireModerator(c);
    return privateJSON(c, await migrateStorage(c, actor, await readJSONBody(c.req.raw, migrationSchema)));
  });

  v0.post('/admin/fingerprints/recompute', async (c) => {
    const actor = await requireModerator(c);
    const page = await recomputeFingerprints(c, actor, await readJSONBody(c.req.raw, recomputeSchema));
    if (!page.dryRun) deliverOutbox(c);
    return privateJSON(c, page);
  });

  v0.get('/admin/reports', async (c) => {
    await requireModerator(c);
    return privateJSON(c, { items: await listReports(c, c.req.query()) });
  });

  v0.post('/admin/reports/:id/decision', async (c) => {
    const actor = await requireModerator(c);
    const input = await readJSONBody(c.req.raw, decisionSchema);
    const decided = await decideReport(c, actor, uuidParam(c, 'id'), input);
    deliverOutbox(c);
    return privateJSON(c, decided);
  });

  v0.get('/admin/intake', async (c) => {
    await requireModerator(c);
    return privateJSON(c, await readIntake(c.env.DB));
  });

  v0.put('/admin/intake', async (c) => {
    const actor = await requireModerator(c);
    return privateJSON(c, await setIntake(c, actor, await readJSONBody(c.req.raw, intakeSchema)));
  });

  // The daily draft limits of Accounts that have one of their own (docs/registry-operations.md section 5.4).
  const draftQuotas = async (c: AppContext) =>
    privateJSON(c, { defaultLimit: DRAFT_QUOTA, items: await listDraftQuotas(c) });

  v0.get('/admin/draft-quotas', async (c) => {
    await requireModerator(c);
    return draftQuotas(c);
  });

  v0.put('/admin/draft-quotas/:accountSub', async (c) => {
    const actor = await requireModerator(c);
    await setDraftQuota(c, actor, c.req.param('accountSub'), await readJSONBody(c.req.raw, draftQuotaSchema));
    return draftQuotas(c);
  });

  v0.delete('/admin/draft-quotas/:accountSub', async (c) => {
    const actor = await requireModerator(c);
    await resetDraftQuota(c, actor, c.req.param('accountSub'));
    return draftQuotas(c);
  });

  v0.post('/admin/releases/:id/takedown', async (c) => {
    const actor = await requireModerator(c);
    const { reason } = await readJSONBody(c.req.raw, takedownSchema);
    const release = await moderatorTakedown(c, actor, uuidParam(c, 'id'), reason);
    deliverOutbox(c);
    return privateJSON(c, release);
  });
}
