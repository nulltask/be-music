import { publisherLabel } from './publisher-label.ts';
import { actionIcon } from './action-icon.ts';
import { ARCHIVED_REGISTRATIONS_PATH, archiveButton, restoreButton } from './archive-controls.ts';
import { compactList, compactRow } from './compact-list.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { type AddOnPolicy, DEFAULT_ADD_ON_POLICY, type DraftState } from '../db/schema.ts';
import { FINAL_DRAFT_STATES, JOB_HELD_DRAFT_STATES, SCANNING_DRAFT_STATES, type DraftView } from '../drafts/drafts.ts';
import type { AddOnBase } from '../drafts/add-ons.ts';
import type { JobView } from '../drafts/inventory.ts';
import type { DraftSummary } from '../drafts/list.ts';
import type { EarlierRevision, MyTrackPage } from '../drafts/tracks.ts';
import { jobProgressView, preparationHint, publicationStopped } from './job-progress.ts';
import { RIGHTS_USES, type RightsUse } from '../drafts/rights-model.ts';
import { UPLOAD_RIGHTS_USES } from '../drafts/start.ts';
import type { UpdateChanges } from '../drafts/update-files.ts';
import type { UploadSessionView } from '../drafts/uploads.ts';
import { RELEASE_VISIBILITIES, RIGHTS_ROLES, type ReleaseVisibility } from '../db/schema.ts';
import type { PublisherContext } from '../publishers/context.ts';
import { trackDefaults } from '../prepare/manifest.ts';
import type { PrepareSummary } from '../prepare/run.ts';
import type { ReleasePermissions } from '../releases/permissions.ts';
import type { ReleaseView } from '../releases/publish.ts';
import { reportBody } from './scan-report.ts';
export { keysLabel, bpmLabel, lengthLabel } from './scan-report.ts';
import type { ScanReport } from '../scan/analyze.ts';
import type { SameWork } from '../scoreboard/chartsets.ts';
import { browseText } from './browse-text.ts';
import { formatDate, formatRecent, withValue } from './format.ts';
import { termsVersionLabel } from './terms-pages.ts';
import { shareView } from './share-view.ts';
import { registrationDialog } from './create-registration-dialog.ts';
import { GUIDE_PATH, STUDIO_TRACKS_PATH, TERMS_PATH, type PageContent } from './layout.ts';
import { entityLabel } from './entity-icon.ts';
import { listHref, listPagination } from './list-pagination.ts';
import { draftMoves, draftRing, earlierRevisionsView, myTrackRow, stateBadge } from './my-track-rows.ts';
import { visibilityIcons } from './studio-row.ts';
import {
  excludedCharts,
  FILES_DIALOG_ID,
  fileProblemLine,
  fileProblemNote,
  fileProblems,
  fileProblemSection,
  replaceFilesButton,
  type FileProblems,
} from './file-problems.ts';
import { fileText } from './file-text.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import { publicTrackSettings, visibilityControl } from './visibility-control.ts';
import { permissionsForm, permissionsStatus } from './release-permissions.ts';
import { playEmbedFrame } from './play-embed.ts';
import { carryForm, changesNote, updateFilesSection } from './update-changes.ts';
import { fileList } from './file-list.ts';
import { updateText } from './update-text.ts';
import { registrationConfirmation } from './take-down.ts';
import { pageText, type PageText } from './text.ts';
import { WAITING_RING_CLASS, waitingStatusClass } from './waiting-status.ts';

/** Draft states whose files may still change from the page; a running scan holds them. */
/**
 * The states that show the files section: before the upload is done, and when a scan sent the files back to fix.
 * Once the files are uploaded the page is about the registration, not its files.
 */
const FILE_SECTION_STATES: ReadonlySet<DraftState> = new Set(['DRAFT', 'UPLOADING', 'NEEDS_FIX']);

/**
 * Whether the draft page shows its files section. The problems at the top of the page take its place, with a dialog
 * that adds or replaces files.
 */
export const showsFileSection = (state: DraftState, problems?: FileProblems) =>
  problems === undefined && FILE_SECTION_STATES.has(state);

/** A live status with a visual indicator. Its text describes what the Registry is doing. */
function waitingStatus(message: string | TemplateResult, muted = false) {
  return html`<p class=${waitingStatusClass(muted)} role="status">
    <span class=${WAITING_RING_CLASS} aria-hidden="true"></span>
    ${message}
  </p>`;
}

const section = (id: string, title: string, body: TemplateResult | typeof nothing) =>
  html`<section class="card" data-size="sm" aria-labelledby=${`${id}-heading`} id=${id}>
    <header><h2 id=${`${id}-heading`}>${title}</h2></header>
    <section class="grid grid-cols-1 gap-4">${body}</section>
  </section>`;

/** The track list (section 3.1): the drafts of the Publisher the Account acts as, and a form to start one under it. */
export function draftsBody(
  locale: Locale,
  input: {
    issuer?: string | undefined;
    context: PublisherContext | undefined;
    list: MyTrackPage;
    /** Where this page starts, which its poll asks for again. */
    cursor?: string | undefined;
    termsVersion: string;
    notice?: 'deleted' | 'restored';
    /** The registration just archived, whose notice offers to restore it. */
    archivedId?: string;
    showArchive?: boolean;
  },
): TemplateResult {
  const t = pageText(locale);
  const { context, list } = input;
  return html`<div>
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h1 class="text-2xl font-semibold tracking-tight">${browseText(locale).mine.tracks}</h1>
        ${list.total === 0 ? nothing : html`<span class="text-muted-foreground text-sm tabular-nums" data-registration-total>${t.trackTotal(list.total)}</span>`}
      </div>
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
        : uploadDialog(locale, {
            id: 'new-track-dialog',
            title: t.newTrack,
            target: { publisherId: context.current.id, termsVersion: input.termsVersion },
          })
    }
    <div data-bulk-progress hidden></div>
    <div id="registration-list" class="grid gap-4">
      ${list.tracks.some((track) => track.drafts.some(draftMoves)) ? html`<div hidden data-poll hx-get=${listHref(STUDIO_TRACKS_PATH, undefined, input.cursor)} hx-trigger=${`every ${DRAFT_POLL_SECONDS}s`} hx-target="#registration-list" hx-select="#registration-list" hx-swap=${IN_PLACE_SWAP}></div>` : nothing}
      ${
        list.tracks.length === 0
          ? html`<div class="grid justify-items-center gap-1 py-8 text-center" data-empty-registrations>
              <p class="font-semibold">${t.noDrafts}</p>
              <p class="text-muted-foreground text-sm">${t.noDraftsLead}</p>
              <p class="text-sm"><a class="underline underline-offset-4" href=${GUIDE_PATH}>${t.guide}</a></p>
            </div>`
          : compactList(
              browseText(locale).mine.tracks,
              list.tracks.map((track) => myTrackRow(locale, track, input.issuer, context?.current.id)),
            )
      }
      ${listPagination(browseText(locale), list, STUDIO_TRACKS_PATH)}
    </div>
    ${
      input.showArchive
        ? html`<p class="text-sm">
            <a class="underline underline-offset-4" href=${ARCHIVED_REGISTRATIONS_PATH}>${t.archive.list}</a>
          </p>`
        : nothing
    }`;
}

/** The dialog that uploads BMS files as new registrations, with the button that opens it. `lead` comes before the rest. */
export function uploadDialog(
  locale: Locale,
  input: {
    id: string;
    title: string;
    variant?: 'outline';
    lead?: string;
    target: Omit<NewUploadTarget, 'locale'>;
  },
): TemplateResult {
  const t = pageText(locale);
  const { id, title, variant, lead, target } = input;
  return registrationDialog(locale, {
    id,
    title,
    opener: { icon: 'Upload', label: title, ...(variant === undefined ? {} : { variant }) },
    body: html`<div
      class="grid h-full content-start gap-3 has-[[data-batch-list]]:grid-rows-[minmax(0,1fr)] has-[[data-batch-list]]:[&>[data-upload-note]]:hidden has-[[data-bulk-form]:not([hidden])]:grid-rows-[minmax(0,1fr)] has-[[data-bulk-form]:not([hidden])]:[&>[data-upload-note]]:hidden"
    >
      ${lead === undefined ? nothing : html`<p class="text-sm" data-upload-note>${lead}</p>`}
      ${uploadControls(t, { ...target, locale })}
      <div data-upload-note>${termsNote(t, t.termsNote)}</div>
    </div>`,
    closeLabel: t.close,
    wide: true,
  });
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
    end: html`${draftRing(draft)} ${stateBadge(t, draft.state)} ${action === undefined ? nothing : action(draft, title)}`,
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

/** A publication the author sent: on its way, waiting for a moderator, or ended without a Release. */
export type AutoPublication = 'pending' | 'held' | 'blocked' | 'taken-down';

export interface DraftPageInput {
  showArchive?: boolean;
  issuer?: string | undefined;
  draft: DraftView;
  uploads: UploadSessionView[];
  addOn?: { base: AddOnBase | null; rejected: boolean; allowed: boolean };
  mayPublish?: boolean;
  autoPublication?: AutoPublication;
  job: JobView | null;
  report: ScanReport | null;
  /** The summary of the latest preparation of the current generation, once one succeeded: of a READY draft or a Release. */
  prepared: PrepareSummary | null;
  /** The Releases of the same track before the one the draft became. */
  earlier?: readonly EarlierRevision[];
  /** The Release the draft became, once published. */
  release?: ReleaseView | null;
  /** What the published Release allows, and a change of it under way. */
  permissions?: ReleasePermissions;
  updateId?: string;
  /** For an update under way: what it changes in the files of the published Release. */
  changes?: UpdateChanges;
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

/** What an upload that starts registrations needs to know. */
export interface NewUploadTarget {
  publisherId: string;
  termsVersion: string;
  locale?: Locale;
  packageId?: string;
  /** The release visibilities the Package lists, which its bulk settings offer alone. */
  releaseVisibilities?: readonly ReleaseVisibility[];
  addOnTrackId?: string;
}

/**
 * The upload's buttons, drop zone and progress, which the client script drives (client/upload.ts). With a draft it
 * uploads into that draft; with a Publisher it starts a registration with the first files chosen.
 */
export function uploadControls(t: PageText, target: { draftId: string; lead?: string } | NewUploadTarget) {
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
          ${'locale' in target ? t.newTrackLead : 'lead' in target ? target.lead : t.uploadLead}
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
            ? html`<details class="text-sm">
                <summary class="cursor-pointer py-1 font-medium">${t.bulkSummary}</summary>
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

function uploadSection(t: PageText, locale: Locale, input: DraftPageInput) {
  const { draft, uploads, changes } = input;
  const completed = uploads.filter((upload) => upload.state === 'completed').length;
  const target = { draftId: draft.id, ...(changes === undefined ? {} : { lead: updateText(locale).pickLead }) };
  return section(
    'files',
    t.upload,
    html`${changes !== undefined && uploads.length === 0 ? carryForm(locale, draft.id, changes.revision) : nothing}
    ${uploadControls(t, target)} ${termsNote(t, t.termsNote)}
    ${changes === undefined ? html`<p class="text-sm">${t.uploadedFiles(completed)}</p>` : nothing}
    ${uploadNext(t, input)} ${fileList(t, draft.id, uploads)}`,
  );
}

/** The dialog that adds or replaces files of a draft whose files were checked. */
function filesDialog(t: PageText, locale: Locale, input: DraftPageInput) {
  const words = fileText(locale);
  const lead = input.changes === undefined ? words.replaceLead : updateText(locale).pickLead;
  return registrationDialog(locale, {
    id: FILES_DIALOG_ID,
    title: words.replace,
    wide: true,
    opener: null,
    closeLabel: t.close,
    body: html`<div class="grid gap-3">
      ${uploadControls(t, { draftId: input.draft.id, lead })} ${termsNote(t, t.termsNote)}
      ${fileList(t, input.draft.id, input.uploads)}
    </div>`,
  });
}

/** Whether the draft can be deleted: never published, and no job holds it. */
export const draftDeletable = (state: DraftState) =>
  !FINAL_DRAFT_STATES.has(state) && !JOB_HELD_DRAFT_STATES.has(state);

function deleteSection(t: PageText, { draft, report }: DraftPageInput) {
  if (!draftDeletable(draft.state)) return nothing;
  return section(
    'delete',
    t.deleteDraft.open,
    registrationConfirmation(t, {
      kind: 'draft',
      action: `/drafts/${draft.id}/delete`,
      title: draft.config.track?.title || report?.charts[0]?.title || t.untitled,
      update: draft.distributionId !== null,
    }),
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

function takeDownSection(t: PageText, { release, draft, mayPublish, publicGranted, report }: DraftPageInput) {
  if (!mayPublish || release?.state !== 'published') return nothing;
  const title = draft.config.track?.title || report?.charts[0]?.title || t.untitled;
  return section(
    'take-down',
    t.publish.takeDown.open,
    registrationConfirmation(t, {
      kind: 'release',
      action: `/drafts/${draft.id}/take-down`,
      releaseId: release.id,
      title,
      revision: release.revision,
      ...(release.visibility !== 'private' && publicGranted !== undefined ? { settingsId: SETTINGS_DIALOG_ID } : {}),
    }),
  );
}

/** An update leaves the current release in place while its author works. */
function updateSection(t: PageText, { draft, release, updateId }: DraftPageInput) {
  if (release?.state !== 'published') return nothing;
  return section(
    'update',
    t.update.heading,
    html`
      <div class="grid gap-2 text-sm">
        <span class="badge w-fit" data-variant="secondary">${t.update.current(release.revision)}</span>
        <p>${t.update.lead}</p>
        <p class="text-muted-foreground">${updateId ? t.update.existing : t.update.hint}</p>
      </div>
      ${
        updateId
          ? html`<a class="btn w-fit" href=${`/drafts/${updateId}`} data-update-link
              >${actionIcon('Folder')} ${t.update.resume}</a
            >`
          : html`<form method="post" action=${`/drafts/${draft.id}/update`} data-update>
              <button class="btn group/submit" data-variant="outline" type="submit">
                <span class="inline-flex items-center gap-2 group-aria-busy/submit:hidden"
                  >${actionIcon('RefreshCw')} ${t.update.start}</span
                >
                <span class="hidden items-center gap-2 group-aria-busy/submit:inline-flex"
                  ><span class=${WAITING_RING_CLASS} aria-hidden="true"></span>${t.update.busy}</span
                >
              </button>
            </form>`
      }
    `,
  );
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

function waitingForPreparation(draft: DraftView) {
  return draft.state === 'SCANNED' && registrationDeclared(draft) && draft.config.releaseVisibility !== undefined;
}

/** Whether the last preparation failed, after which the author may try again or change the files. */
const preparationFailed = (input: DraftPageInput) =>
  input.draft.state === 'FAILED' && currentJob(input, 'prepare')?.state === 'failed';

function jobStatus(t: PageText, locale: Locale, input: DraftPageInput) {
  // A published draft's only job prepares a use allowed later, which the Release's own section shows.
  if (FINAL_DRAFT_STATES.has(input.draft.state)) return nothing;
  // The problems at the top of the page say what to do; trying again with the same files would fail again.
  if (problemsOf(input)?.kind === 'blocked') return nothing;
  const job = currentJob(input, 'prepare') ?? currentJob(input, 'scan');
  if ((!job || job.state === 'succeeded') && waitingForPreparation(input.draft))
    return html`<div class="grid gap-2 text-sm">
      ${waitingStatus(t.prepare.queued)}
      <p>${preparationHint(t, input)}</p>
      <p class="text-muted-foreground">${t.jobBackground}</p>
    </div>`;
  if (job === null) return input.report === null ? html`<p class="text-sm">${t.noScan}</p>` : nothing;
  const preparing = job.kind === 'prepare';
  const status = preparing
    ? t.prepare
    : {
        cancel: t.cancelScan,
        retry: t.retryScan,
        failed: t.scanFailed,
        cancelled: t.scanCancelled,
        queued: t.scanQueued,
        running: t.scanning,
      };
  const lastError = (job.progress as { lastError?: string }).lastError;
  const control = (action: 'retry' | 'cancel') =>
    html`<form
      method="post"
      action=${`/jobs/${job.id}/${action}`}
      hx-post=${`/jobs/${job.id}/${action}`}
      hx-target=${IN_PLACE_TARGET}
      hx-select=${IN_PLACE_TARGET}
      hx-swap=${IN_PLACE_SWAP}
    >
      <button class="btn" data-variant=${action === 'cancel' ? 'outline' : nothing} data-size="sm" type="submit">
        ${action === 'cancel' ? html`${actionIcon('X')} ${status.cancel}` : html`${actionIcon('RotateCw')} ${status.retry}`}
      </button>
    </form>`;
  if (job.state === 'succeeded') return nothing;
  if (job.state === 'cancelled')
    return html`<p class="text-sm">${status.cancelled}</p>
      ${control('retry')}`;
  if (job.state === 'failed')
    return html` <div class="grid min-w-0 gap-2 text-sm">
      <p class="text-destructive flex items-start gap-2" role="alert">
        ${actionIcon('TriangleAlert')} ${status.failed}
      </p>
      ${
        lastError
          ? html`<details class="text-muted-foreground">
              <summary class="cursor-pointer">${t.checkDetails}</summary>
              <code class="block max-h-24 overflow-auto whitespace-pre-wrap break-all">${lastError}</code>
            </details>`
          : nothing
      }
      ${
        preparationFailed(input)
          ? html`<p class="text-muted-foreground">${fileText(locale).failedHint}</p>
              <div class="flex flex-wrap items-center gap-2">
                ${control('retry')} ${replaceFilesButton(locale, 'outline')}
              </div>`
          : control('retry')
      }
    </div>`;
  const deferred = job.state === 'queued' && job.retryAt !== null;
  return html`<div class="grid gap-2 text-sm">
    ${
      preparing
        ? nothing
        : html`<p class="flex items-center gap-2 font-medium">
            <span class="text-emerald-600 dark:text-emerald-400">${actionIcon('Check')}</span>${t.uploadComplete}
          </p>`
    }
    ${waitingStatus(deferred ? withValue(t.jobDeferred, formatDate(job.retryAt!, locale)) : job.state === 'running' ? status.running : status.queued)}
    ${preparing && job.state === 'running' ? html`<p>${t.prepare.processing}</p>` : nothing}
    ${job.state === 'running' ? jobProgressView(t, job) : nothing}
    ${preparing ? html`<p>${preparationHint(t, input)}</p>` : registrationDeclared(input.draft) ? nothing : html`<p>${t.afterCheck}</p>`}
    <p class="text-muted-foreground">${t.jobBackground}</p>
    <div class="flex flex-wrap gap-2">${deferred ? control('retry') : nothing}${control('cancel')}</div>
  </div>`;
}

const problemsOf = (input: Pick<DraftPageInput, 'draft' | 'report'>) =>
  fileProblems(input.draft.state, input.report ?? null);

/** Whether a scanned draft waits for its author to review the registration, rather than for its preparation. */
const waitsForReview = (draft: DraftView) => draft.state === 'SCANNED' && !registrationDeclared(draft);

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

const permissionOrder: readonly RightsUse[] = ['webPlayback', ...RIGHTS_USES.filter((use) => use !== 'webPlayback')];

export function registrationOptions(
  t: PageText,
  locale: Locale,
  input?: DraftPageInput,
  visibilities: readonly ReleaseVisibility[] = RELEASE_VISIBILITIES,
  showUses = true,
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
      : (input?.publicGranted ?? input?.draft.config.publicPackageAllowed === true);
  const visibility =
    form?.section === 'settings'
      ? form.values.releaseVisibility
      : (input?.release?.visibility ?? input?.draft.config.releaseVisibility);
  const addOnPolicy =
    (form?.section === 'settings' ? form.values.addOnPolicy : input?.draft.config.addOnPolicy) ??
    input?.trackAddOnPolicy ??
    DEFAULT_ADD_ON_POLICY;
  const fixedPlayback = input === undefined || (declaration === null && form === undefined && used('webPlayback'));
  return html`
    <fieldset class="grid min-w-0 gap-3" data-rights-panel>
      <legend class="font-medium">${t.rights}</legend>
      ${addOn === undefined && showUses ? html`<p class="text-muted-foreground text-sm">${t.rightsLead}</p>` : nothing}
      ${
        declaration === null
          ? nothing
          : html`<p class="text-sm" data-declaration>
              ${withValue((at) => t.declared(t.roles[declaration.role], at, termsVersionLabel(declaration.termsVersion, locale)), formatDate(declaration.declaredAt, locale))}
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
                      aria-invalid=${invalid('role')}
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
      ${
        showUses
          ? html`<fieldset class="grid min-w-0 gap-3 text-sm">
              <legend class="mb-2 font-medium">${t.permittedUses}</legend>
              ${permissionOrder
                .filter((use) => addOn === undefined || use !== 'bemuseDistribution')
                .map((use) => {
                  const fixed = use === 'webPlayback' && fixedPlayback;
                  return html`<label
                    class=${fixed ? 'flex items-start gap-2 border-b pb-3' : 'flex cursor-pointer items-start gap-2'}
                  >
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
            </fieldset>`
          : nothing
      }
    </fieldset>
    <div class="grid min-w-0 content-start gap-1.5 sm:gap-2" data-visibility-panel>
      ${
        visibilities.length === 0
          ? nothing
          : html`<fieldset class="grid min-w-0 gap-1.5 sm:gap-2">
              <legend class="font-medium">${t.publish.visibilityHeading}</legend>
              <p class="text-muted-foreground text-sm">${t.publish.visibilityLead}</p>
              ${visibilities.map(
                (value) =>
                  html`<label
                    class="flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm sm:gap-3 sm:px-3 sm:py-2 has-checked:border-primary has-checked:bg-muted"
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
            </fieldset>`
      }
      ${visibilities.length === 0 ? nothing : publicTrackSettings(locale, t, (visibility ?? 'public') === 'public', publicPackageAllowed, addOn === undefined && !(input && FINAL_DRAFT_STATES.has(input.draft.state)) ? addOnPolicy : undefined)}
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
    <div class="flex h-full min-h-0 flex-col gap-2 sm:gap-3">
      <div class="grid min-h-0 content-start gap-1.5 overflow-y-auto sm:gap-3" data-bulk-content>
        <div data-bulk-folders></div>
        <input type="hidden" name="termsVersion" value=${termsVersion} />
        <input type="hidden" name="intent" value="process" />
        ${registrationOptions(t, locale, undefined, visibilities)}
      </div>
      <div class="mt-auto grid shrink-0 gap-2">
        <div data-bulk-terms class="border-t pt-2 [&>p]:text-xs">${termsNote(t, t.bulkTerms)}</div>
        <div data-bulk-actions></div>
      </div>
    </div>
  </form>`;
}

function registrationSettings(t: PageText, locale: Locale, input: DraftPageInput) {
  const { draft, form } = input;
  if (!registrationShown(input)) return nothing;
  const finalized = FINAL_DRAFT_STATES.has(draft.state);
  const problems = problemsOf(input);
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
        placeholder=${t.settings.placeholders[name]}
        value=${trackValue(name)}
        aria-invalid=${invalid(name)}
      />
    </label>`;
  const release = input.release;
  const permissions = input.mayPublish && release?.state === 'published' ? input.permissions : undefined;
  const editVisibility = release?.state === 'published' && input.publicGranted !== undefined;
  // The dialog's footer holds the button, at its bottom right, outside the section the client replaces.
  const submit = finalized
    ? nothing
    : html`<div
          data-registration-notes
          class="text-muted-foreground grid w-full gap-1 border-t pt-2 text-xs [&>p]:text-xs"
        >
          ${problems?.kind === 'partial' ? fileProblemLine(locale, problems) : nothing}
          ${termsNote(t, publishes ? t.termsRegister : t.termsSaveNote)}
          ${publishes || process ? html`<p>${publishes ? t.settings.background : t.settings.backgroundEditor}</p>` : nothing}
        </div>
        <div class="min-w-fit flex-1" data-registration-actions></div>
        <button
          class="btn group/submit"
          form=${SETTINGS_FORM_ID}
          name="intent"
          value=${process ? 'process' : resubmit ? 'publish' : 'save'}
          type="submit"
          ?disabled=${settingsLocked(draft)}
        >
          <span class="inline-flex items-center gap-2 group-aria-busy/submit:hidden"
            >${actionIcon(publishes ? 'Upload' : process ? 'Play' : 'Save')}
            ${publishes ? t.settings.start : process ? t.settings.prepare : t.save}</span
          >
          <span class="hidden items-center gap-2 group-aria-busy/submit:inline-flex"
            ><span class=${WAITING_RING_CLASS} aria-hidden="true"></span
            >${publishes ? t.settings.registering : t.settings.saving}</span
          >
        </button>`;
  return settingsDialog(
    t,
    registrationNeeded(input),
    submit,
    html`${
        editVisibility
          ? html`<div class="mb-4 border-b pb-4">
              ${visibilityControl(
                `/drafts/${draft.id}/visibility`,
                {
                  label: t.publish.visibilityHeading,
                  choices: t.publish.visibilities,
                  note: t.publish.visibilityNote,
                  submit: t.publish.saveChanges,
                },
                release.visibility,
                { releaseId: release.id },
                publicTrackSettings(
                  locale,
                  t,
                  release.visibility === 'public',
                  input.publicGranted === true,
                  input.addOn === undefined && input.mayPublish ? input.trackAddOnPolicy : undefined,
                  true,
                ),
              )}
            </div>`
          : nothing
      }
      ${
        release == null || permissions === undefined
          ? nothing
          : permissionsForm(t, locale, {
              draftId: draft.id,
              releaseId: release.id,
              termsVersion: draft.rights.termsVersion,
              addOn: input.addOn !== undefined,
              held: release.held,
              permissions,
              terms: termsNote(t, t.termsSaveNote),
            })
      }
      <form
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
        ${settingsWaitForJob(draft) ? html`<p class="text-muted-foreground text-sm">${t.settingsWait}</p>` : nothing}
        <fieldset class="grid min-w-0 gap-3" ?disabled=${settingsLocked(draft)}>
          <fieldset class="grid min-w-0 gap-3" data-information-panel>
            ${input.changes === undefined || finalized ? nothing : changesNote(locale, input.changes)}
            ${problems?.kind === 'partial' ? fileProblemNote(locale, problems) : nothing}
            <legend class="font-medium">${t.information}</legend>
            ${input.report && !finalized ? html`<p class="text-muted-foreground text-sm">${t.settings.trackLead}</p>` : nothing}
            ${field('title', t.title)} ${field('artist', t.artist)} ${field('genre', t.genre)}
            ${finalized ? nothing : html`<p class="text-muted-foreground text-sm">${t.settings.trackHint}</p>`}
          </fieldset>
          ${registrationOptions(t, locale, input, editVisibility ? [] : RELEASE_VISIBILITIES, permissions === undefined)}
        </fieldset>
      </form> `,
  );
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
  if (problemsOf(input)?.kind === 'blocked') return false;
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
function settingsOpener(t: PageText, label?: string) {
  return html`<button
    class="btn w-fit"
    data-variant=${label ? nothing : 'outline'}
    data-size=${label ? nothing : 'sm'}
    type="button"
    aria-haspopup="dialog"
    command="show-modal"
    commandfor=${SETTINGS_DIALOG_ID}
    data-dialog-open=${SETTINGS_DIALOG_ID}
  >
    ${actionIcon(label ? 'Eye' : 'Settings')} ${label ?? t.settings.open}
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
    <div class="h-[min(47rem,calc(100dvh-2rem))] w-full max-w-2xl overflow-hidden gap-3! max-sm:gap-2! max-sm:p-4!">
      <header class="gap-3!">
        <div class="flex items-center justify-between gap-2">
          <h2 id="settings-heading">${t.settings.heading}</h2>
          <form method="dialog">
            <button class="btn" data-variant="ghost" data-size="icon" aria-label=${t.close} title=${t.close}>
              ${actionIcon('X')}
            </button>
          </form>
        </div>
        <div data-registration-steps></div>
      </header>
      <section class="-mx-1 min-h-0 overflow-y-auto p-1" id="settings">${body}</section>
      <footer class="flex-row! flex-wrap! items-center gap-2! max-sm:pt-0!">${submit}</footer>
    </div>
  </dialog>`;
}

/**
 * How many charts the Bemuse export has and why each other one is left out (docs/registry-spec.md section 6.1), for a
 * preparation whose rights ask for Bemuse delivery.
 */
function bemuseExportView(t: PageText, prepared: { bemuse?: PrepareSummary['bemuse'] | undefined } | null) {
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
  if (problemsOf(input)?.kind === 'blocked') return nothing;
  const declared = registrationDeclared(draft);
  // A sent registration is prepared by the Registry in its turn (one draft per Publisher at a time): a button would only
  // be refused while another draft prepares.
  if (waitingForPreparation(draft)) return nothing;
  if (waitsForReview(draft) && draft.rights.declaration === null)
    return section(
      'prepare',
      t.prepare.reviewHeading,
      html`<p class="text-sm">${t.prepare.reviewLead}</p>
        ${settingsOpener(t, t.settings.review)}`,
    );
  const start = !declared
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
  if (draft.state !== 'READY' || prepared === null) return section('prepare', t.prepare.heading, start);
  return section(
    'prepare',
    t.prepare.readyHeading,
    html`<div class="grid min-w-0 gap-3 text-sm">
      <p class="flex items-start gap-2">
        <span class="shrink-0 text-emerald-600 dark:text-emerald-400">${actionIcon('Check')}</span>
        ${t.prepare.lead}
      </p>
      <p class="font-medium">${t.prepare.summary(prepared.charts, prepared.blobs)}</p>
      ${bemuseExportView(t, prepared)} ${playEmbedFrame(`/drafts/${draft.id}/preview-embed`, t.prepare.previewTitle)}
      <div class="flex flex-col items-start gap-2 sm:flex-row sm:gap-4">
        <form
          class="grid justify-items-start gap-2"
          method="post"
          action=${`/drafts/${draft.id}/try`}
          target="_blank"
          rel="noopener"
        >
          <button class="btn" type="submit" aria-describedby="preview-link-note">
            ${actionIcon('Play')} ${t.prepare.tryIt} ${actionIcon('ExternalLink')}
          </button>
          <p class="text-muted-foreground text-xs" id="preview-link-note">${t.prepare.linkNote}</p>
        </form>
        ${start}
      </div>
    </div>`,
  );
}

function releaseSummary(t: PageText, locale: Locale, release: ReleaseView) {
  const removed = release.state === 'yanked';
  const message = removed
    ? release.yankedAt === null
      ? t.publish.yanked('')
      : withValue(t.publish.yanked, formatDate(release.yankedAt, locale, true))
    : release.held
      ? t.publish.held
      : t.publish.description[release.visibility];
  return html`<div class="grid gap-2 text-sm">
    <p class="flex items-start gap-2" role="status">
      ${removed ? nothing : release.held ? html`<span class="text-destructive shrink-0">${actionIcon('TriangleAlert')}</span>` : html`<span class="shrink-0 text-emerald-600 dark:text-emerald-400">${actionIcon('Check')}</span>`}
      <span>${message}</span>
    </p>
    <div class="flex flex-wrap gap-2">
      <span class="badge" data-variant="secondary">${t.publish.revision(release.revision)}</span>
      ${removed || release.held ? nothing : html`<span class="badge gap-1" data-variant="secondary">${actionIcon(visibilityIcons[release.visibility])} ${t.publish.visibilities[release.visibility]}</span>`}
    </div>
  </div>`;
}

/** The Bemuse export the Release delivers: none once it may not be, and the latest one where it was allowed later. */
const releaseExport = ({ permissions, prepared }: DraftPageInput) =>
  permissions === undefined
    ? prepared
    : { bemuse: permissions.current.bemuseDistribution ? (permissions.bemuse ?? prepared?.bemuse) : undefined };

/**
 * Publishing a prepared draft, and the Release it became (docs/registry-spec.md section 3.1): the visibility to publish
 * with, then the Release's revision, its manifest and a way to take it down.
 */
function publishSection(t: PageText, locale: Locale, input: DraftPageInput) {
  const { draft, release } = input;
  if (release !== undefined && release !== null) {
    const heading = release.state === 'yanked' ? t.states.YANKED : release.held ? t.publish.review : t.publish.heading;
    return section(
      'publish',
      heading,
      html`${releaseSummary(t, locale, release)} ${permissionsStatus(t, locale, input.permissions)}
      ${
        release.state === 'yanked'
          ? nothing
          : html`${excludedCharts(locale, input.prepared?.excludedCharts ?? [], input.report)}
              ${release.held ? nothing : shareView(locale, input.share)} ${bemuseExportView(t, releaseExport(input))}
              ${input.embedURL === undefined ? nothing : playEmbedFrame(input.embedURL, t.publish.previewTitle)}
              <details class="min-w-0 text-sm">
                <summary class="cursor-pointer font-medium">${t.publish.technical}</summary>
                <div class="mt-2 grid gap-2">
                  ${release.held ? nothing : html`<a class="w-fit underline underline-offset-4" href=${release.manifestURL}>${t.publish.manifest}</a>`}
                  <p class="break-all">${t.publish.releaseId} <code data-release-id>${release.id}</code></p>
                </div>
              </details>`
      }
      ${earlierRevisionsView(locale, input.earlier)}`,
    );
  }
  if (draft.state !== 'READY' || input.prepared === null) return nothing;
  const visibility = draft.config.releaseVisibility;
  const approval = input.addOn && !input.addOn.allowed ? input.addOn : undefined;
  const pending = input.autoPublication === 'pending';
  const held = input.autoPublication === 'held';
  const stopped = input.autoPublication !== undefined && !pending && !held;
  const canReview = !approval && !pending && !held && input.mayPublish === true;
  const status = (message: string, warning = false) =>
    html`<p class="flex items-start gap-2 text-sm" role=${warning ? 'alert' : 'status'}>
      ${warning ? html`<span class="text-destructive shrink-0">${actionIcon('TriangleAlert')}</span>` : nothing}
      ${message}
    </p>`;
  const notice = () => {
    if (approval) {
      if (approval.rejected) return status(t.settings.addOnRejected, true);
      if (!approval.base || approval.base.add_on_policy === 'closed') return status(t.settings.addOnClosed, true);
      return status(t.settings.addOnAwaiting);
    }
    if (input.autoPublication === 'pending') return waitingStatus(t.settings.publishing);
    if (input.autoPublication !== undefined) return status(publicationStopped(t, input.autoPublication), stopped);
    return status(canReview ? t.settings.sendToPublish : t.settings.awaitingPublisher);
  };
  return section(
    'publish',
    t.settings.finish,
    html`${
      visibility === undefined
        ? nothing
        : html`<p class="flex items-center gap-2 text-sm">
            ${t.publish.visibility}
            <span class="badge gap-1" data-variant="secondary"
              >${actionIcon(visibilityIcons[visibility])} ${t.publish.visibilities[visibility]}</span
            >
          </p>`
    }
    ${notice()} ${canReview ? settingsOpener(t, stopped ? t.settings.reviewAgain : t.settings.review) : nothing}`,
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
  const scan = currentJob(input, 'scan');
  if (scan?.state === 'failed' || scan?.state === 'cancelled') {
    steps.upload = 'done';
    steps.scan = scan.state === 'failed' ? 'failed' : 'waiting';
  }
  const preparation = currentJob(input, 'prepare');
  if (preparation?.state === 'failed' || preparation?.state === 'cancelled') {
    steps.upload = steps.scan = 'done';
    steps.prepare = preparation.state === 'failed' ? 'failed' : 'waiting';
  }
  if (waitsForReview(draft)) steps.prepare = 'waiting';
  if (problemsOf(input)?.kind === 'blocked') {
    steps.scan = 'failed';
    steps.prepare = 'waiting';
  }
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
              <span
                aria-hidden="true"
                class=${steps[name] === 'done' ? 'text-emerald-600 dark:text-emerald-400' : nothing}
                >${STEP_MARK[steps[name]]}</span
              >
              ${t.progress.steps[name]}
              <span class="sr-only">(${t.progress.stepState[steps[name]]})</span>
            </li>`,
        )}
      </ol>
      ${jobStatus(t, locale, input)}`,
  );
}

/** Whether the page has the dialog that adds or replaces files: where its files section is not shown. */
const filesDialogShown = (input: DraftPageInput, problems: FileProblems | undefined) =>
  problems !== undefined ||
  preparationFailed(input) ||
  (input.changes !== undefined && !showsFileSection(input.draft.state, problems));

/** What an update changes in the track's files, once it has files. */
function changesSection(locale: Locale, input: DraftPageInput, problems: FileProblems | undefined) {
  const { draft, uploads, changes } = input;
  if (changes === undefined || uploads.length === 0) return nothing;
  return updateFilesSection(locale, {
    draftId: draft.id,
    generation: draft.generation,
    changes,
    // The files wait for their check only while they are collected, and only once each has arrived.
    check: draft.state === 'UPLOADING' && uploads.every((upload) => upload.state === 'completed'),
    replace: filesDialogShown(input, problems),
  });
}

/** One draft: its files and upload, the scan's results, its information, its rights and its preparation (section 3.1). */
export function draftBody(locale: Locale, input: DraftPageInput): PageContent {
  const t = pageText(locale);
  const { draft } = input;
  const report = input.report;
  const problems = problemsOf(input);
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
        ${stateBadge(t, problems?.kind === 'blocked' ? 'NEEDS_FIX' : draft.state, waitsForReview(draft) && problems?.kind !== 'blocked' ? t.myTracks.review : undefined)}
      </p>
      ${
        !input.showArchive || draft.archivedAt === null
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
    ${problems === undefined ? nothing : fileProblemSection(locale, problems)} ${progressSection(t, locale, input)}
    ${changesSection(locale, input, problems)}
    ${showsFileSection(draft.state, problems) ? uploadSection(t, locale, input) : nothing} ${prepareSection(t, input)}
    ${publishSection(t, locale, input)} ${updateSection(t, input)} ${registrationSettings(t, locale, input)}
    ${report === null ? nothing : section('scan', t.scanHeading, reportBody(locale, report, input.scoreboardOrigin, input.sameWork, draft.state === 'PUBLISHED'))}
    ${input.showArchive ? archiveSection(t, draft) : nothing} ${deleteSection(t, input)} ${takeDownSection(t, input)}
    ${filesDialogShown(input, problems) ? filesDialog(t, locale, input) : nothing}
    ${draftPageRefreshes(input) ? draftPoll(draft.id) : nothing}`;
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
