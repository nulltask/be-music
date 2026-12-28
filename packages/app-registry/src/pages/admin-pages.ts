import { actionIcon } from './action-icon.ts';
import type { Locale } from '@be-music/service-web-theme';
import type { Intake } from '../operations/intake.ts';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { ReportListing } from '../moderation/moderation.ts';
import { pageText } from './text.ts';

/** The moderators' report queue (docs/registry-spec.md sections 3.1 and 10.1). */
export function adminBody(locale: Locale, reports: ReportListing[], intake: Intake): TemplateResult {
  const t = pageText(locale);
  return html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${t.admin.heading}</h1>
      <p class="text-muted-foreground text-sm">${t.admin.lead}</p>
    </div>
    <section class="card" data-size="sm" aria-labelledby="intake-heading">
      <header><h2 id="intake-heading">${t.admin.intake}</h2></header>
      <section class="grid gap-3 text-sm">
        <p role="status" class=${intake.paused ? 'text-destructive' : ''}>
          ${intake.paused ? t.admin.intakePaused(intake.reason) : t.admin.intakeOpen}
        </p>
        <form class="flex flex-wrap items-end gap-2" method="post" action="/admin/intake">
          <input type="hidden" name="paused" value=${intake.paused ? 'false' : 'true'} />
          ${
            intake.paused
              ? nothing
              : html`<label class="grid gap-1"
                  >${t.admin.intakeReason} <input class="input" name="reason" maxlength="500" autocomplete="off"
                /></label>`
          }
          <button class="btn" data-variant=${intake.paused ? nothing : 'destructive'} type="submit">
            ${actionIcon(intake.paused ? 'Play' : 'Pause')} ${intake.paused ? t.admin.resume : t.admin.pause}
          </button>
        </form>
      </section>
    </section>
    ${
      reports.length === 0
        ? html`<p class="text-sm">${t.admin.none}</p>`
        : reports.map(
            (report) =>
              html`<section class="card" data-size="sm" aria-label=${report.release.title}>
                <header>
                  <h2>${report.release.title}</h2>
                  <p class="text-muted-foreground text-sm">
                    <code>${report.category}</code> · ${report.createdAt}
                    ${report.release.held ? html`· <span class="badge" data-variant="destructive">${t.admin.held}</span>` : nothing}
                  </p>
                </header>
                <section class="grid gap-2 text-sm">
                  <p class="whitespace-pre-wrap">${report.details ?? ''}</p>
                  <p>
                    ${t.admin.release}: <a href=${report.release.manifestURL}>revision ${report.release.revision}</a>
                  </p>
                  <p>${t.admin.reporter}: <code>${report.reporterSub ?? '-'}</code></p>
                  ${(['name', 'contact', 'work', 'basis'] as const).map((field) =>
                    report[field] === null
                      ? nothing
                      : html`<p class="whitespace-pre-wrap">${t.admin[field]}: ${report[field]}</p>`,
                  )}
                  <form
                    class="flex flex-wrap items-end gap-2"
                    method="post"
                    action=${`/admin/reports/${report.id}/decision`}
                  >
                    <label class="grid gap-1"
                      >${t.admin.note} <input class="input" name="note" maxlength="1000" autocomplete="off"
                    /></label>
                    <button class="btn" data-variant="destructive" name="decision" value="takedown" type="submit">
                      ${actionIcon('CircleOff')} ${t.admin.takeDown}
                    </button>
                    <button class="btn" data-variant="outline" name="decision" value="dismiss" type="submit">
                      ${actionIcon('X')} ${t.admin.dismiss}
                    </button>
                  </form>
                </section>
              </section>`,
          )
    }`;
}
