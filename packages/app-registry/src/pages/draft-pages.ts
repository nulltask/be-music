import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, progressTemplate, type TemplateResult } from '@be-music/service-web-theme/server';
import type { DraftState } from '../db/schema.ts';
import { FINAL_DRAFT_STATES, JOB_HELD_DRAFT_STATES, type DraftView } from '../drafts/drafts.ts';
import type { JobView } from '../drafts/inventory.ts';
import type { DraftSummary } from '../drafts/list.ts';
import { JOB_STAGES, jobProgressOf, type JobStage } from '../jobs/progress.ts';
import { RIGHTS_USES } from '../drafts/rights-model.ts';
import type { UploadSessionView } from '../drafts/uploads.ts';
import { RIGHTS_ROLES } from '../db/schema.ts';
import type { MyPublishers } from '../publishers/organizations.ts';
import type { PrepareSummary } from '../prepare/run.ts';
import type { ReleaseView } from '../releases/publish.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { grantControl } from './compilation-pages.ts';
import { compilationText } from './compilation-text.ts';
import { courseText } from './course-text.ts';
import { tableText } from './table-text.ts';
import { takeDownControl } from './take-down.ts';
import { pageText, type PageText } from './text.ts';

/** Draft states whose files may still change from the page; a running scan holds them. */
const UPLOADABLE_STATES: ReadonlySet<DraftState> = new Set([
  'DRAFT',
  'UPLOADING',
  'UPLOADED',
  'SCANNED',
  'NEEDS_FIX',
  'FAILED',
  'CANCELLED',
]);

const formatDate = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'ja' ? 'ja-JP' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(iso));

const stateBadge = (t: PageText, state: DraftState) =>
  html`<span class="badge" data-variant=${state === 'NEEDS_FIX' || state === 'FAILED' ? 'destructive' : 'secondary'}
    >${t.states[state]}</span
  >`;

const section = (id: string, title: string, body: TemplateResult | typeof nothing) =>
  html`<section class="card" data-size="sm" aria-labelledby=${`${id}-heading`} id=${id}>
    <header><h2 id=${`${id}-heading`}>${title}</h2></header>
    <section class="grid gap-4">${body}</section>
  </section>`;

/** Sign-in prompt for a signed-out visitor or a guest. */
export function signInBody(locale: Locale, guest: boolean): TemplateResult {
  const t = pageText(locale);
  return html`<div class="grid gap-4">
    <h1 class="text-2xl font-semibold tracking-tight">${t.drafts}</h1>
    <p class="text-muted-foreground">${guest ? t.guestLead : t.signInLead}</p>
    ${guest ? nothing : html`<p><a class="btn no-underline" href="/api/auth/sign-in?returnTo=%2F">${t.signIn}</a></p>`}
  </div>`;
}

/** The track list (section 3.1): every draft the Account may author, and a form to start one. */
export function draftsBody(
  locale: Locale,
  input: { publishers: MyPublishers; drafts: DraftSummary[] },
): TemplateResult {
  const t = pageText(locale);
  const options = [
    ...(input.publishers.artist === null ? [] : [input.publishers.artist]),
    ...input.publishers.organizations,
  ];
  return html`<div>
      <h1 class="text-2xl font-semibold tracking-tight">${t.drafts}</h1>
      <p class="text-muted-foreground text-sm">${t.draftsLead}</p>
      <p class="flex gap-4 text-sm">
        <a href="/compilations">${compilationText(locale).compilations} →</a>
        <a href="/courses">${courseText(locale).courses} →</a>
        <a href="/difficulty-tables">${tableText(locale).tables} →</a>
      </p>
    </div>
    ${section(
      'new',
      t.newDraft,
      html`<form class="flex flex-wrap items-end gap-2" method="post" action="/drafts">
        <label class="grid gap-1 text-sm"
          >${t.publisher}
          <select class="select" name="publisherId" required>
            ${options.map((publisher) => html`<option value=${publisher.id}>${publisher.displayName}</option>`)}
          </select></label
        >
        <label class="grid gap-1 text-sm"
          >${t.title} <input class="input" name="title" maxlength="256" autocomplete="off"
        /></label>
        <button class="btn" type="submit">${t.create}</button>
      </form>`,
    )}
    ${
      input.drafts.length === 0
        ? html`<p class="text-muted-foreground">${t.noDrafts}</p>`
        : html`<div class="table-container">
            <table class="table">
              <thead>
                <tr>
                  <th>${t.title}</th>
                  <th>${t.publisher}</th>
                  <th>${t.state}</th>
                  <th>${t.updated}</th>
                </tr>
              </thead>
              <tbody>
                ${input.drafts.map(
                  (draft) =>
                    html`<tr>
                      <td><a href=${`/drafts/${draft.id}`}>${draft.title ?? t.untitled}</a></td>
                      <td>${draft.publisher.displayName}</td>
                      <td>${stateBadge(t, draft.state)}</td>
                      <td>${formatDate(draft.updatedAt, locale)}</td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </div>`
    }`;
}

export interface DraftShareLinks {
  /** The public track page; only a public Release is listed. */
  trackURL: string | null;
  /** Be-Music Play opened on the Release; a private one has none. */
  playURL: string | null;
}

export interface DraftPageInput {
  draft: DraftView;
  uploads: UploadSessionView[];
  job: JobView | null;
  report: ScanReport | null;
  /** The summary of the latest preparation of the current generation, once one succeeded. */
  prepared: PrepareSummary | null;
  /** The Release the draft became, once published. */
  release?: ReleaseView | null;
  /** Whether every public Compilation may list the Release; `undefined` when the actor cannot manage that. */
  publicGranted?: boolean;
  /** Where others reach the published Release: its public track page and Be-Music Play, when its visibility allows. */
  share?: DraftShareLinks;
  /** A message after a form was sent: saved, or the draft changed meanwhile. */
  notice?: 'saved' | 'stale';
}

/** Why a draft's files cannot change from the page, for a state outside {@link UPLOADABLE_STATES}. */
export function uploadLockReason(state: DraftState): 'scanning' | 'prepared' | 'published' {
  if (state === 'PUBLISHED' || state === 'YANKED') return 'published';
  if (state === 'PREPARING' || state === 'READY') return 'prepared';
  return 'scanning';
}

function uploadSection(t: PageText, input: DraftPageInput) {
  const completed = input.uploads.filter((upload) => upload.state === 'completed').length;
  const body = UPLOADABLE_STATES.has(input.draft.state)
    ? html`<p class="text-muted-foreground text-sm">${t.uploadLead}</p>
        <div class="grid gap-3" data-upload data-draft-id=${input.draft.id}>
          <div class="flex flex-wrap gap-2">
            <label class="btn" data-variant="outline"
              >${t.chooseFiles} <input class="sr-only" type="file" multiple
            /></label>
            <label class="btn" data-variant="outline"
              >${t.chooseFolder} <input class="sr-only" type="file" webkitdirectory data-folder
            /></label>
          </div>
          <div class="text-muted-foreground rounded-md border border-dashed p-6 text-center text-sm" data-drop-zone>
            ${t.dropHere}
          </div>
          <div data-upload-status></div>
        </div>`
    : html`<p class="text-muted-foreground text-sm">${t.uploadLocked[uploadLockReason(input.draft.state)]}</p>`;
  const published = input.draft.state === 'PUBLISHED' || input.draft.state === 'YANKED';
  return section(
    'files',
    t.upload,
    html`${body} ${published ? nothing : html`<p class="text-sm">${t.uploadedFiles(completed)}</p>`}
    ${uploadNext(t, input)}`,
  );
}

/**
 * What to do with files already sent, for an author who comes back to the draft: finish the upload when every file
 * arrived, or pick the same files again when some are partly sent. The upload script hides it once it starts sending.
 */
function uploadNext(t: PageText, input: DraftPageInput) {
  const { draft, uploads } = input;
  if (draft.state !== 'UPLOADING' || uploads.length === 0) return nothing;
  const open = uploads.filter((upload) => upload.state === 'open').length;
  if (open > 0) {
    return html`<p class="text-muted-foreground text-sm" data-upload-next>${t.unfinishedUploads(open)}</p>`;
  }
  return html`<form class="grid gap-2" method="post" action=${`/drafts/${draft.id}/commit`} data-upload-next>
    <p class="text-muted-foreground text-sm">${t.finishLead}</p>
    <input type="hidden" name="generation" value=${String(draft.generation)} />
    <div><button class="btn" type="submit">${t.finishUpload}</button></div>
  </form>`;
}

/**
 * The draft's latest job when it is of `kind`. A scan stays current across settings edits, which keep the files; a
 * preparation only for the generation it prepared.
 */
const currentJob = (input: DraftPageInput, kind: 'scan' | 'prepare') =>
  input.job !== null && input.job.kind === kind && (kind === 'scan' || input.job.generation === input.draft.generation)
    ? input.job
    : null;

/**
 * How far a running job is: its stage among the stages of its kind, and a bar of the stage's items. Nothing until the
 * job has reported, and no bar for a stage of one item (the analysis, the manifest).
 */
function jobProgressView(t: PageText, job: JobView) {
  const progress = jobProgressOf(job.progress);
  const stages: readonly JobStage[] = JOB_STAGES[job.kind === 'scan' ? 'scan' : 'prepare'];
  const step = progress === undefined ? -1 : stages.indexOf(progress.stage);
  if (progress === undefined || step < 0) return nothing;
  const counted = progress.total > 1;
  return html`<div class="grid gap-1" data-job-progress=${progress.stage}>
    <p class="text-sm">
      ${t.jobStep(step + 1, stages.length, t.jobStage[progress.stage])}${
        counted
          ? html` <span class="text-muted-foreground">${t.jobCount(Math.floor(progress.done), progress.total)}</span>`
          : nothing
      }
    </p>
    ${counted ? progressTemplate({ value: progress.done, max: progress.total, label: t.jobStage[progress.stage] }) : nothing}
  </div>`;
}

function scanStatus(t: PageText, input: DraftPageInput) {
  if (input.job?.kind === 'prepare') return nothing;
  const job = currentJob(input, 'scan');
  if (job === null) return html`<p class="text-sm">${t.noScan}</p>`;
  const lastError = (job.progress as { lastError?: string }).lastError;
  const cancel = html`<form method="post" action=${`/jobs/${job.id}/cancel`}>
    <button class="btn" data-variant="outline" data-size="sm" type="submit">${t.cancelScan}</button>
  </form>`;
  const retry = html`<form method="post" action=${`/jobs/${job.id}/retry`}>
    <button class="btn" data-size="sm" type="submit">${t.retryScan}</button>
  </form>`;
  switch (job.state) {
    case 'queued':
      return html`<p class="text-sm" aria-live="polite">${t.scanQueued}</p>
        ${cancel}`;
    case 'running':
      return html`<p class="text-sm" aria-live="polite">${t.scanning}</p>
        ${jobProgressView(t, job)} ${cancel}`;
    case 'failed':
      return html`<div class="alert" data-variant="destructive" role="alert">
          <section>${t.scanFailed(lastError)}</section>
        </div>
        ${retry}`;
    case 'cancelled':
      return html`<p class="text-sm">${t.scanCancelled}</p>
        ${retry}`;
    case 'succeeded':
      return nothing;
  }
}

function reportBody(t: PageText, report: ScanReport) {
  const { summary } = report;
  return html`<p class="text-sm">${t.summary(summary.files, summary.charts, summary.errors, summary.warnings)}</p>
    ${
      report.charts.length === 0
        ? nothing
        : html`<h3 class="font-medium">${t.charts}</h3>
            <div class="table-container">
              <table class="table">
                <thead>
                  <tr>
                    <th>${t.chart}</th>
                    <th>${t.title}</th>
                    <th>${t.mode}</th>
                    <th>${t.bpm}</th>
                    <th>${t.encoding}</th>
                    <th>MD5</th>
                  </tr>
                </thead>
                <tbody>
                  ${report.charts.map(
                    (chart) =>
                      html`<tr>
                        <td><code>${chart.path}</code></td>
                        <td>
                          ${chart.title}${chart.subtitle === undefined ? nothing : html` <small>${chart.subtitle}</small>`}
                        </td>
                        <td>${chart.mode}</td>
                        <td>${chart.bpm}</td>
                        <td>${chart.encoding}</td>
                        <td><code class="text-xs">${chart.md5}</code></td>
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>`
    }
    <h3 class="font-medium">${t.issues}</h3>
    ${
      report.issues.length === 0
        ? html`<p class="text-sm">${t.noIssues}</p>`
        : html`<ul class="grid gap-1 text-sm">
            ${report.issues.map(
              (issue) =>
                html`<li data-severity=${issue.severity}>
                  <strong class=${issue.severity === 'error' ? 'text-destructive' : ''}
                    >${t.severity[issue.severity]}</strong
                  >
                  ${issue.path === '' ? nothing : html`<code>${issue.path}</code>`} ${t.issueCodes[issue.code]}
                  <span class="text-muted-foreground">${issue.message}</span>
                </li>`,
            )}
          </ul>`
    }`;
}

/** Whether the draft refuses a settings edit now: a job holds it, or it is published. Its save buttons are off. */
const settingsLocked = (draft: DraftView) =>
  JOB_HELD_DRAFT_STATES.has(draft.state) || FINAL_DRAFT_STATES.has(draft.state);

function informationSection(t: PageText, draft: DraftView) {
  const track = draft.config.track ?? {};
  const field = (name: 'title' | 'artist' | 'genre', label: string) =>
    html`<label class="grid gap-1 text-sm"
      >${label} <input class="input" name=${name} maxlength="256" autocomplete="off" value=${track[name] ?? ''}
    /></label>`;
  return section(
    'information',
    t.information,
    html`<form class="grid gap-3" method="post" action=${`/drafts/${draft.id}/information`}>
      <input type="hidden" name="generation" value=${String(draft.generation)} />
      ${field('title', t.title)} ${field('artist', t.artist)} ${field('genre', t.genre)}
      <div><button class="btn" type="submit" ?disabled=${settingsLocked(draft)}>${t.save}</button></div>
    </form>`,
  );
}

function rightsSection(t: PageText, locale: Locale, draft: DraftView) {
  const declaration = draft.rights.declaration;
  const rights = draft.config.rights;
  const role = declaration?.role ?? 'author';
  return section(
    'rights',
    t.rights,
    html`<p class="text-muted-foreground text-sm">${t.rightsLead}</p>
      <p class="text-sm" data-declaration>
        ${
          declaration === null
            ? t.notDeclared
            : t.declared(
                t.roles[declaration.role],
                formatDate(declaration.declaredAt, locale),
                declaration.termsVersion,
              )
        }
      </p>
      ${
        draft.rights.missingUses.length === 0
          ? nothing
          : html`<div class="alert" data-variant="destructive" role="alert">
              <section>${t.missingUses} ${draft.rights.missingUses.map((use) => t.uses[use]).join(', ')}</section>
            </div>`
      }
      <form class="grid gap-3" method="post" action=${`/drafts/${draft.id}/rights`}>
        <input type="hidden" name="generation" value=${String(draft.generation)} />
        <input type="hidden" name="termsVersion" value=${draft.rights.termsVersion} />
        <fieldset class="grid gap-1 text-sm">
          <legend class="font-medium">${t.role}</legend>
          ${RIGHTS_ROLES.map(
            (value) =>
              html`<label class="flex items-center gap-2"
                ><input class="input" type="radio" name="role" value=${value} ?checked=${value === role} required />
                ${t.roles[value]}</label
              >`,
          )}
        </fieldset>
        <fieldset class="grid gap-1 text-sm">
          ${RIGHTS_USES.map(
            (use) =>
              html`<label class="flex items-center gap-2"
                ><input class="input" type="checkbox" name="uses" value=${use} ?checked=${rights?.[use] ?? false} />
                ${t.uses[use]}</label
              >`,
          )}
        </fieldset>
        <label class="grid gap-1 text-sm"
          >${t.sourceURL}
          <input class="input" type="url" name="sourceURL" maxlength="2048" value=${declaration?.sourceURL ?? ''}
        /></label>
        <label class="grid gap-1 text-sm"
          >${t.licenseExpression}
          <input class="input" name="licenseExpression" maxlength="256" value=${rights?.licenseExpression ?? ''}
        /></label>
        <label class="grid gap-1 text-sm"
          >${t.licenseURL}
          <input class="input" type="url" name="licenseURL" maxlength="2048" value=${rights?.licenseURL ?? ''}
        /></label>
        <label class="grid gap-1 text-sm"
          >${t.attribution}
          <textarea class="textarea" name="attribution" maxlength="16384">${rights?.attribution ?? ''}</textarea>
        </label>
        <label class="flex items-center gap-2 text-sm"
          ><input class="input" type="checkbox" name="agree" value="1" required /> ${t.agree(
            draft.rights.termsVersion,
          )}</label
        >
        <div><button class="btn" type="submit" ?disabled=${settingsLocked(draft)}>${t.declare}</button></div>
      </form>`,
  );
}

function prepareStatus(t: PageText, input: DraftPageInput) {
  const job = currentJob(input, 'prepare');
  if (job === null || job.state === 'succeeded') return nothing;
  const lastError = (job.progress as { lastError?: string }).lastError;
  const form = (action: 'cancel' | 'retry') =>
    html`<form method="post" action=${`/jobs/${job.id}/${action}`}>
      <button class="btn" data-variant=${action === 'cancel' ? 'outline' : nothing} data-size="sm" type="submit">
        ${action === 'cancel' ? t.prepare.cancel : t.prepare.retry}
      </button>
    </form>`;
  switch (job.state) {
    case 'queued':
    case 'running':
      return html`<p class="text-sm" aria-live="polite">
          ${job.state === 'queued' ? t.prepare.queued : t.prepare.running}
        </p>
        ${job.state === 'running' ? jobProgressView(t, job) : nothing} ${form('cancel')}`;
    case 'failed':
      return html`<div class="alert" data-variant="destructive" role="alert">
          <section>${t.prepare.failed(lastError)}</section>
        </div>
        ${form('retry')}`;
    case 'cancelled':
      return html`<p class="text-sm">${t.prepare.cancelled}</p>
        ${form('retry')}`;
  }
}

/** Preparing the release and trying it in the player (docs/registry-spec.md sections 3.3 and 5). */
function prepareSection(t: PageText, input: DraftPageInput) {
  const { draft, prepared } = input;
  // A published draft is done with preparing; the Publish section tells what became of it.
  if (draft.state === 'PUBLISHED' || draft.state === 'YANKED') return nothing;
  const scanned = draft.state === 'SCANNED' || draft.state === 'READY';
  const declared =
    draft.rights.declaration !== null &&
    draft.rights.missingUses.length === 0 &&
    draft.config.rights?.webPlayback === true;
  const start =
    !scanned || !declared
      ? html`<p class="text-muted-foreground text-sm">${scanned ? t.prepare.needsRights : t.prepare.needsScan}</p>`
      : html`<form method="post" action=${`/drafts/${draft.id}/prepare`}>
          <input type="hidden" name="generation" value=${String(draft.generation)} />
          <button class="btn" data-variant=${draft.state === 'READY' ? 'outline' : nothing} type="submit">
            ${draft.state === 'READY' ? t.prepare.again : t.prepare.start}
          </button>
        </form>`;
  const ready =
    draft.state !== 'READY' || prepared === null
      ? nothing
      : html`<p class="text-sm">${t.prepare.summary(prepared.charts, prepared.blobs)}</p>
          ${
            prepared.excludedCharts.length === 0
              ? nothing
              : html`<p class="text-sm">
                  ${t.prepare.excluded} ${prepared.excludedCharts.map((chart) => html`<code>${chart.path}</code> `)}
                </p>`
          }
          <form method="post" action=${`/drafts/${draft.id}/try`} target="_blank">
            <button class="btn" type="submit">${t.prepare.tryIt}</button>
          </form>`;
  return section(
    'prepare',
    t.prepare.heading,
    html`<p class="text-muted-foreground text-sm">${t.prepare.lead}</p>
      ${prepareStatus(t, input)} ${ready} ${draft.state === 'PREPARING' ? nothing : start}`,
  );
}

/** How others reach a published Release: what its visibility means, a Be-Music Play link to copy, and both pages. */
function shareView(t: PageText, visibility: ReleaseView['visibility'], share: DraftShareLinks | undefined) {
  const trackURL = share?.trackURL ?? null;
  const playURL = share?.playURL ?? null;
  return html`<div class="grid gap-2" data-share>
    <h3 class="text-sm font-medium">${t.publish.share}</h3>
    <p class="text-muted-foreground text-sm">${t.publish.shareLead[visibility]}</p>
    ${
      playURL === null
        ? nothing
        : html`<label class="grid gap-1 text-sm"
            >${t.publish.playLink} <input class="input font-mono text-xs" readonly value=${playURL}
          /></label>`
    }
    ${
      trackURL === null && playURL === null
        ? nothing
        : html`<div class="flex flex-wrap gap-2">
            ${trackURL === null ? nothing : html`<a class="btn no-underline" href=${trackURL}>${t.publish.openTrack}</a>`}
            ${
              playURL === null
                ? nothing
                : html`<a class="btn no-underline" data-variant="outline" href=${playURL} target="_blank" rel="noopener"
                    >${t.publish.openPlay}</a
                  >`
            }
          </div>`
    }
  </div>`;
}

/**
 * Publishing a prepared draft, and the Release it became (docs/registry-spec.md section 3.1): the visibility to publish
 * with, then the Release's revision, its manifest and a way to take it down.
 */
function publishSection(t: PageText, locale: Locale, input: DraftPageInput) {
  const { draft, release } = input;
  if (release !== undefined && release !== null) {
    const state =
      release.state === 'yanked'
        ? t.publish.yanked(release.yankedAt === null ? '' : formatDate(release.yankedAt, locale))
        : release.held
          ? t.publish.held
          : t.publish.published(release.revision, t.publish.visibilities[release.visibility]);
    return section(
      'publish',
      t.publish.heading,
      html`<p class="text-sm" role="status">${state}</p>
        ${
          release.state === 'yanked'
            ? nothing
            : html`${release.held ? nothing : shareView(t, release.visibility, input.share)}
                <p class="text-sm"><a href=${release.manifestURL}>${t.publish.manifest}</a></p>
                ${
                  input.publicGranted === undefined
                    ? nothing
                    : grantControl(locale, {
                        draftId: draft.id,
                        releaseId: release.id,
                        publicGranted: input.publicGranted,
                      })
                }
                ${takeDownControl(`/drafts/${draft.id}/take-down`, t.publish.takeDown, { releaseId: release.id })}`
        }`,
    );
  }
  if (draft.state !== 'READY' || input.prepared === null) return nothing;
  return section(
    'publish',
    t.publish.heading,
    html`<p class="text-muted-foreground text-sm">${t.publish.lead}</p>
      <form class="flex flex-wrap items-end gap-2" method="post" action=${`/drafts/${draft.id}/publish`}>
        <input type="hidden" name="generation" value=${String(draft.generation)} />
        <label class="grid gap-1 text-sm"
          >${t.publish.visibility}
          <select class="select" name="visibility">
            ${(['public', 'unlisted', 'private'] as const).map(
              (visibility) => html`<option value=${visibility}>${t.publish.visibilities[visibility]}</option>`,
            )}
          </select></label
        >
        <button class="btn" type="submit">${t.publish.start}</button>
      </form>`,
  );
}

/** One draft: its files and upload, the scan's results, its information, its rights and its preparation (section 3.1). */
export function draftBody(locale: Locale, input: DraftPageInput): TemplateResult {
  const t = pageText(locale);
  const { draft } = input;
  const report = input.report;
  return html`<div class="grid gap-2">
      <p class="text-sm"><a href="/">← ${t.back}</a></p>
      <h1 class="text-2xl font-semibold tracking-tight">${draft.config.track?.title ?? t.untitled}</h1>
      <p class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
        ${draft.publisher.displayName} ${stateBadge(t, draft.state)}
      </p>
      ${
        draft.compilation === null
          ? nothing
          : html`<p class="text-sm" data-compilation>
              ${t.forCompilation}
              <a href=${`/compilations/${draft.compilation.id}/edit`}>${draft.compilation.title}</a>
            </p>`
      }
      ${
        input.notice === undefined
          ? nothing
          : html`<p class=${input.notice === 'stale' ? 'text-destructive text-sm' : 'text-sm'} role="status">
              ${input.notice === 'stale' ? t.stale : t.saved}
            </p>`
      }
    </div>
    ${uploadSection(t, input)}
    ${section('scan', t.scan, html`${scanStatus(t, input)} ${report === null ? nothing : reportBody(t, report)}`)}
    ${informationSection(t, draft)} ${rightsSection(t, locale, draft)} ${prepareSection(t, input)}
    ${publishSection(t, locale, input)}`;
}

/** Whether the page should reload itself: a scan or preparation of the current generation is still on its way. */
export function draftPageRefreshes(input: Pick<DraftPageInput, 'draft' | 'job'>): boolean {
  return (
    input.job !== null &&
    input.job.generation === input.draft.generation &&
    (input.job.state === 'queued' || input.job.state === 'running')
  );
}
