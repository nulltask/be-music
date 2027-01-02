import type { Locale } from '@be-music/service-web-theme';
import { dialogCloseTemplate, html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { publisherPath } from '../browse/browse.ts';
import { DRAFT_QUOTA, MAX_DRAFT_QUOTA, type DraftQuotaView } from '../drafts/quotas.ts';
import type { ModerationQueue, QueuedReport } from '../moderation/moderation.ts';
import type { Intake } from '../operations/intake.ts';
import { actionIcon } from './action-icon.ts';
import { adminText, type AdminNotice, type AdminText } from './admin-text.ts';
import { compactList, compactRow } from './compact-list.ts';
import { formatDate } from './format.ts';
import { moderatedStudioPath } from './layout.ts';
import { publisherSearchForm } from './publisher-search.ts';
import { reportCategoryLabel } from './report-pages.ts';
import { TAKE_DOWN_CONFIRMATION } from './take-down.ts';
import { dialogButton, submitButton } from './team-pages.ts';
import { WAITING_RING_CLASS } from './waiting-status.ts';

/** What a limit's form may set: a number, no limit, or the default again. */
export const QUOTA_MODES = ['limit', 'unlimited', 'default'] as const;
export type QuotaMode = (typeof QUOTA_MODES)[number];

/** Why a limit was not saved, with what was typed. */
export interface QuotaError {
  reason: 'unknown' | 'limit';
  /** The Account whose own form was sent; left out for the form that names one. */
  accountSub?: string | undefined;
  artist: string;
  mode: QuotaMode;
  limit: string;
}

export interface AdminPageInput {
  queue: ModerationQueue;
  intake: Intake;
  quotas: readonly DraftQuotaView[];
  quotaError?: QuotaError | undefined;
  notice?: AdminNotice | undefined;
}

/** A dialog that says what a moderator's action does before its form is sent. */
function actionDialog(
  t: AdminText,
  input: {
    id: string;
    title: string;
    /** The track it is about. */
    subject?: string;
    warning: string;
    form: TemplateResult;
    /** The button that sends the form; left out where the form holds its own buttons. */
    submit?: TemplateResult;
  },
) {
  return html`<dialog class="dialog" id=${input.id} aria-labelledby=${`${input.id}-title`}>
    <div class="max-w-md">
      <header><h2 id=${`${input.id}-title`}>${input.title}</h2></header>
      <section class="grid gap-3 text-sm">
        ${input.subject === undefined ? nothing : html`<p class="font-medium wrap-anywhere">${input.subject}</p>`}
        <p class="flex items-start gap-2">
          <span class="shrink-0">${actionIcon('TriangleAlert')}</span><span>${input.warning}</span>
        </p>
        ${input.form}
      </section>
      ${
        input.submit === undefined
          ? nothing
          : html`<footer>
              <form method="dialog"><button class="btn max-sm:w-full" data-variant="outline">${t.cancel}</button></form>
              ${input.submit}
            </footer>`
      }
      ${dialogCloseTemplate(t.cancel)}
    </div>
  </dialog>`;
}

/** An optional line of text in a dialog, with what becomes of it. */
const textField = (input: { id: string; name: string; label: string; hint: string; max: number }) =>
  html`<div class="grid gap-1">
    <label class="grid gap-1"
      >${input.label}
      <input
        class="input"
        name=${input.name}
        maxlength=${String(input.max)}
        autocomplete="off"
        aria-describedby=${`${input.id}-hint`}
    /></label>
    <p class="text-muted-foreground text-xs" id=${`${input.id}-hint`}>${input.hint}</p>
  </div>`;

const noteField = (t: AdminText, id: string) =>
  textField({ id, name: 'note', label: t.note, hint: t.noteHint, max: 1000 });

/** What dismissing a report does to the Release's distribution, as `decideReport` decides it. */
export function dismissEffect(report: Pick<QueuedReport, 'release' | 'otherHolds'>) {
  const { held, state } = report.release;
  if (!held || state !== 'published') return 'unchanged';
  return report.otherHolds > 0 ? 'staysHeld' : 'resumes';
}

function decisions(t: AdminText, report: QueuedReport) {
  const { release } = report;
  const action = `/admin/reports/${report.id}/decision`;
  const subject = `${release.title} · ${t.revision(release.revision)}`;
  const hold = `hold-${report.id}`;
  const takeDown = `take-down-${report.id}`;
  const dismiss = `dismiss-${report.id}`;
  const canHold = release.state === 'published' && !release.held;
  return html`<div class="flex flex-wrap items-center gap-2">
      ${canHold ? dialogButton({ dialog: hold, variant: 'outline', label: html`${actionIcon('Pause')} ${t.hold.open}` }) : nothing}
      ${dialogButton({ dialog: takeDown, variant: 'outline', label: html`${actionIcon('CircleOff')} ${t.takeDown.open}` })}
      ${dialogButton({ dialog: dismiss, variant: 'outline', label: html`${actionIcon('X')} ${t.dismiss.open}` })}
    </div>
    ${
      canHold
        ? actionDialog(t, {
            id: hold,
            title: t.hold.title,
            subject,
            warning: t.hold.warning(release.revision),
            form: html`<form method="post" action=${action} id=${`${hold}-form`} data-update>
              <input type="hidden" name="decision" value="hold" />
              ${noteField(t, hold)}
            </form>`,
            submit: submitButton(`${hold}-form`, html`${actionIcon('Pause')} ${t.hold.submit}`, t.hold.busy),
          })
        : nothing
    }
    ${actionDialog(t, {
      id: takeDown,
      title: t.takeDown.title,
      subject,
      warning: release.state === 'published' ? t.takeDown.warning(release.revision) : t.takeDown.yanked,
      // The script that waits for the confirmation (client/forms.ts) finds the button inside the form.
      form: html`<form method="dialog" id=${`${takeDown}-cancel`} hidden></form>
        <form class="grid gap-3" method="post" action=${action} data-destructive-form>
          <input type="hidden" name="decision" value="takedown" />
          ${noteField(t, takeDown)}
          <label class="flex cursor-pointer items-start gap-2"
            ><input
              class="input mt-0.5 shrink-0"
              type="checkbox"
              name=${TAKE_DOWN_CONFIRMATION}
              value="yes"
              required
              autocomplete="off"
            />${t.takeDown.confirm}</label
          >
          <div class="mt-2 flex flex-wrap justify-end gap-2">
            <button class="btn" data-variant="outline" form=${`${takeDown}-cancel`} type="submit">${t.cancel}</button>
            <button class="btn group/submit" data-variant="destructive" type="submit" disabled data-confirm-action>
              <span class="inline-flex items-center gap-2 group-aria-busy/submit:hidden"
                >${actionIcon('CircleOff')} ${t.takeDown.submit}</span
              >
              <span class="hidden items-center gap-2 group-aria-busy/submit:inline-flex"
                ><span class=${WAITING_RING_CLASS} aria-hidden="true"></span>${t.takeDown.busy}</span
              >
            </button>
          </div>
        </form>`,
    })}
    ${actionDialog(t, {
      id: dismiss,
      title: t.dismiss.title,
      subject,
      warning: t.dismiss[dismissEffect(report)],
      form: html`<form method="post" action=${action} id=${`${dismiss}-form`} data-update>
        <input type="hidden" name="decision" value="dismiss" />
        ${noteField(t, dismiss)}
      </form>`,
      submit: submitButton(`${dismiss}-form`, html`${actionIcon('X')} ${t.dismiss.submit}`, t.dismiss.busy),
    })}`;
}

/** The public track page, or why there is none to open. */
function trackLink(t: AdminText, report: QueuedReport) {
  const { trackPage } = report;
  if (trackPage.href === null) {
    return html`<p class="text-muted-foreground text-sm">${t.noTrackPage[trackPage.because]}</p>`;
  }
  return html`<a
    class="btn w-fit"
    data-variant="outline"
    data-size="sm"
    href=${trackPage.href}
    target="_blank"
    rel="noopener"
    >${actionIcon('ExternalLink')} ${t.openTrack}</a
  >`;
}

function reportCard(t: AdminText, locale: Locale, report: QueuedReport) {
  const { release, publisher } = report;
  const heading = `report-${report.id}`;
  return html`<li>
    <section class="card" data-size="sm" aria-labelledby=${heading}>
      <header class="grid gap-1">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="min-w-0 font-semibold wrap-anywhere" id=${heading}>${release.title}</h3>
          ${
            release.state !== 'published'
              ? html`<span class="badge" data-variant="secondary">${t.yanked}</span>`
              : release.held
                ? html`<span class="badge" data-variant="destructive">${actionIcon('TriangleAlert')} ${t.held}</span>`
                : nothing
          }
        </div>
        <p class="text-sm">${reportCategoryLabel(locale, report.category)} · ${formatDate(report.createdAt, locale)}</p>
        <p class="text-muted-foreground text-sm wrap-anywhere">
          <a class="underline underline-offset-4" href=${publisherPath(publisher)} target="_blank" rel="noopener"
            >${publisher.name}</a
          >
          · ${t.revision(release.revision)}
        </p>
      </header>
      <section class="grid min-w-0 gap-4 text-sm">
        <div class="flex flex-wrap items-center gap-2">
          ${trackLink(t, report)}
          <a
            class="btn w-fit"
            data-variant="outline"
            data-size="sm"
            href=${moderatedStudioPath(publisher.id)}
            data-moderated-studio
            >${actionIcon('Eye')} ${t.studio.open}</a
          >
        </div>
        ${
          report.details === null
            ? html`<p class="text-destructive">${t.noDetails}</p>`
            : html`<p class="wrap-anywhere whitespace-pre-wrap">${report.details}</p>`
        }
        ${
          (['contact', 'name', 'work', 'basis'] as const).some((field) => report[field] !== null)
            ? html`<dl class="grid gap-2">
                ${(['contact', 'name', 'work', 'basis'] as const).map((field) =>
                  report[field] === null
                    ? nothing
                    : html`<div>
                        <dt class="text-muted-foreground text-xs">${t[field]}</dt>
                        <dd class="wrap-anywhere whitespace-pre-wrap">${report[field]}</dd>
                      </div>`,
                )}
              </dl>`
            : nothing
        }
        <details class="text-muted-foreground min-w-0" data-report-technical>
          <summary class="cursor-pointer">${t.technical}</summary>
          <div class="mt-2 grid gap-1">
            <p>${t.reporter}: <code class="break-all">${report.reporterSub ?? '-'}</code></p>
            <p>${t.reportId}: <code class="break-all">${report.id}</code></p>
            <p>${t.releaseId}: <code class="break-all">${release.id}</code></p>
            <p><a class="underline underline-offset-4" href=${release.manifestURL}>${t.manifest}</a></p>
          </div>
        </details>
        ${decisions(t, report)}
      </section>
    </section>
  </li>`;
}

function intakeSection(t: AdminText, locale: Locale, intake: Intake) {
  const words = intake.paused ? t.intake.resume : t.intake.pause;
  const id = 'intake-dialog';
  const icon = actionIcon(intake.paused ? 'Play' : 'Pause');
  return html`<section class="grid gap-3" aria-labelledby="intake-heading">
    <h2 class="text-lg font-semibold" id="intake-heading">${t.intake.heading}</h2>
    <p class="flex items-center gap-2 text-sm font-medium" data-intake=${intake.paused ? 'paused' : 'open'}>
      ${actionIcon(intake.paused ? 'TriangleAlert' : 'Check')} ${intake.paused ? t.intake.paused : t.intake.open}
    </p>
    ${
      intake.paused
        ? html`<div class="text-muted-foreground grid gap-1 text-sm">
            ${
              intake.updatedAt === undefined
                ? nothing
                : html`<p>${t.intake.since}: ${formatDate(intake.updatedAt, locale)}</p>`
            }
            ${intake.reason === undefined ? nothing : html`<p class="wrap-anywhere">${t.intake.reason}: ${intake.reason}</p>`}
          </div>`
        : nothing
    }
    ${dialogButton({ dialog: id, variant: 'outline', label: html`${icon} ${words.open}` })}
    ${actionDialog(t, {
      id,
      title: words.title,
      warning: words.warning,
      form: html`<form method="post" action="/admin/intake" id="intake-form" data-update>
        <input type="hidden" name="paused" value=${intake.paused ? 'false' : 'true'} />
        ${
          intake.paused
            ? nothing
            : textField({
                id: 'intake-reason',
                name: 'reason',
                label: t.intake.pause.reason,
                hint: t.intake.pause.reasonHint,
                max: 500,
              })
        }
      </form>`,
      submit: submitButton('intake-form', html`${icon} ${words.submit}`, words.busy, !intake.paused),
    })}
  </section>`;
}

const QUOTA_ACTION = '/admin/draft-quotas';

/** The dialog that sets a limit: of `quota`'s Account, or of one searched for in it. */
function quotaDialog(
  t: AdminText,
  locale: Locale,
  input: { id: string; quota?: DraftQuotaView; name?: string; error?: QuotaError | undefined },
) {
  const { id, quota, error } = input;
  const number = (value: number) => value.toLocaleString(locale);
  const mode = error?.mode ?? (quota?.limit === null ? 'unlimited' : 'limit');
  const modes = quota === undefined ? QUOTA_MODES.filter((value) => value !== 'default') : QUOTA_MODES;
  const errorId = `${id}-error`;
  const wrong = (reason: QuotaError['reason']) => error?.reason === reason;
  const alert = (message: string) =>
    html`<p class="text-destructive text-xs" role="alert" id=${errorId} data-form-error>${message}</p>`;
  return html`<dialog
    class="dialog"
    id=${id}
    aria-labelledby=${`${id}-title`}
    ?data-open-on-load=${error !== undefined}
  >
    <div class="max-w-md overflow-y-auto">
      <header><h2 id=${`${id}-title`}>${t.quota.title}</h2></header>
      <section>
        <form
          class="group/quota grid gap-4 text-sm"
          method="post"
          action=${QUOTA_ACTION}
          id=${`${id}-form`}
          data-update
        >
          ${
            quota === undefined
              ? html`<div class="grid gap-1">
                  <label class="grid gap-1"
                    >${t.quota.user}
                    <input
                      class="input"
                      name="artist"
                      value=${error?.artist ?? ''}
                      placeholder=${t.quota.userPlaceholder}
                      data-suggest-url="/admin/artist-suggestions"
                      data-suggest-list="quota-suggestions"
                      data-suggest-empty=${t.quota.noUser}
                      required
                      maxlength="64"
                      autocomplete="off"
                      aria-invalid=${wrong('unknown') ? 'true' : nothing}
                      aria-describedby=${wrong('unknown') ? errorId : nothing}
                  /></label>
                  ${wrong('unknown') ? alert(t.quota.errors.unknown) : nothing}
                  <div class="h-32 overflow-y-auto">
                    <div class="not-data-open:sr-only rounded-md border p-1" id="quota-suggestions"></div>
                  </div>
                </div>`
              : html`<p class="font-medium wrap-anywhere">${input.name}</p>
                  <input type="hidden" name="account" value=${quota.accountSub} />`
          }
          <fieldset class="grid gap-1">
            <legend class="mb-1 font-medium">${t.quota.limit}</legend>
            ${modes.map(
              (value) =>
                html`<label class="flex items-center gap-2 py-2 sm:py-0.5"
                  ><input class="input" type="radio" name="mode" value=${value} ?checked=${value === mode} />
                  ${value === 'default' ? t.quota.modes.default(number(DRAFT_QUOTA)) : t.quota.modes[value]}</label
                >`,
            )}
          </fieldset>
          <div class="hidden gap-1 group-has-[input[value=limit]:checked]/quota:grid">
            <label class="grid gap-1"
              >${t.quota.count}
              <input
                class="input"
                name="limit"
                value=${error?.limit ?? String(quota?.limit ?? DRAFT_QUOTA)}
                inputmode="numeric"
                maxlength="16"
                autocomplete="off"
                aria-invalid=${wrong('limit') ? 'true' : nothing}
                aria-describedby=${wrong('limit') ? errorId : nothing}
            /></label>
            ${wrong('limit') ? alert(t.quota.errors.limit(number(MAX_DRAFT_QUOTA))) : nothing}
          </div>
        </form>
      </section>
      <footer>
        <form method="dialog"><button class="btn max-sm:w-full" data-variant="outline">${t.cancel}</button></form>
        ${submitButton(`${id}-form`, html`${actionIcon('Check')} ${t.quota.submit}`, t.quota.busy)}
      </footer>
      ${dialogCloseTemplate(t.cancel)}
    </div>
  </dialog>`;
}

function quotaSection(t: AdminText, locale: Locale, quotas: readonly DraftQuotaView[], error: QuotaError | undefined) {
  const number = (value: number) => value.toLocaleString(locale);
  const nameOf = ({ artist, accountSub }: DraftQuotaView) =>
    artist === null ? accountSub : `${artist.displayName} (@${artist.slug})`;
  const dialogOf = (quota: DraftQuotaView) => `quota-${quota.accountSub}`;
  return html`<section class="grid min-w-0 gap-3" aria-labelledby="quotas-heading">
    <h2 class="text-lg font-semibold" id="quotas-heading">${t.quota.heading}</h2>
    <p class="text-muted-foreground text-sm">${t.quota.lead(number(DRAFT_QUOTA))}</p>
    ${
      quotas.length === 0
        ? html`<p class="text-muted-foreground text-sm">${t.quota.none}</p>`
        : compactList(
            t.quota.heading,
            quotas.map((quota) =>
              compactRow({
                title: nameOf(quota),
                titleHint: nameOf(quota),
                details: [
                  quota.limit === null ? t.quota.unlimited : t.quota.perDay(number(quota.limit)),
                  t.quota.started(number(quota.started)),
                ],
                end: dialogButton({
                  dialog: dialogOf(quota),
                  variant: 'outline',
                  small: true,
                  label: html`${t.quota.change}`,
                  name: t.quota.changeOf(nameOf(quota)),
                }),
              }),
            ),
          )
    }
    ${dialogButton({ dialog: 'quota-dialog', variant: 'outline', label: html`${actionIcon('Plus')} ${t.quota.add}` })}
    ${quotaDialog(t, locale, { id: 'quota-dialog', error: error?.accountSub === undefined ? error : undefined })}
    ${quotas.map((quota) =>
      quotaDialog(t, locale, {
        id: dialogOf(quota),
        quota,
        name: nameOf(quota),
        error: error?.accountSub === quota.accountSub ? error : undefined,
      }),
    )}
  </section>`;
}

/** The moderators' page: the report queue, then the intake and the registration limits (docs/registry-spec.md sections 3.1, 9.3 and 10.1). */
export function adminBody(
  locale: Locale,
  { queue, intake, quotas, quotaError, notice }: AdminPageInput,
): TemplateResult {
  const t = adminText(locale);
  return html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${t.heading}</h1>
      ${
        notice === undefined
          ? nothing
          : html`<p class="flex items-center gap-2 text-sm" role="status" data-admin-notice=${notice}>
              <span class="shrink-0">${actionIcon(notice === 'already-decided' ? 'TriangleAlert' : 'Check')}</span
              >${t.notices[notice]}
            </p>`
      }
    </div>
    <section class="grid min-w-0 gap-3" aria-labelledby="reports-heading">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-lg font-semibold" id="reports-heading">${t.reports}</h2>
        ${queue.open === 0 ? nothing : html`<p class="text-muted-foreground text-sm">${t.open(queue.open)}</p>`}
      </div>
      ${
        queue.reports.length === 0
          ? html`<p class="text-muted-foreground text-sm">${t.none}</p>`
          : html`${
                queue.open > queue.reports.length
                  ? html`<p class="text-muted-foreground text-sm">${t.oldest(queue.reports.length)}</p>`
                  : nothing
              }
              <ul class="grid min-w-0 gap-4">
                ${queue.reports.map((report) => reportCard(t, locale, report))}
              </ul>`
      }
    </section>
    <section class="grid gap-3" aria-labelledby="studio-heading">
      <h2 class="text-lg font-semibold" id="studio-heading">${t.studio.heading}</h2>
      <p class="text-muted-foreground text-sm">${t.studio.lead}</p>
      ${publisherSearchForm(locale)}
    </section>
    ${intakeSection(t, locale, intake)} ${quotaSection(t, locale, quotas, quotaError)}`;
}
