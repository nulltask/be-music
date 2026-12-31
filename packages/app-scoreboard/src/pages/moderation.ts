import { Check } from 'lucide-static';
import { Icon } from './components/icon.ts';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { html, renderHTML } from '@be-music/service-web-theme/server';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { AppEnv } from '../app.ts';
import { openDatabase, type Database } from '../db/client.ts';
import type { Cell, Row } from '../db/rows.ts';
import { score, scoreReport } from '../db/schema.ts';
import { holdReportedScore } from '../scores/hold.ts';
import { scoreHref } from './components/basics.ts';
import type { Messages } from './i18n/index.ts';
import { Layout, PageHeader } from './layout.ts';
import { accountsUnavailablePage, meta, notFound, pageMessages, withQuery, type PageContext } from './page.ts';

/** Whether the viewer has reported the play. A play takes one report from each viewer, so they get no second form. */
export async function hasReported(db: Database, scoreId: string, reporterId: string): Promise<boolean> {
  const report = await db.query.scoreReport.findFirst({
    where: and(eq(scoreReport.scoreId, scoreId), eq(scoreReport.reporterId, reporterId)),
    columns: { scoreId: true },
  });
  return report !== undefined;
}

export function ReportForm(id: string, messages: Messages, sent: boolean) {
  const t = messages.moderation;
  const receipt = html`<p role="status" class="flex items-center gap-2 text-sm">${Icon({ svg: Check })}${t.sent}</p>`;
  if (sent) return receipt;
  return html`<div data-report>
    <details class="card p-4">
      <summary class="cursor-pointer">${t.report}</summary>
      <form
        method="post"
        action=${scoreHref(id) + '/report'}
        class="space-y-3"
        data-report-form
        data-required=${t.reasonRequired}
        data-long=${t.reasonLong}
        data-failed=${t.failed}
        novalidate
      >
        <p class="text-muted-foreground text-sm leading-relaxed" id="report-help">${t.reportLead}</p>
        <div class="space-y-2">
          <label class="block text-sm font-medium" for="report-reason">${t.reason}</label>
          <textarea
            class="textarea w-full"
            rows="4"
            id="report-reason"
            name="reason"
            placeholder=${t.reasonExample}
            aria-describedby="report-help report-error report-count"
            required
          ></textarea>
          <div class="flex items-start justify-between gap-3 text-sm">
            <be-music-status id="report-error" role="alert" hidden></be-music-status>
            <span class="text-muted-foreground ms-auto shrink-0 tabular-nums" id="report-count"
              ><span data-report-count></span> / 500</span
            >
          </div>
        </div>
        <button class="btn" type="submit">${t.send}</button>
      </form>
    </details>
    <div hidden data-report-receipt>${receipt}</div>
  </div>`;
}

function validOrigin(c: PageContext) {
  return c.req.header('origin') === new URL(c.env.PUBLIC_ORIGIN ?? c.req.url).origin;
}

export function mountModeration(app: Hono<AppEnv>) {
  app.post('/scores/:id/report', bodyLimit({ maxSize: 8192 }), async (c) => {
    const viewer = c.get('viewer');
    if (!viewer || !validOrigin(c)) return c.body(null, 403);
    const id = c.req.param('id');
    const body = await c.req.parseBody();
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason || reason.length > 500) {
      const t = pageMessages(c).moderation;
      return c.text(reason ? t.reasonLong : t.reasonRequired, 400);
    }
    const db = openDatabase(c.env.DB);
    const found = await db.query.score.findFirst({
      where: and(eq(score.id, id), eq(score.hidden, false)),
      columns: { userId: true },
    });
    if (!found || found.userId === viewer.userId) return notFound(c, 'score');
    await db.insert(scoreReport).values({ scoreId: id, reporterId: viewer.userId, reason }).onConflictDoNothing();
    if (c.req.header('accept') === 'application/json') return c.body(null, 204);
    return c.redirect(scoreHref(id), 303);
  });
  app.get('/moderation', async (c) => {
    c.header('cache-control', 'private, no-store');
    if (c.get('accountsUnavailable')) return accountsUnavailablePage(c);
    if (!c.get('viewer')?.moderator) return notFound(c, 'page');
    const held = c.req.query('held') === '1';
    const page = Number(c.req.query('page') ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return notFound(c, 'page');
    const t = pageMessages(c).moderation;
    const rows = await openDatabase(c.env.DB).all<
      Row<'score', 'id' | 'hidden'> &
        Row<'chart', 'title'> &
        Row<'profile', 'handle'> & {
          reason: Cell<'score_report', 'reason'> | null;
          reporter: Cell<'score_report', 'reporter_id'> | null;
        }
    >(sql`
 select s.id,c.title,p.handle,s.hidden,${held ? sql`null` : sql`r.reason`} as reason, ${held ? sql`null` : sql`r.reporter_id`} as reporter from score s
 join chart c on c.chart_fingerprint=s.chart_fingerprint join profile p on p.user_id=s.user_id
 ${held ? sql`where s.moderated=1 order by s.updated_at desc,s.id` : sql`join score_report r on r.score_id=s.id where r.resolved_at is null order by r.created_at,s.id,r.reporter_id`}
 limit 51 offset ${(page - 1) * 50}`);
    return c.html(
      renderHTML(
        Layout({
          meta: { ...meta(c, t.title, t.title, [{ label: t.title }]), noindex: true },
          children: html` ${PageHeader({ title: t.title })}
            <nav class="flex gap-2">
              <a class="btn" href="/moderation">${t.open}</a><a class="btn" href="/moderation?held=1">${t.heldList}</a>
            </nav>
            ${
              rows.length
                ? rows.slice(0, 50).map(
                    (row) =>
                      html`<section class="card space-y-2 p-4">
                        <h2>${row.title} · @${row.handle}</h2>
                        <code>${row.id}</code>
                        ${row.hidden ? null : html`<a class="underline" href=${scoreHref(row.id)}>${t.status}</a>`}
                        ${row.reason ? html`<p class="break-words whitespace-pre-wrap">${row.reason}</p>` : null}
                        <form
                          method="post"
                          action=${'/moderation/' + encodeURIComponent(row.id)}
                          class="flex flex-wrap gap-2"
                        >
                          ${
                            held
                              ? html`<button class="btn" name="action" value="release">${t.release}</button>`
                              : html` <input type="hidden" name="reporter" value=${row.reporter} /><button
                                    class="btn"
                                    name="action"
                                    value="dismiss"
                                  >
                                    ${t.dismiss}
                                  </button>
                                  <button class="btn" name="action" value="hold">${t.hold}</button>`
                          }
                        </form>
                      </section>`,
                  )
                : html`<p>${t.empty}</p>`
            }
            ${rows.length > 50 ? html`<a class="btn" href=${withQuery(c, 'page', String(page + 1))}>${t.next}</a>` : null}`,
        }),
      ),
    );
  });
  app.post('/moderation/:id', async (c) => {
    const viewer = c.get('viewer');
    if (!viewer?.moderator || !validOrigin(c)) return c.body(null, 403);
    const { action, reporter } = await c.req.parseBody();
    const id = c.req.param('id');
    const db = openDatabase(c.env.DB);
    if (action === 'release') {
      // Never publish on the player's behalf. The owner can now choose to show the score.
      await db
        .update(score)
        .set({ moderated: false })
        .where(and(eq(score.id, id), eq(score.moderated, true)));
      return c.redirect('/moderation?held=1', 303);
    }
    if (action !== 'hold' && action !== 'dismiss') return c.body(null, 400);
    if (action === 'dismiss') {
      if (typeof reporter !== 'string' || !reporter) return c.body(null, 400);
      await db
        .update(scoreReport)
        .set({ resolvedBy: viewer.userId, resolvedAt: new Date() })
        .where(and(eq(scoreReport.scoreId, id), eq(scoreReport.reporterId, reporter), isNull(scoreReport.resolvedAt)));
    } else {
      await holdReportedScore(db, id, viewer.userId, Date.now());
    }
    return c.redirect('/moderation', 303);
  });
}
