import type { Hono } from 'hono';
import type { AppEnv } from '../context.ts';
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
import { deliverOutbox } from './v1-releases.ts';
import { privateJSON, uuidParam } from './v1.ts';

/**
 * The moderators' API (docs/registry-spec.md section 10): reports and takedowns. Anyone who is not a moderator gets
 * 404, as for a route that does not exist.
 */
export function mountAdminRoutes(v1: Hono<AppEnv>): void {
  v1.get('/admin/reports', async (c) => {
    await requireModerator(c);
    return privateJSON(c, { items: await listReports(c, c.req.query()) });
  });

  v1.post('/admin/reports/:id/decision', async (c) => {
    const actor = await requireModerator(c);
    const input = await readJSONBody(c.req.raw, decisionSchema);
    const decided = await decideReport(c, actor, uuidParam(c, 'id'), input);
    deliverOutbox(c);
    return privateJSON(c, decided);
  });

  v1.get('/admin/intake', async (c) => {
    await requireModerator(c);
    return privateJSON(c, await readIntake(c.env.DB));
  });

  v1.put('/admin/intake', async (c) => {
    const actor = await requireModerator(c);
    return privateJSON(c, await setIntake(c, actor, await readJSONBody(c.req.raw, intakeSchema)));
  });

  v1.post('/admin/releases/:id/takedown', async (c) => {
    const actor = await requireModerator(c);
    const { reason } = await readJSONBody(c.req.raw, takedownSchema);
    const release = await moderatorTakedown(c, actor, uuidParam(c, 'id'), reason);
    deliverOutbox(c);
    return privateJSON(c, release);
  });
}
