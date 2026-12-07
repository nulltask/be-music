import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { ReportListing } from '../moderation/moderation.ts';
import { pageText } from './text.ts';

/** The moderators' report queue (docs/registry-spec.md sections 3.1 and 10.1). */
export function adminBody(locale: Locale, reports: ReportListing[]): TemplateResult {
  const t = pageText(locale);
  return html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${t.admin.heading}</h1>
      <p class="text-muted-foreground text-sm">${t.admin.lead}</p>
    </div>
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
                  ${report.contact === null ? nothing : html`<p>${t.admin.contact}: ${report.contact}</p>`}
                  <form
                    class="flex flex-wrap items-end gap-2"
                    method="post"
                    action=${`/admin/reports/${report.id}/decision`}
                  >
                    <label class="grid gap-1"
                      >${t.admin.note} <input class="input" name="note" maxlength="1000" autocomplete="off"
                    /></label>
                    <button class="btn" data-variant="destructive" name="decision" value="takedown" type="submit">
                      ${t.admin.takeDown}
                    </button>
                    <button class="btn" data-variant="outline" name="decision" value="dismiss" type="submit">
                      ${t.admin.dismiss}
                    </button>
                  </form>
                </section>
              </section>`,
          )
    }`;
}
