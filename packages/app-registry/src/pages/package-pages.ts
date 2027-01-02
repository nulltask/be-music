import { artistAvatarURL } from '../browse/browse.ts';
import { publisherLabel } from './publisher-label.ts';
import { actionIcon } from './action-icon.ts';
import { listPagination } from './list-pagination.ts';
import {
  AUTHOR_LINKS,
  ownWorkState,
  type StudioLinks,
  updatedDetail,
  visibilityBadge,
  wrappedTitle,
} from './studio-row.ts';
import { compactList, compactRow, numberedTitle } from './compact-list.ts';
import {
  createRegistrationDialog,
  dialogOpener,
  registrationDialog,
  type DialogOpener,
} from './create-registration-dialog.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { PackageDraftView, PackageView } from '../packages/packages.ts';
import type { MyPackage, MyPackagePage, ReleaseSummary } from '../packages/listing.ts';
import type { PackageDraftSummary } from '../drafts/list.ts';
import { draftName } from './draft-name.ts';
import type { PublisherContext } from '../publishers/context.ts';
import { browseText } from './browse-text.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import { DRAFT_POLL_SECONDS, uploadDialog } from './draft-pages.ts';
import { JOB_HELD_DRAFT_STATES, packageReleaseVisibilities } from '../drafts/drafts.ts';
import { WAITING_RING_CLASS } from './waiting-status.ts';
import { entityLink } from './entity-icon.ts';
import { contextPublisherField, STUDIO_PATH, STUDIO_TRACKS_PATH, type PageContent } from './layout.ts';
import { packageText, type PackageText } from './package-text.ts';
import { playEmbedFrame } from './play-embed.ts';
import { takeDownControl } from './take-down.ts';
import { visibilityControl } from './visibility-control.ts';
import { pageText } from './text.ts';
import type { TransferCounts } from '../transfers/transfers.ts';
import { allTakenDown, takenDownLink, takenDownParams } from './taken-down.ts';
import { transferLink, transfersLink } from './transfer-pages.ts';
import { transferText } from './transfer-text.ts';

const card = (id: string, title: string, body: TemplateResult | typeof nothing) =>
  html`<section class="card" data-size="sm" aria-labelledby=${`${id}-heading`} id=${id}>
    <header><h2 id=${`${id}-heading`}>${title}</h2></header>
    <section class="grid gap-4">${body}</section>
  </section>`;

const notice = (t: PackageText, value: 'saved' | 'stale' | undefined) =>
  value === undefined
    ? nothing
    : html`<p class=${value === 'stale' ? 'text-destructive text-sm' : 'text-sm'} role="status">
        ${value === 'stale' ? t.stale : t.saved}
      </p>`;

/** The visibilities a Package can take; `closed` names one it cannot take now. */
export const visibilityOptions = (t: PackageText, selected: string, closed?: 'public') =>
  (['public', 'unlisted', 'private'] as const).map(
    (visibility) =>
      html`<option value=${visibility} ?selected=${visibility === selected} ?disabled=${visibility === closed}>
        ${t.visibilities[visibility]}
      </option>`,
  );

const NEW_PACKAGE_DIALOG = 'new-package-dialog';

/** The Account's Packages and a form to start one (docs/registry-spec.md section 3.4). */
export function packagesBody(
  locale: Locale,
  input: {
    issuer?: string | undefined;
    context: PublisherContext | undefined;
    list: MyPackagePage;
    /** Whether those that were taken down are listed, too. */
    takenDown?: boolean;
    transfers: TransferCounts;
  },
): TemplateResult {
  const t = packageText(locale);
  const { list } = input;
  const empty = list.packages.length === 0 && list.takenDown === 0;
  const opener: DialogOpener = { icon: 'Plus', label: t.newPackage };
  return html`<div class="grid gap-2">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h1 class="text-2xl font-semibold tracking-tight">${browseText(locale).mine.packages}</h1>
        ${list.total === 0 ? nothing : html`<span class="text-muted-foreground text-sm tabular-nums" data-package-total>${browseText(locale).packageTotal(list.total, false)}</span>`}
      </div>
      <p class="text-muted-foreground text-sm">${t.packagesLead}</p>
      ${input.context === undefined ? nothing : transfersLink(locale, input.transfers)}
    </div>
    ${
      input.context === undefined
        ? nothing
        : createRegistrationDialog(locale, {
            id: NEW_PACKAGE_DIALOG,
            title: t.newPackage,
            // Without Packages, the button stands in the middle of the page instead.
            opener: empty ? null : opener,
            action: '/packages',
            fields: html`
              ${contextPublisherField(t.owner, 'ownerPublisherId', input.context, input.issuer)}
              <label class="grid gap-1 text-sm"
                >${t.title} <input class="input" name="title" required maxlength="200" autocomplete="off"
              /></label>
              <label class="grid gap-1 text-sm"
                >${t.visibility}
                <select class="select" name="visibility">
                  ${visibilityOptions(t, 'public')}
                </select></label
              >
            `,
          })
    }
    ${
      empty
        ? html`<div class="grid justify-items-center gap-1 py-8 text-center" data-empty-packages>
            <p class="font-semibold">${t.none}</p>
            <p class="text-muted-foreground text-sm">${t.noneLead}</p>
            ${input.context === undefined ? nothing : html`<div class="mt-3">${dialogOpener(NEW_PACKAGE_DIALOG, opener)}</div>`}
          </div>`
        : list.packages.length === 0
          ? allTakenDown(locale, 'packages')
          : compactList(
              browseText(locale).mine.packages,
              list.packages.map((pkg) => myPackageRow(locale, pkg, input.issuer, input.context?.current.id)),
            )
    }
    ${listPagination(browseText(locale), { ...list, more: takenDownParams(input.takenDown) }, '/studio/packages')}
    ${takenDownLink(locale, 'packages', { count: list.takenDown, shown: input.takenDown })}`;
}

export interface PackageEditInput {
  issuer?: string | undefined;
  package: PackageView;
  draft: PackageDraftView;
  releases: Map<string, ReleaseSummary>;
  candidates: ReleaseSummary[];
  /** Registrations started from the Package and not yet published. */
  uploads: PackageDraftSummary[];
  /** Whether the author may publish it, which a team keeps to its owners and admins. */
  mayPublish: boolean;
  locale: Locale;
  /** The terms an upload from this page agrees to. */
  termsVersion: string;
  /** The draft states, in the page's language. */
  draftStates: Record<PackageDraftSummary['state'], string>;
  notice?: 'saved' | 'stale';
}

export const releaseLabel = (t: PackageText, release: ReleaseSummary) =>
  `${release.title} — ${release.artist} (${release.publisherName} · ${t.revision(release.revision)})`;

export function releaseSuggestion(locale: Locale, release: ReleaseSummary, issuer?: string) {
  return {
    id: release.id,
    label: releaseLabel(packageText(locale), release),
    avatarURL: release.publisherKind === 'artist' ? artistAvatarURL(issuer, release.publisherSlug) : undefined,
  };
}

/** A form that changes the draft's entries in place, with `fields` beside the generation it was read at. */
const entriesForm = (input: PackageEditInput, className: string, fields: TemplateResult) => {
  const action = `/packages/${input.package.id}/entries`;
  return html`<form
    class=${className}
    method="post"
    action=${action}
    hx-post=${action}
    hx-target=${IN_PLACE_TARGET}
    hx-select=${IN_PLACE_TARGET}
    hx-swap=${IN_PLACE_SWAP}
  >
    <input type="hidden" name="generation" value=${String(input.draft.generation)} />${fields}
  </form>`;
};

/** The tracks in the Package's order and the two ways to add one: a registered track, or a new upload (section 3.4). */
function entriesSection(t: PackageText, input: PackageEditInput) {
  const { draft, locale } = input;
  const count = draft.entries.length;
  return html`<section class="card" data-size="sm" aria-labelledby="entries-heading" id="entries">
    <header class="flex! flex-wrap items-baseline justify-between gap-2">
      <h2 id="entries-heading">${t.entries}</h2>
      ${count === 0 ? nothing : html`<span class="text-muted-foreground text-sm tabular-nums" data-entry-total>${browseText(locale).trackTotal(count, false)}</span>`}
    </header>
    <section class="grid gap-4">
      ${
        count === 0
          ? html`<div class="grid justify-items-center gap-1 pt-4 text-center" data-empty-entries>
              <p class="font-semibold">${t.noEntries}</p>
              <p class="text-muted-foreground text-sm">${t.noEntriesLead}</p>
            </div>`
          : html`<p class="text-muted-foreground text-sm">${t.entriesLead}</p>`
      }
      <div class=${`flex flex-wrap items-center gap-2 ${count === 0 ? 'justify-center pb-4' : ''}`} id="add-entries">
        ${addRegisteredDialog(t, input)} ${uploadEntryDialog(t, input)}
      </div>
      <div data-bulk-progress hidden></div>
      ${count === 0 ? nothing : entryList(t, input)} ${uploadsList(t, input)}
    </section>
  </section>`;
}

function entryList(t: PackageText, input: PackageEditInput) {
  const { entries } = input.draft;
  const movable = entries.length > 1;
  // The form a drop sends (client/main.ts).
  const moveForm = html`<div hidden data-package-move>
    ${entriesForm(
      input,
      '',
      html`<input type="hidden" name="op" value="move" /><input type="hidden" name="releaseId" /><input
          type="hidden"
          name="targetId"
        />`,
    )}
  </div>`;
  return html`${movable ? moveForm : nothing}
  ${compactList(
    t.entries,
    entries.map((entry, index) => {
      const release = input.releases.get(entry.releaseId);
      const available = release !== undefined && release.state === 'published' && !release.held;
      const title = release?.title ?? entry.releaseId;
      const button = (op: 'up' | 'down', label: string, disabled: boolean) =>
        html`<button
          class="btn"
          data-size="icon"
          data-variant="outline"
          name="op"
          value=${op}
          aria-label=${label}
          title=${label}
          ?disabled=${disabled}
        >
          ${actionIcon(op === 'up' ? 'ArrowUp' : 'ArrowDown')}
        </button>`;
      return compactRow({
        ...(movable
          ? {
              avatar: html`<span
                hidden
                data-drag-handle
                data-package-release=${entry.releaseId}
                data-tooltip=${t.drag}
                class="text-muted-foreground hover:bg-muted inline-flex size-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-md select-none active:cursor-grabbing"
                >${actionIcon('GripVertical')}</span
              >`,
            }
          : {}),
        title: html`<span class="line-clamp-2 wrap-anywhere sm:line-clamp-1">${numberedTitle(index + 1, title)}</span>`,
        wrapTitle: true,
        titleHint: title,
        details:
          release === undefined
            ? []
            : [
                release.artist,
                release.publisherKind === input.package.owner.kind && release.publisherSlug === input.package.owner.slug
                  ? null
                  : publisherLabel(
                      { kind: release.publisherKind, slug: release.publisherSlug, name: release.publisherName },
                      input.issuer,
                    ),
                t.revision(release.revision),
                t.charts(entry.chartIds === null ? null : entry.chartIds.length),
              ],
        wrapEnd: true,
        end: html`${available ? nothing : html`<span class="badge" data-variant="destructive">${t.unavailable}</span>`}
        ${entriesForm(
          input,
          'flex items-center gap-1 max-sm:ms-auto',
          html`<input type="hidden" name="releaseId" value=${entry.releaseId} />
            ${movable ? html`${button('up', t.moveUp(title), index === 0)} ${button('down', t.moveDown(title), index === entries.length - 1)}` : nothing}
            <button
              class="btn"
              data-size="sm"
              data-variant="outline"
              name="op"
              value="remove"
              aria-label=${t.removeEntry(title)}
            >
              ${actionIcon('Trash2')} ${t.remove}
            </button>`,
        )}`,
      });
    }),
  )}`;
}

/** Which tracks the Package can list, by who can open it. */
const entryCondition = (t: PackageText, input: PackageEditInput) =>
  packageReleaseVisibilities(input.draft.visibility).includes('unlisted') ? t.anyListed : t.publicOnly;

function addRegisteredDialog(t: PackageText, input: PackageEditInput) {
  const { package: pkg, draft, locale } = input;
  const listed = new Set(draft.entries.map((entry) => entry.releaseId));
  const candidates = input.candidates.filter((release) => !listed.has(release.id));
  const allowed = packageReleaseVisibilities(draft.visibility);
  const add = html`<input type="hidden" name="op" value="add" />`;
  const submit = html`<button class="btn" data-variant="outline" type="submit">${actionIcon('Plus')} ${t.add}</button>`;
  return registrationDialog(locale, {
    id: 'add-registered-dialog',
    title: t.addRegistered,
    opener: { icon: 'Plus', label: t.addRegistered },
    closeLabel: pageText(locale).close,
    body: html`<div class="grid gap-5 text-sm">
      <p class="text-muted-foreground">${entryCondition(t, input)}</p>
      ${
        candidates.length === 0
          ? html`<div class="grid gap-1">
              <p class="font-medium">${t.addOwn}</p>
              <p class="text-muted-foreground">${t.noOwn}</p>
            </div>`
          : entriesForm(
              input,
              'grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2',
              html`${add}<label class="grid min-w-0 gap-1"
                  ><span class="font-medium">${t.addOwn}</span>
                  <select class="select w-full" name="ownReleaseId" required>
                    <option value="">${t.chooseTrack}</option>
                    ${candidates.map((release) => {
                      const usable = allowed.includes(release.visibility);
                      return html`<option value=${release.id} ?disabled=${!usable}>
                        ${release.title} — ${release.artist}${usable ? '' : t.notPublic}
                      </option>`;
                    })}
                  </select></label
                >
                ${submit}`,
            )
      }
      <div class="grid gap-2">
        ${entriesForm(
          input,
          'grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2',
          html`${add}<label class="grid min-w-0 gap-1"
              ><span class="font-medium">${t.addById}</span>
              <input
                class="input w-full"
                name="releaseId"
                maxlength="200"
                required
                autocomplete="off"
                placeholder=${t.searchHint}
                data-suggest-url=${`/packages/${pkg.id}/release-suggestions`}
                data-suggest-list="release-suggestions"
                data-suggest-empty=${t.noSuggestions}
            /></label>
            ${submit}`,
        )}
        <p class="text-muted-foreground text-xs">${t.permission}</p>
        <div class="h-40 overflow-y-auto rounded-md border p-1">
          <div class="peer not-data-open:sr-only" id="release-suggestions"></div>
          <p class="text-muted-foreground px-2 py-1.5 peer-data-open:hidden">${t.suggestionsHere}</p>
        </div>
      </div>
    </div>`,
  });
}

/** Uploading a BMS, which starts a registration under the Package's owner; a taken-down Package takes none. */
function uploadEntryDialog(t: PackageText, input: PackageEditInput) {
  const { package: pkg, locale } = input;
  if (pkg.state === 'yanked') {
    return html`<button class="btn" type="button" data-variant="outline" disabled aria-describedby="upload-closed">
        ${actionIcon('Upload')} ${t.uploadNew}
      </button>
      <p class="text-muted-foreground w-full text-sm" id="upload-closed">${t.uploadClosed}</p>`;
  }
  return uploadDialog(locale, {
    id: 'upload-entry-dialog',
    title: t.uploadNew,
    variant: 'outline',
    lead: `${t.uploadLead}${locale === 'ja' ? '' : ' '}${entryCondition(t, input)}`,
    target: {
      publisherId: pkg.owner.id,
      termsVersion: input.termsVersion,
      packageId: pkg.id,
      releaseVisibilities: packageReleaseVisibilities(input.draft.visibility),
      mayPublish: input.mayPublish,
    },
  });
}

/**
 * The registrations started from the Package, which the page polls while the Registry carries one on: each folder
 * of a bulk upload is scanned, then prepared and published in its turn, and leaves the list as an entry.
 */
function uploadsList(t: PackageText, input: PackageEditInput) {
  const { package: pkg, uploads } = input;
  const edit = `/packages/${pkg.id}/edit`;
  const names = pageText(input.locale);
  // The Registry moves these on by itself; an upload moves on only while its page sends the files.
  const carried = (upload: PackageDraftSummary) =>
    JOB_HELD_DRAFT_STATES.has(upload.state) || upload.publishing === true;
  return html`<div id="package-uploads">
    ${
      uploads.some(carried)
        ? html`<div
            hidden
            data-poll
            hx-get=${edit}
            hx-trigger=${`every ${DRAFT_POLL_SECONDS}s`}
            hx-target="#package-uploads"
            hx-select="#package-uploads"
            hx-swap=${IN_PLACE_SWAP}
          ></div>`
        : nothing
    }
    ${
      uploads.length === 0
        ? nothing
        : html`<div class="grid gap-1">
            <h3 class="text-sm font-medium">${t.uploadsInProgress}</h3>
            <ul class="grid gap-1 text-sm" data-package-uploads>
              ${uploads.map(
                (upload) =>
                  html`<li class="flex flex-wrap items-center gap-2">
                    ${entityLink('track', `/drafts/${upload.id}`, draftName(names, upload))}
                    <span class="badge" data-variant="secondary">${input.draftStates[upload.state]}</span>
                    ${
                      upload.state === 'UPLOADING' || carried(upload)
                        ? html`<span class=${WAITING_RING_CLASS} aria-hidden="true"></span>`
                        : nothing
                    }
                  </li>`,
              )}
            </ul>
          </div>`
    }
  </div>`;
}

/**
 * The draft's entries played in Be-Music Play's embed, in a dialog. The frame loads `/packages/:id/preview-embed` only
 * once the dialog shows it, and the script gives it back unloaded when the dialog closes (client/dialog.ts), so nothing
 * plays on and the next opening gets a fresh preview link.
 */
function previewDialog(t: PackageText, input: PackageEditInput, disabled: boolean) {
  const { package: pkg, draft, locale } = input;
  const id = 'preview-dialog';
  const close = pageText(locale).close;
  return html`<button
      class="btn"
      data-variant="outline"
      type="button"
      aria-haspopup="dialog"
      command="show-modal"
      commandfor=${id}
      data-dialog-open=${id}
      ?disabled=${disabled}
      aria-describedby=${disabled ? 'publish-blocked' : nothing}
    >
      ${actionIcon('Play')} ${t.preview}
    </button>
    ${
      disabled
        ? nothing
        : html`<dialog class="dialog" id=${id} aria-labelledby="preview-title">
            <div class="w-full max-w-4xl gap-3! overflow-y-auto max-sm:p-4!">
              <header class="flex-row! items-center justify-between gap-2">
                <h2 id="preview-title">${t.preview}</h2>
                <form method="dialog">
                  <button class="btn" data-variant="ghost" data-size="icon" aria-label=${close} title=${close}>
                    ${actionIcon('X')}
                  </button>
                </form>
              </header>
              <section class="grid min-h-0 gap-3 overflow-y-auto">
                <p class="text-muted-foreground text-sm">${t.previewLead}</p>
                ${playEmbedFrame(`/packages/${pkg.id}/preview-embed`, t.previewTitle(draft.title))}
              </section>
            </div>
          </dialog>`
    }`;
}

/** What is published, publishing the draft as the next revision, and who can open what is published. */
function publishSection(t: PackageText, input: PackageEditInput) {
  const { package: pkg, draft, mayPublish } = input;
  const published = pkg.state === 'published';
  const revision = pkg.currentEdition?.revision;
  const empty = draft.entries.length === 0;
  const blocked = [...(mayPublish ? [] : [t.publishRole]), ...(empty ? [t.publishEmpty] : [])];
  const action = `/packages/${pkg.id}/publish`;
  return card(
    'publish',
    t.publish,
    html`<div class="grid gap-1 text-sm">
        <p class="font-medium" role="status">
          ${pkg.state === 'yanked' ? t.takenDown : published && revision !== undefined ? t.published(revision) : t.publishedNever}
        </p>
        <p class="text-muted-foreground">${published ? t.publishNextLead : t.publishLead}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        ${previewDialog(t, input, empty)}
        <form
          method="post"
          action=${action}
          hx-post=${action}
          hx-target=${IN_PLACE_TARGET}
          hx-select=${IN_PLACE_TARGET}
          hx-swap=${IN_PLACE_SWAP}
        >
          <input type="hidden" name="generation" value=${String(draft.generation)} />
          <button
            class="btn"
            type="submit"
            ?disabled=${blocked.length > 0}
            aria-describedby=${blocked.length === 0 ? nothing : 'publish-blocked'}
          >
            ${actionIcon('Upload')} ${t.publishRevision((revision ?? 0) + 1)}
          </button>
        </form>
      </div>
      ${blocked.length === 0 ? nothing : html`<div class="text-muted-foreground grid gap-1 text-sm" id="publish-blocked">${blocked.map((reason) => html`<p>${reason}</p>`)}</div>`}
      ${
        published
          ? html`<fieldset class="min-w-0 border-t pt-4" ?disabled=${!mayPublish}>
              ${visibilityControl(
                `/packages/${pkg.id}/visibility`,
                {
                  label: t.visibility,
                  choices: t.visibilities,
                  note: t.visibilityNote.package,
                  submit: t.changeVisibility,
                },
                pkg.visibility,
              )}
            </fieldset>`
          : nothing
      }`,
  );
}

/**
 * Editing a Package, from what it holds to publishing it: its tracks, its details, its publication and, apart from
 * them, taking it down (section 3.4).
 */
export function packageEditBody(locale: Locale, input: PackageEditInput): PageContent {
  const t = packageText(locale);
  const { package: pkg, draft } = input;
  const crumbs: PageContent['crumbs'] = [
    { label: pageText(locale).drafts, href: STUDIO_TRACKS_PATH },
    {
      label: browseText(locale).mine.packages,
      href: `${STUDIO_PATH}/packages`,
      kind: 'package',
    },
    { label: draft.title, kind: 'package' },
  ];
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${draft.title}</h1>
      <p class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
        ${publisherLabel(pkg.owner, input.issuer)}
        <span class="badge" data-variant="secondary">${t.states[pkg.state]}</span>
        ${pkg.state === 'published' ? html`<a href=${`/packages/${pkg.slug}`}>${t.publicPage}</a>` : nothing}
      </p>
      ${notice(t, input.notice)}
    </div>
    ${entriesSection(t, input)}
    ${card(
      'details',
      t.details,
      html`<form
        class="grid gap-3"
        method="post"
        action=${`/packages/${pkg.id}/draft`}
        hx-post=${`/packages/${pkg.id}/draft`}
        hx-target=${IN_PLACE_TARGET}
        hx-select=${IN_PLACE_TARGET}
        hx-swap=${IN_PLACE_SWAP}
      >
        <input type="hidden" name="generation" value=${String(draft.generation)} />
        <label class="grid gap-1 text-sm"
          >${t.title} <input class="input" name="title" required maxlength="200" value=${draft.title}
        /></label>
        <label class="grid gap-1 text-sm"
          >${t.description}
          <textarea
            class="textarea"
            name="description"
            placeholder=${locale === 'ja' ? '収録曲や選曲のテーマなど' : 'Describe the tracks and how you chose them'}
            maxlength="2000"
          >
${draft.description}</textarea
          ><span class="text-muted-foreground text-xs"
            >${locale === 'ja' ? '2000文字まで' : 'Up to 2000 characters'}</span
          ></label
        >
        ${
          // What is published changes at once, where it is published.
          pkg.state === 'published'
            ? nothing
            : html`<label class="grid min-w-0 gap-1 text-sm"
                >${t.visibility}
                <select class="select w-fit max-w-full" name="visibility">
                  ${visibilityOptions(t, draft.visibility)}
                </select></label
              >`
        }
        <p><button class="btn" type="submit">${actionIcon('Save')} ${t.save}</button></p>
      </form>`,
    )}
    ${publishSection(t, input)}
    ${
      pkg.state !== 'yanked' && input.mayPublish
        ? card('transfer', transferText(locale).offerHeading, transferLink(locale, { package: pkg.id }))
        : nothing
    }
    ${
      pkg.state === 'published' && input.mayPublish
        ? card(
            'take-down',
            t.takeDown,
            html`<p class="text-muted-foreground text-sm">${t.takeDownLead}</p>
              ${takeDownControl(`/packages/${pkg.id}/take-down`, {
                ...t.takeDownDialog,
                warning: t.takeDownDialog.warning.package,
              })}`,
          )
        : nothing
    }`;
  return { crumbs, body };
}

/**
 * A Package's row in the author's own list: its owner (left out in `publisherId`'s own list), how many tracks it has,
 * its latest revision and last change, then who can reach it, or its state unless published; it opens the edit page.
 */
export function myPackageRow(
  locale: Locale,
  pkg: MyPackage,
  issuer: string | undefined,
  publisherId?: string,
  links: StudioLinks = AUTHOR_LINKS,
): TemplateResult {
  const t = packageText(locale);
  const published = pkg.state === 'published';
  return compactRow({
    title: wrappedTitle('package', pkg.title),
    wrapTitle: true,
    href: links.package(pkg.id),
    titleHint: pkg.title,
    details: [
      pkg.owner.id === publisherId ? null : publisherLabel(pkg.owner, issuer),
      browseText(locale).packageTracks(pkg.tracks),
      published && pkg.currentEdition !== null ? t.revision(pkg.currentEdition.revision) : null,
      updatedDetail(locale, pkg.updatedAt),
    ],
    end: published ? visibilityBadge(locale, pkg.visibility) : ownWorkState(locale, pkg),
  });
}
