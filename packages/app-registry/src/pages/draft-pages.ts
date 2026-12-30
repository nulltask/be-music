import { publisherLabel } from './publisher-label.ts';
import { modeKeys } from '../browse/chart-summary.ts';
import { actionIcon } from './action-icon.ts';
import { ARCHIVED_REGISTRATIONS_PATH, archiveButton, restoreButton } from './archive-controls.ts';
import { compactList, compactRow } from './compact-list.ts';
import type { Locale } from '@be-music/service-web-theme';
import { accountSignInPath } from '@be-music/service-auth-client/social-sign-in';
import { html, nothing, progressTemplate, type TemplateResult } from '@be-music/service-web-theme/server';
import { type AddOnPolicy, DEFAULT_ADD_ON_POLICY, type DraftState } from '../db/schema.ts';
import { FINAL_DRAFT_STATES, JOB_HELD_DRAFT_STATES, SCANNING_DRAFT_STATES, type DraftView } from '../drafts/drafts.ts';
import type { AddOnBase } from '../drafts/add-ons.ts';
import type { JobView } from '../drafts/inventory.ts';
import type { DraftSummary } from '../drafts/list.ts';
import { JOB_STAGES, jobProgressOf, type JobStage } from '../jobs/progress.ts';
import { RIGHTS_USES, type RightsUse } from '../drafts/rights-model.ts';
import { UPLOAD_RIGHTS_USES } from '../drafts/start.ts';
import type { UploadSessionView } from '../drafts/uploads.ts';
import { RELEASE_VISIBILITIES, RIGHTS_ROLES, type ReleaseVisibility } from '../db/schema.ts';
import type { PublisherContext } from '../publishers/context.ts';
import { trackDefaults } from '../prepare/manifest.ts';
import type { PrepareSummary } from '../prepare/run.ts';
import type { ReleaseView } from '../releases/publish.ts';
import type { ScanChart, ScanReport } from '../scan/analyze.ts';
import { scoreboardChartURL, scoreboardChartsetURL } from '../http/scoreboard-origin.ts';
import type { SameWork } from '../scoreboard/chartsets.ts';
import { browseText } from './browse-text.ts';
import { formatBytes, formatDate, formatRecent, withValue } from './format.ts';
import { grantControl } from './package-pages.ts';
import { registrationDialog } from './create-registration-dialog.ts';
import { STUDIO_TRACKS_PATH, TERMS_PATH, type PageContent } from './layout.ts';
import { entityLabel } from './entity-icon.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import { addOnPolicyField, publicTrackSettings, visibilityControl } from './visibility-control.ts';
import { playEmbedFrame } from './play-embed.ts';
import { takeDownControl } from './take-down.ts';
import { pageText, type PageText } from './text.ts';
import { WAITING_RING_CLASS, waitingStatusClass } from './waiting-status.ts';

/** Draft states whose files may still change from the page; a running scan holds them. */
/**
 * The states that show the files section: before the upload is done, and when a scan sent the files back to fix.
 * Once the files are uploaded the page is about the registration, not its files.
 */
const FILE_SECTION_STATES: ReadonlySet<DraftState> = new Set(['DRAFT', 'UPLOADING', 'NEEDS_FIX']);

/** Whether the draft page shows its files section. */
export const showsFileSection = (state: DraftState) => FILE_SECTION_STATES.has(state);

/** A live status with a visual indicator. Its text describes what the Registry is doing. */
function waitingStatus(message: string | TemplateResult, muted = false) {
  return html`<p class=${waitingStatusClass(muted)} role="status">
    <span class=${WAITING_RING_CLASS} aria-hidden="true"></span>
    ${message}
  </p>`;
}

const stateBadge = (t: PageText, state: DraftState) =>
  html`<span class="badge" data-variant=${state === 'NEEDS_FIX' || state === 'FAILED' ? 'destructive' : 'secondary'}
    >${t.states[state]}</span
  >`;

const section = (id: string, title: string, body: TemplateResult | typeof nothing) =>
  html`<section class="card" data-size="sm" aria-labelledby=${`${id}-heading`} id=${id}>
    <header><h2 id=${`${id}-heading`}>${title}</h2></header>
    <section class="grid gap-4">${body}</section>
  </section>`;

/** Sign-in prompt for a signed-out visitor or a guest; signing in returns to `returnTo`. */
export function signInBody(locale: Locale, guest: boolean, returnTo = '/'): TemplateResult {
  const t = pageText(locale);
  return html`<div class="grid gap-4">
    <h1 class="text-2xl font-semibold tracking-tight">${t.drafts}</h1>
    <p class="text-muted-foreground">${guest ? t.guestLead : t.signInLead}</p>
    ${guest ? nothing : html`<p><a class="text-sm font-medium underline underline-offset-4" href=${accountSignInPath(returnTo)}>${t.signIn}</a></p>`}
  </div>`;
}

/** The track list (section 3.1): the drafts of the Publisher the Account acts as, and a form to start one under it. */
export function draftsBody(
  locale: Locale,
  input: {
    issuer?: string | undefined;
    context: PublisherContext | undefined;
    drafts: DraftSummary[];
    termsVersion: string;
    notice?: 'deleted' | 'restored';
    /** The registration just archived, whose notice offers to restore it. */
    archivedId?: string;
  },
): TemplateResult {
  const t = pageText(locale);
  const { context } = input;
  return html`<div>
      <h1 class="text-2xl font-semibold tracking-tight">${browseText(locale).mine.tracks}</h1>
      <p class="text-muted-foreground text-sm">${t.draftsLead}</p>
      ${
        input.notice === undefined
          ? nothing
          : html`<p class="text-sm" role="status">${input.notice === 'deleted' ? t.deleted : t.archive.restored}</p>`
      }
      ${
        input.archivedId === undefined
          ? nothing
          : html`<div class="mt-2 flex flex-wrap items-center gap-3" data-archived-notice>
              <p class="text-sm" role="status">${t.archive.archived}</p>
              ${restoreButton(t, input.archivedId, 'list')}
            </div>`
      }
    </div>
    ${
      context === undefined
        ? nothing
        : registrationDialog(locale, {
            id: 'new-track-dialog',
            title: t.newTrack,
            body: html`<div
              class="grid h-full content-start gap-3 has-[[data-batch-list]]:grid-rows-[minmax(0,1fr)] has-[[data-batch-list]]:[&>[data-terms-note]]:hidden has-[[data-bulk-form]:not([hidden])]:grid-rows-[minmax(0,1fr)] has-[[data-bulk-form]:not([hidden])]:[&>[data-terms-note]]:hidden"
            >
              ${uploadControls(t, { publisherId: context.current.id, termsVersion: input.termsVersion, locale })}
              ${termsNote(t, t.termsNote)}
            </div>`,
            closeLabel: t.close,
            wide: true,
          })
    }
    <div data-bulk-progress hidden></div>
    <div id="registration-list">
      ${input.drafts.some((draft) => JOB_HELD_DRAFT_STATES.has(draft.state) || draft.publishing) ? html`<div hidden data-poll hx-get=${STUDIO_TRACKS_PATH} hx-trigger=${`every ${DRAFT_POLL_SECONDS}s`} hx-target="#registration-list" hx-select="#registration-list" hx-swap=${IN_PLACE_SWAP}></div>` : nothing}
      ${
        input.drafts.length === 0
          ? html`<p class="text-muted-foreground" data-empty-registrations>${t.noDrafts}</p>`
          : draftList(locale, browseText(locale).mine.tracks, { ...input, publisherId: context?.current.id })
      }
    </div>
    <p class="text-sm">
      <a class="underline underline-offset-4" href=${ARCHIVED_REGISTRATIONS_PATH}>${t.archive.list}</a>
    </p>`;
}

/** The rows of a list of registrations, each with its state and `action`, if any. */
function draftList(
  locale: Locale,
  label: string,
  input: { issuer?: string | undefined; publisherId?: string | undefined; drafts: readonly DraftSummary[] },
  action?: (draft: DraftSummary, title: string) => TemplateResult,
): TemplateResult {
  return compactList(
    label,
    input.drafts.map((draft) => draftRow(locale, draft, input.issuer, action, input.publisherId)),
  );
}

/**
 * A registration's row: its Publisher (left out in `publisherId`'s own list) and when it last changed, then its state
 * and `action`.
 */
export function draftRow(
  locale: Locale,
  draft: DraftSummary,
  issuer: string | undefined,
  action?: (draft: DraftSummary, title: string) => TemplateResult,
  publisherId?: string,
): TemplateResult {
  const t = pageText(locale);
  const title = draft.title ?? t.untitled;
  return compactRow({
    title: entityLabel('track', title),
    href: `/drafts/${draft.id}`,
    titleHint: title,
    details: [
      draft.publisher.id === publisherId
        ? null
        : publisherLabel({ ...draft.publisher, name: draft.publisher.displayName }, issuer),
      formatRecent(draft.updatedAt, locale),
    ],
    end: html`${draft.state === 'UPLOADING' || JOB_HELD_DRAFT_STATES.has(draft.state) || draft.publishing ? html`<span class=${WAITING_RING_CLASS} aria-hidden="true"></span>` : nothing}
    ${stateBadge(t, draft.state)} ${action === undefined ? nothing : action(draft, title)}`,
  });
}

/** The archived registrations, each with the button that restores it (section 3.1). */
export function archivedDraftsBody(
  locale: Locale,
  input: { issuer?: string | undefined; publisherId?: string | undefined; drafts: DraftSummary[]; notice?: 'restored' },
): PageContent {
  const t = pageText(locale);
  const body = html`<div>
      <h1 class="text-2xl font-semibold tracking-tight">${t.archive.list}</h1>
      <p class="text-muted-foreground text-sm">${t.archive.listLead}</p>
      ${input.notice === 'restored' ? html`<p class="text-sm" role="status">${t.archive.restored}</p>` : nothing}
    </div>
    ${
      input.drafts.length === 0
        ? html`<p class="text-muted-foreground">${t.archive.none}</p>`
        : draftList(locale, t.archive.list, input, (draft, title) => restoreButton(t, draft.id, 'archived', title))
    }`;
  return { crumbs: [{ label: t.drafts, href: STUDIO_TRACKS_PATH }, { label: t.archive.list }], body };
}

export interface DraftShareLinks {
  /** The public track page; only a public Release is listed. */
  trackURL: string | null;
  /** Be-Music Play opened on the Release; a private one has none. */
  playURL: string | null;
}

/** A settings form on the draft page: the track information or the rights. */
export type DraftFormSection = 'settings' | 'information' | 'rights';

/** Why a settings form was not saved, in the words the page shows; `fields` are the form fields to mark. */
export interface DraftFormError {
  kind: 'stale' | 'terms-changed' | 'locked' | 'invalid' | 'addon-source' | 'other';
  fields: string[];
}

/** A settings form the server refused, shown again with what the author sent instead of the saved values. */
export interface DraftFormState {
  section: DraftFormSection;
  /** The text fields as sent. */
  values: Readonly<Record<string, string>>;
  /** The rights uses ticked, for the rights form. */
  uses: readonly string[];
  error: DraftFormError;
}

/** A refused form's problem as the page explains it: which fields to check, by their form names. */
export function draftFormError(problem: {
  code: string;
  issues?: readonly { path: string; message: string }[] | undefined;
}): DraftFormError {
  switch (problem.code) {
    case 'generation-mismatch':
      return { kind: 'stale', fields: [] };
    case 'terms-changed':
      return { kind: 'terms-changed', fields: [] };
    case 'invalid-state':
      return { kind: 'locked', fields: [] };
    case 'invalid-body': {
      // A path names the API's field (`track.title`, `rights.licenseURL`, `sourceURL`); the form uses its last part.
      const fields = [...new Set((problem.issues ?? []).map((issue) => issue.path.split('.').at(-1) ?? ''))].filter(
        (field) => field !== '',
      );
      if (fields.length === 0) return { kind: 'other', fields: [] };
      // The only rule across fields: an add-on author names the main BMS.
      if (
        fields.length === 1 &&
        fields[0] === 'sourceURL' &&
        problem.issues?.some((issue) => /add-on/i.test(issue.message))
      ) {
        return { kind: 'addon-source', fields };
      }
      return { kind: 'invalid', fields };
    }
    default:
      return { kind: 'other', fields: [] };
  }
}

export interface DraftPageInput {
  issuer?: string | undefined;
  draft: DraftView;
  uploads: UploadSessionView[];
  addOn?: { base: AddOnBase | null; rejected: boolean; allowed: boolean };
  mayPublish?: boolean;
  autoPublication?: 'pending' | 'blocked';
  job: JobView | null;
  report: ScanReport | null;
  /** The summary of the latest preparation of the current generation, once one succeeded: of a READY draft or a Release. */
  prepared: PrepareSummary | null;
  /** The Release the draft became, once published. */
  release?: ReleaseView | null;
  /** Whether every public Package may list the Release; `undefined` when the actor cannot manage that. */
  publicGranted?: boolean;
  /** Where others reach the published Release: its public track page and Be-Music Play, when its visibility allows. */
  share?: DraftShareLinks;
  /** A message after a form was sent: saved, restored from the archive, or the draft changed meanwhile. */
  notice?: 'saved' | 'stale' | 'restored';
  /** A settings form the server refused, shown again with its input and why. */
  form?: DraftFormState;
  /** The Scoreboard's origin with its trailing slash, to link each chart's page there. */
  scoreboardOrigin?: string;
  /** The work the Scoreboard files the charts under, and the Registry's tracks of it: suggestions only (ADR 0055). */
  sameWork?: SameWork;
  /** The add-on policy of the track an update or a published registration is of. */
  trackAddOnPolicy?: AddOnPolicy;
  /** The Be-Music Play embed previewing the published Release, when Be-Music Play can open it. */
  embedURL?: string;
}

/** The link to the terms an upload or a declaration is made under. */
export function termsNote(t: PageText, message: (link: string) => string) {
  return html`<p class="text-muted-foreground text-sm" data-terms-note>
    ${withValue(message, html`<a class="inline-flex items-center gap-1 align-bottom underline underline-offset-2" href=${TERMS_PATH} target="_blank" rel="noopener noreferrer">${t.termsLink} ${actionIcon('ExternalLink')}</a>`)}
  </p>`;
}

/**
 * The upload's buttons, drop zone and progress, which the client script drives (client/upload.ts). With a draft it
 * uploads into that draft; with a Publisher it starts a registration with the first files chosen.
 */
export function uploadControls(
  t: PageText,
  target:
    | { draftId: string }
    | {
        publisherId: string;
        termsVersion: string;
        locale?: Locale;
        packageId?: string;
        /** The release visibilities the Package lists, which its bulk settings offer alone. */
        releaseVisibilities?: readonly ReleaseVisibility[];
        addOnTrackId?: string;
      },
) {
  return html`<div
    class="grid min-h-0 gap-3 has-[[data-batch-list]]:grid-rows-[minmax(0,1fr)]"
    data-upload
    data-draft-id=${'draftId' in target ? target.draftId : nothing}
    data-publisher-id=${'publisherId' in target ? target.publisherId : nothing}
    data-terms-version=${'termsVersion' in target ? target.termsVersion : nothing}
    data-package-id=${'packageId' in target && target.packageId !== undefined ? target.packageId : nothing}
    data-add-on-track-id=${'addOnTrackId' in target ? (target.addOnTrackId ?? nothing) : nothing}
  >
    <div data-upload-picker>
      <div class="grid gap-3">
        <p class="text-muted-foreground text-sm">
          ${'locale' in target && !target.packageId ? t.newTrackLead : t.uploadLead}
        </p>
        <div
          class="bg-muted/30 data-dragging:border-primary data-dragging:bg-primary/10 grid min-h-48 justify-items-center gap-3 rounded-md border border-dashed p-5 text-center text-sm transition-colors"
          data-drop-zone
        >
          <span class="text-muted-foreground inline-flex [&>span>svg]:size-9">${actionIcon('Upload')}</span>
          <p class="font-medium">
            <span class="hidden sm:inline">${t.dropHere}</span><span class="sm:hidden">${t.mobilePick}</span>
          </p>
          <div class="flex w-full flex-col items-stretch justify-center gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
            <label class="btn max-sm:w-full focus-within:ring-2" data-variant="outline"
              >${actionIcon('FilePlus')} ${t.chooseFiles} <input class="sr-only" type="file" multiple
            /></label>
            <label class="btn max-sm:w-full focus-within:ring-2" data-variant="outline"
              >${actionIcon('FolderPlus')} ${t.chooseFolder}
              <input class="sr-only" type="file" webkitdirectory data-folder
            /></label>
          </div>
          <p class="text-muted-foreground text-xs">${t.zipHint}</p>
        </div>
        ${
          'locale' in target
            ? html`<details class="group text-sm">
                <summary
                  class="flex cursor-pointer list-none items-center gap-2 py-1 font-medium [&::-webkit-details-marker]:hidden"
                >
                  <span class="inline-flex group-open:rotate-90">${actionIcon('ChevronRight')}</span>
                  ${t.bulkSummary}
                </summary>
                <div class="mt-2 grid gap-3 text-muted-foreground">
                  <p>${t.bulkHint}</p>
                  <div class="rounded-md border bg-muted/30 p-3 text-foreground">
                    <p class="flex items-center gap-2 font-medium">${actionIcon('Folder')} My Collection</p>
                    <ul class="mt-1 ml-2 border-l">
                      ${['Northern Lights', 'Daybreak', 'Moonrise'].map(
                        (name) =>
                          html`<li class="flex items-center py-1">
                            <span class="mr-2 w-4 border-t" aria-hidden="true"></span>
                            ${actionIcon('Folder')}<span class="ml-2">${name}</span>
                          </li>`,
                      )}
                    </ul>
                  </div>
                  <p>${t.bulkExample}</p>
                </div>
              </details>`
            : nothing
        }
      </div>
    </div>
    ${
      'locale' in target && target.locale !== undefined
        ? bulkForm(t, target.locale, target.termsVersion, target.releaseVisibilities)
        : nothing
    }
    <div class="min-h-0 [[data-bulk-form]:not([hidden])~&]:hidden" data-upload-status></div>
  </div>`;
}

function uploadSection(t: PageText, input: DraftPageInput) {
  const completed = input.uploads.filter((upload) => upload.state === 'completed').length;
  return section(
    'files',
    t.upload,
    html`${uploadControls(t, { draftId: input.draft.id })} ${termsNote(t, t.termsNote)}
      <p class="text-sm">${t.uploadedFiles(completed)}</p>
      ${uploadNext(t, input)} ${fileList(t, input)}`,
  );
}

/** The files sent so far, folded away, with a way to remove the ones sent by mistake. */
function fileList(t: PageText, input: DraftPageInput) {
  const { draft, uploads } = input;
  if (uploads.length === 0) return nothing;
  return html`<details data-file-list>
    <summary class="cursor-pointer text-sm font-medium">${t.fileList(uploads.length)}</summary>
    <form
      class="mt-3 grid gap-3"
      method="post"
      action=${`/drafts/${draft.id}/files/remove`}
      hx-post=${`/drafts/${draft.id}/files/remove`}
      hx-target=${IN_PLACE_TARGET}
      hx-select=${IN_PLACE_TARGET}
      hx-swap=${IN_PLACE_SWAP}
    >
      <p class="text-muted-foreground text-sm">${t.fileListLead}</p>
      <ul class="grid max-h-96 gap-1 overflow-y-auto text-sm">
        ${uploads.map(
          (upload) =>
            html`<li>
              <label class="flex items-center gap-2"
                ><input class="input" type="checkbox" name="upload" value=${upload.id} />
                <code class="break-all">${upload.path}</code>
                <span class="text-muted-foreground shrink-0">${formatBytes(upload.expectedSize)}</span></label
              >
            </li>`,
        )}
      </ul>
      <div>
        <button class="btn" data-variant="outline" type="submit">${actionIcon('Trash2')} ${t.removeFiles}</button>
      </div>
    </form>
  </details>`;
}

/** Whether the draft can be deleted: never published, and no job holds it. */
export const draftDeletable = (state: DraftState) =>
  !FINAL_DRAFT_STATES.has(state) && !JOB_HELD_DRAFT_STATES.has(state);

/** Deleting a draft that was never published, behind the same second step as a take-down. */
function deleteSection(t: PageText, draft: DraftView) {
  if (!draftDeletable(draft.state)) return nothing;
  return section(
    'delete',
    t.deleteHeading,
    html`<p class="text-muted-foreground text-sm">${t.deleteLead}</p>
      ${takeDownControl(`/drafts/${draft.id}/delete`, t.deleteDraft)}`,
  );
}

/** Archiving a registration, which hides it from the author's list and can be undone. */
function archiveSection(t: PageText, draft: DraftView) {
  if (draft.archivedAt !== null) return nothing;
  return section(
    'archive',
    t.archive.heading,
    html`<p class="text-muted-foreground text-sm">${t.archive.lead}</p>
      ${archiveButton(t, draft.id)}`,
  );
}

/** Starting the next revision of a published track: a new draft for the same Distribution. */
function updateControl(t: PageText, draft: DraftView) {
  return html`<form class="grid gap-2" method="post" action=${`/drafts/${draft.id}/update`} data-update>
    <p class="text-muted-foreground text-sm">${t.update.lead}</p>
    <div>
      <button class="btn" data-variant="outline" type="submit">${actionIcon('RefreshCw')} ${t.update.start}</button>
    </div>
  </form>`;
}

/**
 * Tells returning authors to select any partly sent files again. The upload script hides the hint when they resume.
 */
function uploadNext(t: PageText, input: DraftPageInput) {
  const { draft, uploads } = input;
  if (draft.state !== 'UPLOADING' || uploads.length === 0) return nothing;
  const open = uploads.filter((upload) => upload.state === 'open').length;
  if (open > 0) {
    return html`<p class="text-muted-foreground text-sm" data-upload-next>${t.unfinishedUploads(open)}</p>`;
  }
  return nothing;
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
  return html`<div class="grid gap-1" data-job-progress=${progress.stage} data-job-id=${job.id}>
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

function scanStatus(t: PageText, locale: Locale, input: DraftPageInput) {
  if (input.job?.kind === 'prepare') return nothing;
  const job = currentJob(input, 'scan');
  if (job === null) return input.report === null ? html`<p class="text-sm">${t.noScan}</p>` : nothing;
  const lastError = (job.progress as { lastError?: string }).lastError;
  const cancel = html`<form
    method="post"
    action=${`/jobs/${job.id}/cancel`}
    hx-post=${`/jobs/${job.id}/cancel`}
    hx-target=${IN_PLACE_TARGET}
    hx-select=${IN_PLACE_TARGET}
    hx-swap=${IN_PLACE_SWAP}
  >
    <button class="btn" data-variant="outline" data-size="sm" type="submit">${actionIcon('X')} ${t.cancelScan}</button>
  </form>`;
  const retry = html`<form
    method="post"
    action=${`/jobs/${job.id}/retry`}
    hx-post=${`/jobs/${job.id}/retry`}
    hx-target=${IN_PLACE_TARGET}
    hx-select=${IN_PLACE_TARGET}
    hx-swap=${IN_PLACE_SWAP}
  >
    <button class="btn" data-size="sm" type="submit">${actionIcon('RotateCw')} ${t.retryScan}</button>
  </form>`;
  switch (job.state) {
    case 'queued':
      // Put off after a passing failure: it says when it runs again, and can be run now.
      return job.retryAt === null
        ? html`${waitingStatus(t.scanQueued)} ${cancel}`
        : html`${waitingStatus(withValue(t.jobDeferred, formatDate(job.retryAt, locale)))} ${retry} ${cancel}`;
    case 'running':
      return html`${waitingStatus(t.scanning)} ${jobProgressView(t, job)} ${cancel}`;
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

/** A play mode as its key count (`7` → `7KEY`, `9-pms` → `9KEY`, `generic-6` → `6KEY`); a mode without one stays. */
export function keysLabel(mode: string): string {
  const keys = modeKeys(mode);
  return keys === undefined ? mode : `${keys}KEY`;
}

const formatBPM = (bpm: number) => String(Math.round(bpm * 100) / 100);

/** A chart's tempo: one number, or its slowest and fastest. */
export function bpmLabel(chart: Pick<ScanChart, 'bpm' | 'stats'>): string {
  const { stats } = chart;
  if (stats === undefined || stats.bpmMin === stats.bpmMax) return formatBPM(stats?.bpmMin ?? chart.bpm);
  return `${formatBPM(stats.bpmMin)}–${formatBPM(stats.bpmMax)}`;
}

/** Seconds as `m:ss`. */
export function lengthLabel(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * The work the Scoreboard files the charts under, and the Registry's tracks of the same work (docs/registry-spec.md
 * section 5.2): for the author to compare, never to join them to another track.
 */
function sameWorkNote(t: PageText, work: SameWork, scoreboardOrigin: string | undefined) {
  const name =
    scoreboardOrigin === undefined
      ? work.chartset.title
      : html`<a class="underline" href=${scoreboardChartsetURL(scoreboardOrigin, work.chartset.id)}
          >${work.chartset.title}</a
        >`;
  return html`<div class="grid gap-1 text-sm" data-same-work>
    <p>${t.sameWork.lead} ${name}</p>
    ${
      work.tracks.length === 0
        ? html`<p class="text-muted-foreground">${t.sameWork.none}</p>`
        : html`<p class="text-muted-foreground">${t.sameWork.tracks}</p>
            <ul class="list-disc ps-5">
              ${work.tracks.map(
                (track) =>
                  html`<li>
                    <a class="underline" href=${track.href}>${track.title}</a>
                    <span class="text-muted-foreground">${track.artist} · ${track.publisher}</span>
                  </li>`,
              )}
            </ul>`
    }
  </div>`;
}

function reportBody(t: PageText, report: ScanReport, scoreboardOrigin: string | undefined, work?: SameWork) {
  const { summary } = report;
  return html`<p class="text-sm">${t.summary(summary.files, summary.charts, summary.errors, summary.warnings)}</p>
    ${
      report.charts.length === 0
        ? nothing
        : compactList(
            t.charts,
            report.charts.map((chart) =>
              compactRow({
                title: chart.title,
                // The chart's detail is its Scoreboard page.
                href:
                  scoreboardOrigin === undefined
                    ? undefined
                    : scoreboardChartURL(scoreboardOrigin, chart.chartFingerprint),
                titleHint: chart.path,
                details: [
                  chart.subtitle,
                  keysLabel(chart.mode),
                  `${bpmLabel(chart)} BPM`,
                  chart.stats === undefined ? `${t.notes} —` : `${t.notes} ${chart.stats.notes}`,
                  chart.stats === undefined ? '—' : lengthLabel(chart.stats.durationSeconds),
                ],
                extra: html`<details>
                  <summary class="text-muted-foreground cursor-pointer">MD5</summary>
                  <code class="break-all">${chart.md5}</code>
                </details>`,
              }),
            ),
            { charts: true },
          )
    }
    ${work === undefined ? nothing : sameWorkNote(t, work, scoreboardOrigin)}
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

/** States the registration can be sent in: before the files are scanned, so the scan goes on to the rest. */
const REGISTERING_STATES: ReadonlySet<DraftState> = new Set(['DRAFT', 'UPLOADING', 'UPLOADED', 'SCANNING']);

/**
 * Whether a job keeps the settings form off: a preparation reads the settings, and a scan reloads the page every few
 * seconds, where text typed into the form would be lost.
 */
const settingsWaitForJob = (draft: DraftView) => draft.state === 'PREPARING' || SCANNING_DRAFT_STATES.has(draft.state);

/** Whether the draft's settings form is off: a job keeps it so, or the draft is published. */
const settingsLocked = (draft: DraftView) => settingsWaitForJob(draft) || FINAL_DRAFT_STATES.has(draft.state);

/** The labels of a settings form's fields, to name the ones a refused form asks to check. */
function fieldLabels(t: PageText): Record<string, string> {
  return {
    title: t.title,
    artist: t.artist,
    genre: t.genre,
    role: t.role,
    sourceURL: t.sourceURL,
    publicPackageAllowed: t.settings.packageAllowed,
    releaseVisibility: t.publish.visibility,
    webPlayback: t.uses.webPlayback,
  };
}

/** Why the form was refused, above it. */
function formErrorAlert(t: PageText, error: DraftFormError) {
  const labels = fieldLabels(t);
  const message = (() => {
    switch (error.kind) {
      case 'stale':
        return t.formError.stale;
      case 'terms-changed':
        return t.formError.termsChanged;
      case 'locked':
        return t.formError.locked;
      case 'addon-source':
        return t.formError.addonSource;
      case 'invalid':
        return t.formError.invalid(error.fields.map((field) => labels[field] ?? field).join(', '));
      case 'other':
        return t.formError.other;
    }
  })();
  return html`<div class="alert" data-variant="destructive" role="alert" data-form-error>
    <section>${message}</section>
  </div>`;
}

/**
 * The controls of a settings form, off while the draft refuses edits. A running job reloads the page every few
 * seconds, so the fields are off too: text typed into them would be lost on the next reload.
 */
function settingsFields(t: PageText, draft: DraftView, content: unknown) {
  return html`${
      settingsWaitForJob(draft) ? html`<p class="text-muted-foreground text-sm">${t.settingsWait}</p>` : nothing
    }
    <fieldset class="grid min-w-0 gap-3" ?disabled=${settingsLocked(draft)}>${content}</fieldset>`;
}

const visibilityIcons = { public: 'Globe', unlisted: 'Link', private: 'Lock' } as const;

function registrationOptions(
  t: PageText,
  locale: Locale,
  input?: DraftPageInput,
  visibilities: readonly ReleaseVisibility[] = RELEASE_VISIBILITIES,
) {
  const form = input?.form;
  const addOn = input?.addOn;
  const rights = input?.draft.config.rights;
  const declaration = input?.draft.rights.declaration ?? null;
  const rightsValue = (name: 'role' | 'sourceURL', fallback: string) =>
    form?.section === 'rights' || form?.section === 'settings' ? (form.values[name] ?? '') : fallback;
  const invalid = (name: string) => (form?.error.fields.includes(name) ? 'true' : nothing);
  const used = (use: RightsUse) =>
    form?.section === 'rights' || form?.section === 'settings'
      ? form.uses.includes(use)
      : (rights?.[use] ?? (use === 'originalDownload' || UPLOAD_RIGHTS_USES[use]));
  const publicPackageAllowed =
    form?.section === 'settings'
      ? form.values.publicPackageAllowed === 'yes'
      : input?.draft.config.publicPackageAllowed === true;
  const visibility =
    form?.section === 'settings' ? form.values.releaseVisibility : input?.draft.config.releaseVisibility;
  const addOnPolicy =
    (form?.section === 'settings' ? form.values.addOnPolicy : input?.draft.config.addOnPolicy) ??
    input?.trackAddOnPolicy ??
    DEFAULT_ADD_ON_POLICY;
  const fixedPlayback = input === undefined || (declaration === null && form === undefined && used('webPlayback'));
  return html`
    <fieldset class="grid min-w-0 gap-3" data-rights-panel>
      <legend class="font-medium">${t.rights}</legend>
      ${addOn === undefined ? html`<p class="text-muted-foreground text-sm">${t.rightsLead}</p>` : nothing}
      ${
        declaration === null
          ? nothing
          : html`<p class="text-sm" data-declaration>
              ${withValue((at) => t.declared(t.roles[declaration.role], at, declaration.termsVersion), formatDate(declaration.declaredAt, locale))}
            </p>`
      }
      ${
        addOn === undefined
          ? html`<fieldset class="grid min-w-0 gap-2 text-sm sm:grid-cols-2">
              <legend class="mb-1 font-medium">${t.role}</legend>
              ${RIGHTS_ROLES.filter((role) => role !== 'addon-author').map(
                (role) =>
                  html`<label
                    class="flex cursor-pointer items-center gap-2 rounded-md border p-3 has-checked:border-primary has-checked:bg-muted/50"
                  >
                    <input
                      class="input shrink-0"
                      type="radio"
                      name="role"
                      value=${role}
                      ?checked=${role === rightsValue('role', declaration?.role === 'licensed-distributor' ? 'licensed-distributor' : 'author')}
                      required
                    />${t.roleChoices[role]}
                  </label>`,
              )}
            </fieldset>`
          : html`<p class="text-sm">
              ${t.roles['addon-author']}${
                addOn.base === null
                  ? nothing
                  : html` · <a href=${`/tracks/${addOn.base.track_id}`}>${addOn.base.title}</a>`
              }
            </p>`
      }
      ${addOn === undefined ? nothing : html`<p class="text-muted-foreground text-sm">${t.settings.addOnUses}</p>`}
      <fieldset class="grid min-w-0 gap-3 text-sm">
        <legend class="mb-2 font-medium">${t.permittedUses}</legend>
        ${RIGHTS_USES.filter((use) => addOn === undefined || use !== 'bemuseDistribution').map((use) => {
          const fixed = use === 'webPlayback' && fixedPlayback;
          return html`<label class="flex items-start gap-2">
            <input
              class="input mt-0.5 shrink-0"
              type="checkbox"
              name="uses"
              value=${use}
              ?checked=${fixed || used(use)}
              ?disabled=${fixed}
              aria-invalid=${invalid(use)}
              aria-describedby=${'use-hint-' + use}
            />
            <span class="grid gap-0.5">
              <span
                >${t.uses[use]}
                ${fixed ? html`<span class="badge" data-variant="secondary">${t.required}</span>` : nothing}</span
              >
              <span id=${'use-hint-' + use} class="text-muted-foreground text-xs">${t.useHints[use]}</span>
            </span>
          </label>`;
        })}
        ${fixedPlayback ? html`<input type="hidden" name="uses" value="webPlayback" />` : nothing}
      </fieldset>
    </fieldset>
    <div class="grid min-w-0 content-start gap-2" data-visibility-panel>
      <fieldset class="grid min-w-0 gap-2">
        <legend class="font-medium">${t.publish.visibility}</legend>
        <p class="text-muted-foreground text-sm">${t.publish.visibilityLead}</p>
        ${visibilities.map(
          (value) =>
            html`<label
              class="flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm has-checked:border-primary has-checked:bg-muted/50"
            >
              <input
                type="radio"
                class="input shrink-0"
                name="releaseVisibility"
                value=${value}
                ?checked=${(visibility ?? 'public') === value}
                required
                aria-invalid=${invalid('releaseVisibility')}
              />
              ${actionIcon(visibilityIcons[value])}
              <span class="grid gap-0.5">
                <span class="font-medium"
                  >${value === 'unlisted' ? t.publish.unlisted : t.publish.visibilities[value]}</span
                >
                <span class="text-muted-foreground text-xs">${t.publish.visibilityHints[value]}</span>
              </span>
            </label>`,
        )}
      </fieldset>
      ${publicTrackSettings(locale, t, (visibility ?? 'public') === 'public', publicPackageAllowed, addOn === undefined && !(input && FINAL_DRAFT_STATES.has(input.draft.state)) ? addOnPolicy : undefined)}
    </div>
  `;
}

function bulkForm(
  t: PageText,
  locale: Locale,
  termsVersion: string,
  visibilities: readonly ReleaseVisibility[] = RELEASE_VISIBILITIES,
) {
  return html`<form hidden data-bulk-form class="min-h-0">
    <div class="flex h-full min-h-0 flex-col gap-3">
      <div class="grid min-h-0 content-start gap-2 overflow-y-auto sm:gap-3" data-bulk-content>
        <div data-bulk-folders></div>
        <input type="hidden" name="termsVersion" value=${termsVersion} />
        <input type="hidden" name="intent" value="process" />
        ${registrationOptions(t, locale, undefined, visibilities)}
      </div>
      <div class="mt-auto grid shrink-0 gap-2">
        <div data-bulk-terms class="[&>p]:text-xs">${termsNote(t, t.bulkTerms)}</div>
        <div data-bulk-actions></div>
      </div>
    </div>
  </form>`;
}

function registrationSettings(t: PageText, locale: Locale, input: DraftPageInput) {
  const { draft, form } = input;
  if (!registrationShown(input)) return nothing;
  const finalized = FINAL_DRAFT_STATES.has(draft.state);
  // Sent before the scan finishes, the registration carries the draft on to its release without another step.
  const process = REGISTERING_STATES.has(draft.state) && !settingsWaitForJob(draft);
  // Someone who may publish sends the registration again to apply its visibility; the page has no other way to publish.
  const resubmit = input.mayPublish === true && (draft.state === 'SCANNED' || draft.state === 'READY');
  const publishes = input.mayPublish === true && (process || resubmit);
  const track = draft.config.track ?? {};
  // The scan reads the title, artist and genre from the charts; the release takes them unless the author sets others.
  const scanned: Partial<Record<'title' | 'artist' | 'genre', string>> =
    input.report === null ? {} : trackDefaults(input.report);
  const trackValue = (name: 'title' | 'artist' | 'genre') =>
    (form?.section === 'information' || form?.section === 'settings' ? form.values[name] : track[name]) ??
    scanned[name] ??
    '';
  const invalid = (name: string) => (form?.error.fields.includes(name) ? 'true' : nothing);
  const field = (name: 'title' | 'artist' | 'genre', label: string) =>
    html`<label class="grid gap-1 text-sm"
      >${label}
      <input
        class="input"
        name=${name}
        maxlength="256"
        autocomplete="off"
        value=${trackValue(name)}
        aria-invalid=${invalid(name)}
      />
    </label>`;
  // The dialog's footer holds the button, at its bottom right, outside the section the client replaces.
  const submit = finalized
    ? nothing
    : html`<button
        class="btn"
        form=${SETTINGS_FORM_ID}
        name="intent"
        value=${process ? 'process' : resubmit ? 'publish' : 'save'}
        type="submit"
        ?disabled=${settingsLocked(draft)}
      >
        ${actionIcon(publishes ? 'Upload' : process ? 'Play' : 'Save')}
        ${publishes ? t.settings.start : process ? t.settings.prepare : t.save}
      </button>`;
  return settingsDialog(
    t,
    registrationNeeded(input),
    submit,
    html`<form
        class="grid gap-3"
        id=${SETTINGS_FORM_ID}
        method="post"
        action=${`/drafts/${draft.id}/settings`}
        hx-post=${`/drafts/${draft.id}/settings`}
        hx-target=${IN_PLACE_TARGET}
        hx-select=${IN_PLACE_TARGET}
        hx-swap=${IN_PLACE_SWAP}
      >
        ${form === undefined ? nothing : formErrorAlert(t, form.error)}
        <input type="hidden" name="generation" value=${String(draft.generation)} />
        <input type="hidden" name="termsVersion" value=${draft.rights.termsVersion} />
        ${settingsFields(
          t,
          draft,
          html`<fieldset class="grid gap-2">
              <legend class="font-medium">${t.information}</legend>
              <p class="text-muted-foreground text-sm">${t.settings.trackLead}</p>
              <div class="grid gap-2 sm:grid-cols-3">
                ${field('title', t.title)} ${field('artist', t.artist)} ${field('genre', t.genre)}
              </div>
            </fieldset>
            <div class="grid items-start gap-4 lg:grid-cols-2">${registrationOptions(t, locale, input)}</div>
            ${
              finalized
                ? nothing
                : html`${termsNote(t, t.termsSaveNote)}
                  ${
                    publishes || process
                      ? html`<p class="text-muted-foreground text-sm">
                          ${publishes ? t.settings.background : t.settings.backgroundEditor}
                        </p>`
                      : nothing
                  } `
            }`,
        )}
      </form>
      ${finalized ? publishedAddOnPolicyForm(t, locale, input) : nothing}`,
  );
}

/** A published registration's form is locked; its track's add-on policy still changes here. */
function publishedAddOnPolicyForm(t: PageText, locale: Locale, input: DraftPageInput) {
  if (
    input.release?.visibility !== 'public' ||
    input.addOn !== undefined ||
    input.trackAddOnPolicy === undefined ||
    input.mayPublish !== true
  )
    return nothing;
  return html`<form
    class="grid gap-3"
    method="post"
    action=${`/drafts/${input.draft.id}/add-on-policy`}
    hx-post=${`/drafts/${input.draft.id}/add-on-policy`}
    hx-target=${IN_PLACE_TARGET}
    hx-select=${IN_PLACE_TARGET}
    hx-swap=${IN_PLACE_SWAP}
  >
    ${addOnPolicyField(locale, input.trackAddOnPolicy)}
    <div><button class="btn" type="submit">${actionIcon('Save')} ${t.save}</button></div>
  </form>`;
}

const SETTINGS_DIALOG_ID = 'settings-dialog';
const SETTINGS_FORM_ID = 'settings-form';

/**
 * Whether the page offers the registration: once the scan has read the title, artist and genre from the charts, so
 * the author starts from them, or when the server answers a sent form.
 */
const registrationShown = (input: Pick<DraftPageInput, 'draft' | 'form'>) =>
  input.form !== undefined || !REGISTERING_STATES.has(input.draft.state);

/**
 * Whether the next step waits for the registration: the scan ended without it, a prepared draft waits for someone
 * who may publish to send it, or the server refused it, and no job is running. The page then opens the registration on its own.
 */
export function registrationNeeded(input: DraftPageInput): boolean {
  const { draft } = input;
  if (!registrationShown(input)) return false;
  if (input.form !== undefined) return true;
  // While a job runs the page polls itself; the registration opens once the job is done.
  if (draftPageRefreshes(input)) return false;
  if ((draft.state === 'SCANNED' || draft.state === 'READY') && !registrationDeclared(draft)) return true;
  return (
    draft.state === 'READY' &&
    input.prepared !== null &&
    input.release == null &&
    input.autoPublication === undefined &&
    input.mayPublish === true &&
    (input.addOn === undefined || input.addOn.allowed)
  );
}

/** Whether the registration declares the rights a preparation needs. */
const registrationDeclared = (draft: DraftView) =>
  draft.rights.declaration !== null &&
  draft.rights.missingUses.length === 0 &&
  draft.config.rights?.webPlayback === true;

/** A button that opens the registration dialog. */
function settingsOpener(t: PageText, label: string = t.settings.open) {
  return html`<button
    class="btn w-fit"
    data-variant="outline"
    data-size="sm"
    type="button"
    aria-haspopup="dialog"
    command="show-modal"
    commandfor=${SETTINGS_DIALOG_ID}
    data-dialog-open=${SETTINGS_DIALOG_ID}
  >
    ${actionIcon('Settings')} ${label}
  </button>`;
}

/**
 * The registration, out of the page until it is needed: a dialog that opens on its own when the next step waits for
 * it (`data-open-on-load`), and from its button otherwise. The client replaces `section#settings` with the section the
 * server answers a sent form with (client/registration.ts).
 */
function settingsDialog(t: PageText, open: boolean, submit: TemplateResult | typeof nothing, body: TemplateResult) {
  return html`<dialog
    class="dialog"
    id=${SETTINGS_DIALOG_ID}
    aria-labelledby="settings-heading"
    data-open-on-load=${open ? '' : nothing}
  >
    <div class="w-full max-w-2xl overflow-y-auto lg:max-w-5xl">
      <header><h2 id="settings-heading">${t.settings.heading}</h2></header>
      <section class="grid gap-4" id="settings">${body}</section>
      <footer>
        <form method="dialog">
          <button class="btn" data-variant="outline">${actionIcon('X')} ${t.close}</button>
        </form>
        ${submit}
      </footer>
    </div>
  </dialog>`;
}

function prepareStatus(t: PageText, locale: Locale, input: DraftPageInput) {
  const job = currentJob(input, 'prepare');
  if (job === null || job.state === 'succeeded') return nothing;
  const lastError = (job.progress as { lastError?: string }).lastError;
  const form = (action: 'cancel' | 'retry') =>
    html`<form
      method="post"
      action=${`/jobs/${job.id}/${action}`}
      hx-post=${`/jobs/${job.id}/${action}`}
      hx-target=${IN_PLACE_TARGET}
      hx-select=${IN_PLACE_TARGET}
      hx-swap=${IN_PLACE_SWAP}
    >
      <button class="btn" data-variant=${action === 'cancel' ? 'outline' : nothing} data-size="sm" type="submit">
        ${actionIcon(action === 'cancel' ? 'X' : 'RotateCw')}
        ${action === 'cancel' ? t.prepare.cancel : t.prepare.retry}
      </button>
    </form>`;
  switch (job.state) {
    case 'queued':
      if (job.retryAt !== null) {
        return html`${waitingStatus(withValue(t.jobDeferred, formatDate(job.retryAt, locale)))} ${form('retry')}
        ${form('cancel')}`;
      }
    // falls through
    case 'running':
      return html`${waitingStatus(job.state === 'queued' ? t.prepare.queued : t.prepare.running)}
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

/**
 * How many charts the Bemuse export has and why each other one is left out (docs/registry-spec.md section 6.1), for a
 * preparation whose rights ask for Bemuse delivery.
 */
function bemuseExportView(t: PageText, prepared: PrepareSummary | null) {
  const bemuse = prepared?.bemuse;
  if (bemuse === undefined) return nothing;
  const texts = t.prepare.bemuse;
  const paths = new Map<keyof typeof texts.reasons, string[]>();
  for (const { path, reason } of bemuse.excludedCharts) paths.set(reason, [...(paths.get(reason) ?? []), path]);
  return html`<div class="grid gap-1 text-sm" data-bemuse-export>
    <p>${bemuse.skipped === undefined ? texts.charts(bemuse.charts) : texts.skipped[bemuse.skipped]}</p>
    ${
      paths.size === 0
        ? nothing
        : html`<p>${texts.excluded}</p>
            <ul class="list-disc ps-5">
              ${[...paths].map(
                ([reason, charts]) =>
                  html`<li>
                    ${texts.reasons[reason]}:
                    ${charts.map((path, index) => html`${index === 0 ? '' : ', '}<code>${path}</code>`)}
                  </li>`,
              )}
            </ul>`
    }
  </div>`;
}

/** Preparing the release and trying it in the player (docs/registry-spec.md sections 3.3 and 5). */
function prepareSection(t: PageText, input: DraftPageInput) {
  const { draft, prepared } = input;
  // The progress section shows any running or failed job. This section holds the actions after a scan.
  if (draft.state !== 'SCANNED' && draft.state !== 'READY') return nothing;
  const declared = registrationDeclared(draft);
  // A sent registration is prepared by the Registry in its turn (one draft per Publisher at a time): a button would only
  // be refused while another draft prepares.
  const queued = draft.state === 'SCANNED' && declared && draft.config.releaseVisibility !== undefined;
  const start = queued
    ? nothing
    : !declared
      ? html`<p class="text-muted-foreground text-sm">${t.prepare.needsRights}</p>
          ${settingsOpener(t)}`
      : html`<form
          method="post"
          action=${`/drafts/${draft.id}/prepare`}
          hx-post=${`/drafts/${draft.id}/prepare`}
          hx-target=${IN_PLACE_TARGET}
          hx-select=${IN_PLACE_TARGET}
          hx-swap=${IN_PLACE_SWAP}
        >
          <input type="hidden" name="generation" value=${String(draft.generation)} />
          <button class="btn" data-variant=${draft.state === 'READY' ? 'outline' : nothing} type="submit">
            ${actionIcon(draft.state === 'READY' ? 'RotateCw' : 'Play')}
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
          ${bemuseExportView(t, prepared)}
          ${playEmbedFrame(`/drafts/${draft.id}/preview-embed`, t.prepare.previewTitle)}
          <form method="post" action=${`/drafts/${draft.id}/try`} target="_blank">
            <button class="btn" data-variant="outline" type="submit">${actionIcon('Play')} ${t.prepare.tryIt}</button>
          </form>`;
  return section(
    'prepare',
    t.prepare.heading,
    html`<p class="text-muted-foreground text-sm">${t.prepare.lead}</p>
      ${queued ? waitingStatus(t.settings.waiting, true) : nothing} ${ready} ${start}`,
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
            ${trackURL === null ? nothing : html`<a class="text-sm font-medium underline underline-offset-4" href=${trackURL}>${t.publish.openTrack}</a>`}
            ${
              playURL === null
                ? nothing
                : html`<a
                    class="text-sm font-medium underline underline-offset-4"
                    href=${playURL}
                    target="_blank"
                    rel="noopener"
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
        ? release.yankedAt === null
          ? t.publish.yanked('')
          : withValue(t.publish.yanked, formatDate(release.yankedAt, locale))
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
                ${bemuseExportView(t, input.prepared)}
                ${input.embedURL === undefined ? nothing : playEmbedFrame(input.embedURL, t.publish.previewTitle)}
                <p class="text-sm"><a href=${release.manifestURL}>${t.publish.manifest}</a></p>
                <p class="text-sm">${t.publish.releaseId} <code data-release-id>${release.id}</code></p>
                ${
                  input.publicGranted === undefined
                    ? nothing
                    : visibilityControl(
                        `/drafts/${draft.id}/visibility`,
                        {
                          label: t.publish.visibility,
                          choices: t.publish.visibilities,
                          note: t.publish.visibilityNote,
                          submit: t.publish.changeVisibility,
                        },
                        release.visibility,
                        { releaseId: release.id },
                      )
                }
                ${
                  input.publicGranted === undefined
                    ? nothing
                    : grantControl(locale, {
                        draftId: draft.id,
                        releaseId: release.id,
                        publicGranted: input.publicGranted,
                      })
                }
                ${updateControl(t, draft)}
                ${takeDownControl(`/drafts/${draft.id}/take-down`, t.publish.takeDown, { releaseId: release.id })}`
        }`,
    );
  }
  if (draft.state !== 'READY' || input.prepared === null) return nothing;
  if (input.addOn !== undefined && !input.addOn.allowed) {
    const unavailable = input.addOn.base === null || input.addOn.base.add_on_policy === 'closed';
    return section(
      'publish',
      t.publish.heading,
      html`<p class="text-sm" role="status">
        ${
          input.addOn.rejected
            ? t.settings.addOnRejected
            : unavailable
              ? t.settings.addOnClosed
              : t.settings.addOnAwaiting
        }
      </p>`,
    );
  }
  if (input.autoPublication !== undefined) {
    return section(
      'publish',
      t.publish.heading,
      input.autoPublication === 'pending'
        ? waitingStatus(t.settings.publishing)
        : html`<p class="text-sm" role="status">${t.settings.publishBlocked}</p>`,
    );
  }
  // The registration's visibility is applied when the registration is sent: a draft that waits here waits for someone
  // who may publish to send it.
  return section(
    'publish',
    t.publish.heading,
    html`<p class="text-sm" role="status">
        ${input.mayPublish === false ? t.settings.awaitingPublisher : t.settings.sendToPublish}
      </p>
      ${input.mayPublish === false ? nothing : settingsOpener(t)}`,
  );
}

type StepState = 'done' | 'current' | 'waiting' | 'failed';

/** Where a draft is on its way from the upload to a release that can be tried, one state per step. */
export function progressSteps(state: DraftState): Record<'upload' | 'scan' | 'prepare' | 'ready', StepState> {
  const at = (
    {
      DRAFT: 0,
      UPLOADING: 0,
      UPLOADED: 1,
      SCANNING: 1,
      NEEDS_FIX: 1,
      SCANNED: 2,
      PREPARING: 2,
      READY: 3,
      PUBLISHED: 4,
      YANKED: 4,
    } as Partial<Record<DraftState, number>>
  )[state];
  // A failed or cancelled job leaves the draft at the step its page offers to run again; the status says which.
  const stopped = state === 'NEEDS_FIX' || state === 'FAILED' || state === 'CANCELLED';
  const step = (index: number): StepState =>
    at === undefined ? 'waiting' : index < at ? 'done' : index > at ? 'waiting' : stopped ? 'failed' : 'current';
  return { upload: step(0), scan: step(1), prepare: step(2), ready: step(3) };
}

const STEP_MARK: Record<StepState, string> = { done: '✓', current: '●', waiting: '○', failed: '!' };

/**
 * The draft's progress in one place: the steps from the upload to a release that can be tried, and the scan's or the
 * preparation's own progress while it runs in the background.
 */
function progressSection(t: PageText, locale: Locale, input: DraftPageInput) {
  const { draft } = input;
  const steps = progressSteps(draft.state);
  const names = ['upload', 'scan', 'prepare', 'ready'] as const;
  return section(
    'progress',
    t.progress.heading,
    html`<ol class="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-progress-steps>
        ${names.map(
          (name) =>
            html`<li
              class=${steps[name] === 'waiting' ? 'text-muted-foreground' : steps[name] === 'failed' ? 'text-destructive' : 'font-medium'}
              data-step=${name}
              data-step-state=${steps[name]}
              aria-current=${steps[name] === 'current' ? 'step' : nothing}
            >
              <span aria-hidden="true">${STEP_MARK[steps[name]]}</span> ${t.progress.steps[name]}
              <span class="sr-only">(${t.progress.stepState[steps[name]]})</span>
            </li>`,
        )}
      </ol>
      ${scanStatus(t, locale, input)} ${prepareStatus(t, locale, input)}
      ${
        draft.state === 'READY' && input.autoPublication === undefined && input.mayPublish !== false
          ? html`<p class="text-sm" role="status">${t.progress.ready}</p>`
          : draft.state === 'PUBLISHED'
            ? html`<p class="text-sm" role="status">${t.progress.published}</p>`
            : nothing
      }`,
  );
}

/** One draft: its files and upload, the scan's results, its information, its rights and its preparation (section 3.1). */
export function draftBody(locale: Locale, input: DraftPageInput): PageContent {
  const t = pageText(locale);
  const { draft } = input;
  const report = input.report;
  const crumbs: PageContent['crumbs'] = [
    { label: t.drafts, href: STUDIO_TRACKS_PATH },
    ...(draft.package === null
      ? []
      : [
          {
            label: draft.package.title,
            href: `/packages/${draft.package.id}/edit`,
            kind: 'package' as const,
          },
        ]),
    { label: draft.config.track?.title ?? t.untitled, kind: 'track' },
  ];
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${draft.config.track?.title ?? t.untitled}</h1>
      <p class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
        ${publisherLabel({ ...draft.publisher, name: draft.publisher.displayName }, input.issuer)}
        ${stateBadge(t, draft.state)}
      </p>
      ${
        draft.archivedAt === null
          ? nothing
          : html`<div class="flex flex-wrap items-center gap-3" data-archived>
              <p class="text-sm">${t.archive.isArchived}</p>
              ${restoreButton(t, draft.id, 'draft')}
            </div>`
      }
      ${registrationShown(input) ? settingsOpener(t) : nothing}
      ${
        draft.distributionId === null || FINAL_DRAFT_STATES.has(draft.state)
          ? nothing
          : html`<p class="text-sm" data-update-of>${t.update.draftLead}</p>`
      }
      ${
        draft.package === null
          ? nothing
          : html`<p class="text-sm" data-package>
              ${t.forPackage}
              <a href=${`/packages/${draft.package.id}/edit`}>${draft.package.title}</a>
            </p>`
      }
      ${
        input.notice === undefined
          ? nothing
          : html`<p class=${input.notice === 'stale' ? 'text-destructive text-sm' : 'text-sm'} role="status">
              ${input.notice === 'stale' ? t.stale : input.notice === 'restored' ? t.archive.restored : t.saved}
            </p>`
      }
    </div>
    ${progressSection(t, locale, input)} ${showsFileSection(draft.state) ? uploadSection(t, input) : nothing}
    ${prepareSection(t, input)} ${publishSection(t, locale, input)} ${registrationSettings(t, locale, input)}
    ${report === null ? nothing : section('scan', t.charts, reportBody(t, report, input.scoreboardOrigin, input.sameWork))}
    ${archiveSection(t, draft)} ${deleteSection(t, draft)} ${draftPageRefreshes(input) ? draftPoll(draft.id) : nothing}`;
  return { crumbs, body };
}

/**
 * Reads the draft page again every few seconds while a job runs and morphs it into the page in view, so the progress
 * moves while the preview keeps playing (src/pages/in-place.ts). The page it reads drops this once the job is done.
 */
function draftPoll(draftId: string) {
  return html`<div
    hidden
    data-poll
    hx-get=${`/drafts/${draftId}`}
    hx-trigger=${`every ${DRAFT_POLL_SECONDS}s`}
    hx-target=${IN_PLACE_TARGET}
    hx-select=${IN_PLACE_TARGET}
    hx-swap=${IN_PLACE_SWAP}
  ></div>`;
}

/**
 * Seconds between reads of a draft page that waits for a job: what a job that ended waits to be seen, and as often
 * as a job writes its progress (`PROGRESS_WRITE_MS`).
 */
export const DRAFT_POLL_SECONDS = 2;

/** Seconds between reloads of the same page without the client script: a whole page, so less often. */
export const DRAFT_RELOAD_SECONDS = 5;

/** Whether the page should reload itself: a scan or preparation of the current generation is still on its way. */
export function draftPageRefreshes(
  input: Pick<DraftPageInput, 'job' | 'autoPublication' | 'addOn'> & {
    draft: Pick<DraftView, 'state' | 'generation'>;
  },
): boolean {
  return (
    (input.autoPublication === 'pending' &&
      (input.draft.state === 'SCANNED' ||
        (input.draft.state === 'READY' &&
          (input.addOn === undefined ||
            (!input.addOn.rejected && input.addOn.base !== null && input.addOn.base.add_on_policy !== 'closed'))))) ||
    (input.job !== null &&
      input.job.generation === input.draft.generation &&
      (input.job.state === 'queued' || input.job.state === 'running'))
  );
}
