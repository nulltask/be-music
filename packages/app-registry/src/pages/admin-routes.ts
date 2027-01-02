import type { Hono } from 'hono';
import * as v from 'valibot';
import { deliverOutbox } from '../api/v0-releases.ts';
import { currentActor, type Actor, type AppContext, type AppEnv } from '../context.ts';
import {
  accountOfArtist,
  draftQuotaSchema,
  listDraftQuotas,
  resetDraftQuota,
  setDraftQuota,
} from '../drafts/quotas.ts';
import { Problem } from '../http/problem.ts';
import {
  decideReport,
  decisionSchema,
  isModerator,
  moderationQueue,
  REPORT_DECISIONS,
  requireModerator,
} from '../moderation/moderation.ts';
import { readIntake, setIntake } from '../operations/intake.ts';
import { artistAvatarURL } from '../browse/browse.ts';
import { searchArtists } from '../publishers/artists.ts';
import { adminBody, QUOTA_MODES, type AdminPageInput, type QuotaError } from './admin-pages.ts';
import { ADMIN_NOTICES, adminText, type AdminNotice } from './admin-text.ts';
import { ADMIN_PATH } from './layout.ts';
import { confirmTakeDown, frameFor, idParam, page, parse, seeOther, text } from './page-kit.ts';

/** What the page says after each decision on a report. */
const DECISION_NOTICES = { hold: 'held', takedown: 'taken-down', dismiss: 'dismissed' } as const satisfies Record<
  (typeof REPORT_DECISIONS)[number],
  AdminNotice
>;

/** The moderators' page, or the page again with what was wrong in a form. */
async function adminPage(
  c: AppContext,
  actor: Actor | null,
  more: Pick<AdminPageInput, 'notice' | 'quotaError'>,
  status?: number,
) {
  // The page's own links must not lead to a form's path.
  const requestURL = c.req.method === 'GET' ? c.req.url : new URL(ADMIN_PATH, c.req.url).href;
  const [frame, queue, intake, quotas] = await Promise.all([
    frameFor(c, actor, { requestURL }),
    moderationQueue(c),
    readIntake(c.env.DB),
    listDraftQuotas(c),
  ]);
  const body = adminBody(frame.locale, { queue, intake, quotas, ...more });
  return page(c, frame, adminText(frame.locale).heading, body, status);
}

/** The moderators' page and its forms (docs/registry-spec.md sections 9.3 and 10.1). */
export function mountAdminPages(pages: Hono<AppEnv>): void {
  // The moderators' queue (section 10.1); anyone else finds no such page.
  pages.get(ADMIN_PATH, async (c) => {
    const actor = await currentActor(c);
    if (!isModerator(c.env, actor)) throw new Problem(404, 'not-found', 'No such page.');
    const notice = ADMIN_NOTICES.find((value) => value === c.req.query('notice'));
    return adminPage(c, actor, { notice });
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

  pages.get('/admin/artist-suggestions', async (c) => {
    await requireModerator(c);
    const q = c.req.query('q')?.trim().replace(/^@/, '').slice(0, 64);
    c.header('cache-control', 'private, no-store');
    const items = q ? (await searchArtists(c, { q }, 8)).items : [];
    return c.json({
      items: items.map((artist) => ({
        id: artist.slug,
        label: `${artist.displayName} · @${artist.slug}`,
        avatarURL: artistAvatarURL(c.env.AUTH_ISSUER, artist.slug),
      })),
    });
  });

  // An Account's daily draft limit (docs/registry-operations.md section 5.4).
  pages.post('/admin/draft-quotas', async (c) => {
    const actor = await requireModerator(c);
    const form = await c.req.formData();
    const { mode } = parse(v.strictObject({ mode: v.picklist(QUOTA_MODES) }), { mode: text(form, 'mode') });
    const account = text(form, 'account');
    const artist = (text(form, 'artist') ?? '').replace(/^@/, '').toLowerCase();
    const typed = text(form, 'limit') ?? '';
    const refuse = (reason: QuotaError['reason'], status: number) =>
      adminPage(c, actor, { quotaError: { reason, accountSub: account, artist, mode, limit: typed } }, status);

    const accountSub = account ?? (await accountOfArtist(c, artist));
    if (accountSub === null) return refuse('unknown', 404);
    if (mode === 'default') {
      await resetDraftQuota(c, actor, accountSub);
      return seeOther(c, `${ADMIN_PATH}?notice=quota-reset`);
    }
    // Full-width digits, as a Japanese input method types them, are the same number.
    const digits = typed.normalize('NFKC');
    const limit = mode === 'unlimited' ? null : /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
    const quota = v.safeParse(draftQuotaSchema, { limit });
    if (!quota.success) return refuse('limit', 422);
    await setDraftQuota(c, actor, accountSub, quota.output);
    return seeOther(c, `${ADMIN_PATH}?notice=quota-saved`);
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
    return seeOther(c, `${ADMIN_PATH}?notice=${DECISION_NOTICES[input.decision]}`);
  });
}
