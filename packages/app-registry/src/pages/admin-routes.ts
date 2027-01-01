import type { Hono } from 'hono';
import { deliverOutbox } from '../api/v0-releases.ts';
import { currentActor, type AppEnv } from '../context.ts';
import { Problem } from '../http/problem.ts';
import {
  decideReport,
  decisionSchema,
  isModerator,
  moderationQueue,
  requireModerator,
} from '../moderation/moderation.ts';
import { readIntake, setIntake } from '../operations/intake.ts';
import { adminBody } from './admin-pages.ts';
import { ADMIN_NOTICES, adminText } from './admin-text.ts';
import { ADMIN_PATH } from './layout.ts';
import { confirmTakeDown, frameFor, idParam, page, parse, seeOther, text } from './page-kit.ts';

/** The moderators' page and its forms (docs/registry-spec.md sections 9.3 and 10.1). */
export function mountAdminPages(pages: Hono<AppEnv>): void {
  // The moderators' queue (section 10.1); anyone else finds no such page.
  pages.get(ADMIN_PATH, async (c) => {
    const actor = await currentActor(c);
    if (!isModerator(c.env, actor)) throw new Problem(404, 'not-found', 'No such page.');
    const [frame, queue, intake] = await Promise.all([frameFor(c, actor), moderationQueue(c), readIntake(c.env.DB)]);
    const notice = ADMIN_NOTICES.find((value) => value === c.req.query('notice'));
    return page(c, frame, adminText(frame.locale).heading, adminBody(frame.locale, { queue, intake, notice }));
  });

  pages.post('/admin/intake', async (c) => {
    const actor = await requireModerator(c);
    const form = await c.req.formData();
    const reason = text(form, 'reason');
    const paused = text(form, 'paused') === 'true';
    await setIntake(c, actor, {
      paused,
      ...(reason === undefined ? {} : { reason: reason.slice(0, 500) }),
    });
    return seeOther(c, `${ADMIN_PATH}?notice=${paused ? 'paused' : 'resumed'}`);
  });

  pages.post('/admin/reports/:id/decision', async (c) => {
    const actor = await requireModerator(c);
    const form = await c.req.formData();
    const input = parse(decisionSchema, {
      decision: text(form, 'decision') ?? '',
      ...(text(form, 'note') === undefined ? {} : { note: text(form, 'note') }),
    });
    if (input.decision === 'takedown') confirmTakeDown(form);
    try {
      await decideReport(c, actor, idParam(c), input);
    } catch (error) {
      // Another moderator was first: the queue, read again, no longer lists the report.
      if (error instanceof Problem && error.code === 'invalid-state')
        return seeOther(c, `${ADMIN_PATH}?notice=already-decided`);
      throw error;
    }
    deliverOutbox(c);
    return seeOther(c, `${ADMIN_PATH}?notice=${input.decision === 'takedown' ? 'taken-down' : 'dismissed'}`);
  });
}
