import { artistAvatarURL } from '../browse/browse.ts';
import { publisherLabel } from './publisher-label.ts';
import { actionIcon } from './action-icon.ts';
import { ownWorkDetails, ownWorkState } from './studio-row.ts';
import { compactList, compactRow, numberedTitle } from './compact-list.ts';
import { createRegistrationDialog } from './create-registration-dialog.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { PackageDraftView, PackageView } from '../packages/packages.ts';
import type { ReleaseSummary } from '../packages/listing.ts';
import type { PackageDraftSummary } from '../drafts/list.ts';
import type { PublisherContext } from '../publishers/context.ts';
import { browseText } from './browse-text.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import { DRAFT_POLL_SECONDS, termsNote, uploadControls } from './draft-pages.ts';
import { JOB_HELD_DRAFT_STATES, packageReleaseVisibilities } from '../drafts/drafts.ts';
import { WAITING_RING_CLASS } from './waiting-status.ts';
import { entityLabel, entityLink } from './entity-icon.ts';
import { contextPublisherField, STUDIO_PATH, STUDIO_TRACKS_PATH, type PageContent } from './layout.ts';
import { packageText, type PackageText } from './package-text.ts';
import { playEmbedFrame } from './play-embed.ts';
import { takeDownControl } from './take-down.ts';
import { visibilityControl } from './visibility-control.ts';
import { pageText } from './text.ts';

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

const visibilityOptions = (t: PackageText, selected: string) =>
  (['public', 'unlisted', 'private'] as const).map(
    (visibility) =>
      html`<option value=${visibility} ?selected=${visibility === selected}>${t.visibilities[visibility]}</option>`,
  );

/** The Account's Packages and a form to start one (docs/registry-spec.md section 3.4). */
export function packagesBody(
  locale: Locale,
  input: { issuer?: string | undefined; context: PublisherContext | undefined; packages: PackageView[] },
): TemplateResult {
  const t = packageText(locale);
  return html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${browseText(locale).mine.packages}</h1>
      <p class="text-muted-foreground text-sm">${t.packagesLead}</p>
    </div>
    ${
      input.context === undefined
        ? nothing
        : createRegistrationDialog(locale, {
            id: 'new-package-dialog',
            title: t.newPackage,
            action: '/packages',
            fields: html`
              ${contextPublisherField(t.owner, 'ownerPublisherId', input.context, input.issuer)}
              <label class="grid gap-1 text-sm"
                >${t.slug}
                <input
                  class="input"
                  name="slug"
                  minlength="3"
                  maxlength="40"
                  pattern="[a-z0-9](?:-?[a-z0-9]){2,39}"
                  autocomplete="off"
                  aria-describedby="slug-hint"
              /></label>
              <p class="text-muted-foreground text-xs" id="slug-hint">${t.slugHint}</p>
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
      input.packages.length === 0
        ? html`<p class="text-muted-foreground">${t.none}</p>`
        : compactList(
            browseText(locale).mine.packages,
            input.packages.map((pkg) => myPackageRow(locale, pkg, input.issuer, input.context?.current.id)),
          )
    }`;
}

export interface PackageEditInput {
  issuer?: string | undefined;
  package: PackageView;
  draft: PackageDraftView;
  releases: Map<string, ReleaseSummary>;
  candidates: ReleaseSummary[];
  /** Registrations started from the Package and not yet published. */
  uploads: PackageDraftSummary[];
  locale: Locale;
  /** The terms an upload from this page agrees to. */
  termsVersion: string;
  /** The draft states, in the page's language. */
  draftStates: Record<PackageDraftSummary['state'], string>;
  notice?: 'saved' | 'stale';
}

export const releaseLabel = (release: ReleaseSummary | undefined, id: string) =>
  release === undefined ? id : `${release.title} — ${release.artist} (${release.publisherName}, r${release.revision})`;

export function releaseSuggestion(release: ReleaseSummary, issuer?: string) {
  return {
    id: release.id,
    label: releaseLabel(release, release.id),
    avatarURL: release.publisherKind === 'artist' ? artistAvatarURL(issuer, release.publisherSlug) : undefined,
  };
}

function entriesSection(t: PackageText, input: PackageEditInput) {
  const { package: pkg, draft } = input;
  const action = `/packages/${pkg.id}/entries`;
  const generation = html`<input type="hidden" name="generation" value=${String(draft.generation)} />`;
  const entryButton = (op: string, releaseId: string, label: string, disabled = false) =>
    html`<form
      method="post"
      action=${action}
      class="inline"
      hx-post=${action}
      hx-target=${IN_PLACE_TARGET}
      hx-select=${IN_PLACE_TARGET}
      hx-swap=${IN_PLACE_SWAP}
    >
      ${generation}<input type="hidden" name="releaseId" value=${releaseId} />
      <button class="btn" data-size="sm" data-variant="outline" name="op" value=${op} ?disabled=${disabled}>
        ${actionIcon(op === 'up' ? 'ArrowUp' : op === 'down' ? 'ArrowDown' : 'Trash2')} ${label}
      </button>
    </form>`;
  const listed = new Set(draft.entries.map((entry) => entry.releaseId));
  const candidates = input.candidates.filter((release) => !listed.has(release.id));
  return card(
    'entries',
    t.entries,
    html`<p class="text-muted-foreground text-sm">${t.entriesLead}</p>
      ${
        draft.entries.length < 2
          ? nothing
          : html`<form
              hidden
              data-package-move
              method="post"
              action=${action}
              hx-post=${action}
              hx-target=${IN_PLACE_TARGET}
              hx-select=${IN_PLACE_TARGET}
              hx-swap=${IN_PLACE_SWAP}
            >
              ${generation}<input type="hidden" name="op" value="move" /><input type="hidden" name="releaseId" /><input
                type="hidden"
                name="targetId"
              />
            </form>`
      }
      ${
        draft.entries.length === 0
          ? html`<p class="text-sm">${t.noEntries}</p>`
          : compactList(
              t.entries,
              draft.entries.map((entry, index) => {
                const release = input.releases.get(entry.releaseId);
                const available = release !== undefined && release.state === 'published' && !release.held;
                const title = releaseLabel(release, entry.releaseId);
                return compactRow({
                  title: numberedTitle(index + 1, release === undefined ? title : release.title),
                  titleHint: title,
                  details: [
                    release?.artist,
                    release
                      ? publisherLabel(
                          { kind: release.publisherKind, slug: release.publisherSlug, name: release.publisherName },
                          input.issuer,
                        )
                      : null,
                    release === undefined ? null : `r${release.revision}`,
                    t.charts(entry.chartIds === null ? null : entry.chartIds.length),
                  ],
                  end: available
                    ? nothing
                    : html`<span class="badge" data-variant="destructive">${t.unavailable}</span>`,
                  extra: html`<div class="flex flex-wrap gap-1">
                    ${draft.entries.length < 2 ? nothing : html`<span hidden data-drag-handle data-package-release=${entry.releaseId} data-tooltip=${t.drag} class="text-muted-foreground hover:bg-muted inline-flex size-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-md select-none active:cursor-grabbing">${actionIcon('GripVertical')}</span>`}
                    ${entryButton('up', entry.releaseId, t.up, index === 0)}
                    ${entryButton('down', entry.releaseId, t.down, index === draft.entries.length - 1)}
                    ${entryButton('remove', entry.releaseId, t.remove)}
                  </div>`,
                });
              }),
            )
      }
      <details class="grid gap-2 text-sm" data-add-registered>
        <summary class="cursor-pointer underline">${t.addRegistered}</summary>
        <p class="text-muted-foreground mt-2 text-sm">${t.addRegisteredLead}</p>
        <form
          class="mt-2 flex flex-wrap items-end gap-2"
          method="post"
          action=${action}
          hx-post=${action}
          hx-target=${IN_PLACE_TARGET}
          hx-select=${IN_PLACE_TARGET}
          hx-swap=${IN_PLACE_SWAP}
        >
          ${generation}<input type="hidden" name="op" value="add" />
          ${
            candidates.length === 0
              ? nothing
              : html`<label class="grid gap-1 text-sm"
                  >${t.addOwn}
                  <select class="select" name="ownReleaseId">
                    <option value=""></option>
                    ${candidates.map(
                      (release) => html`<option value=${release.id}>${releaseLabel(release, release.id)}</option>`,
                    )}
                  </select></label
                >`
          }
          <label class="grid gap-1 text-sm"
            >${t.addById}
            <input
              class="input w-72 max-w-full"
              name="releaseId"
              maxlength="200"
              autocomplete="off"
              data-suggest-url=${`/packages/${pkg.id}/release-suggestions`}
              data-suggest-list="release-suggestions"
              data-suggest-empty=${t.noSuggestions}
          /></label>
          <button class="btn" data-variant="outline" type="submit">${actionIcon('Plus')} ${t.add}</button>
        </form>
        <ul
          class="mt-2 grid gap-1 rounded-md border p-1 text-sm"
          id="release-suggestions"
          aria-live="polite"
          hidden
        ></ul>
      </details>`,
  );
}

/**
 * The Package's main way to gain an entry: uploading a BMS, which starts a registration under the Package's
 * owner, and the registrations started from it that are not published yet (section 3.4).
 */
function uploadsSection(t: PackageText, input: PackageEditInput) {
  const { package: pkg } = input;
  const page = pageText(input.locale);
  return card(
    'uploads',
    t.uploads,
    html`<p class="text-muted-foreground text-sm">${t.uploadsLead}</p>
      ${
        pkg.state === 'yanked'
          ? nothing
          : html`${uploadControls(page, {
              publisherId: pkg.owner.id,
              locale: input.locale,
              termsVersion: input.termsVersion,
              packageId: pkg.id,
              releaseVisibilities: packageReleaseVisibilities(input.draft.visibility),
            })}
            ${termsNote(page, page.termsNote)}`
      }
      <div data-bulk-progress hidden></div>
      ${uploadsList(t, input)}`,
  );
}

/**
 * The registrations started from the Package, which the page polls while the Registry carries one on: each folder
 * of a bulk upload is scanned, then prepared and published in its turn, and leaves the list as an entry.
 */
function uploadsList(t: PackageText, input: PackageEditInput) {
  const { package: pkg, uploads } = input;
  const edit = `/packages/${pkg.id}/edit`;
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
                    ${entityLink('track', `/drafts/${upload.id}`, upload.title ?? t.untitled)}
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

/** Editing a Package: its details, ordered entries, and publishing or taking it down (section 3.4). */
/**
 * The draft's entries played in Be-Music Play's embed. The frame loads `/packages/:id/preview-embed`, which hands
 * out a fresh preview link each time, so a page left open never frames one that has expired.
 */
function previewSection(t: PackageText, input: PackageEditInput) {
  const { package: pkg, draft } = input;
  if (draft.entries.length === 0) return nothing;
  return card(
    'preview',
    t.preview,
    html`<p class="text-muted-foreground text-sm">${t.previewLead}</p>
      ${playEmbedFrame(`/packages/${pkg.id}/preview-embed`, t.previewTitle(draft.title))}`,
  );
}

export function packageEditBody(locale: Locale, input: PackageEditInput): PageContent {
  const t = packageText(locale);
  const { package: pkg, draft } = input;
  const revision = pkg.currentEdition?.revision;
  const nextRevision = (revision ?? 0) + 1;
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
    ${uploadsSection(t, input)} ${entriesSection(t, input)} ${previewSection(t, input)}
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
        <label class="grid gap-1 text-sm"
          >${t.visibility}
          <select class="select" name="visibility">
            ${visibilityOptions(t, draft.visibility)}
          </select></label
        >
        <p><button class="btn" type="submit">${actionIcon('Save')} ${t.save}</button></p>
      </form>`,
    )}
    ${card(
      'publish',
      t.publish,
      html`<p class="text-sm" role="status">
          ${revision === undefined || pkg.state !== 'published' ? t.publishedNever : t.published(revision)}
        </p>
        <p class="text-muted-foreground text-sm">${t.publishLead(nextRevision)}</p>
        <div class="flex flex-wrap gap-2">
          <form
            method="post"
            action=${`/packages/${pkg.id}/publish`}
            hx-post=${`/packages/${pkg.id}/publish`}
            hx-target=${IN_PLACE_TARGET}
            hx-select=${IN_PLACE_TARGET}
            hx-swap=${IN_PLACE_SWAP}
          >
            <input type="hidden" name="generation" value=${String(draft.generation)} />
            <button class="btn" type="submit" ?disabled=${draft.entries.length === 0}>
              ${actionIcon('Upload')} ${t.publish}
            </button>
          </form>
        </div>
        ${
          pkg.state === 'published'
            ? visibilityControl(
                `/packages/${pkg.id}/visibility`,
                {
                  label: t.visibility,
                  choices: t.visibilities,
                  note: t.visibilityNote.package,
                  submit: t.changeVisibility,
                },
                pkg.visibility,
              )
            : nothing
        }
        ${
          pkg.state === 'published'
            ? takeDownControl(`/packages/${pkg.id}/take-down`, {
                ...t.takeDownDialog,
                warning: t.takeDownDialog.warning.package,
              })
            : nothing
        }`,
    )}`;
  return { crumbs, body };
}

/** The draft page's control over which other Packages may list a published Release (section 3.4). */
export function grantControl(locale: Locale, input: { draftId: string; releaseId: string; publicGranted: boolean }) {
  const t = packageText(locale);
  return html`<form
    class="grid gap-2"
    method="post"
    action=${`/drafts/${input.draftId}/package-grant`}
    hx-post=${`/drafts/${input.draftId}/package-grant`}
    hx-target=${IN_PLACE_TARGET}
    hx-select=${IN_PLACE_TARGET}
    hx-swap=${IN_PLACE_SWAP}
  >
    <input type="hidden" name="releaseId" value=${input.releaseId} />
    ${input.publicGranted ? html`<p class="text-sm">${t.grantedPublic}</p>` : nothing}
    <p>
      <button class="btn" data-variant="outline" name="allow" value=${input.publicGranted ? '0' : '1'} type="submit">
        ${actionIcon(input.publicGranted ? 'Lock' : 'Unlock')} ${input.publicGranted ? t.revokePublic : t.grantPublic}
      </button>
    </p>
  </form>`;
}

/**
 * A Package's row in the author's own list: its owner (left out in `publisherId`'s own list), visibility and last
 * change, then its state unless published; it opens the edit page.
 */
export function myPackageRow(
  locale: Locale,
  pkg: PackageView,
  issuer: string | undefined,
  publisherId?: string,
): TemplateResult {
  return compactRow({
    title: entityLabel('package', pkg.title),
    href: `/packages/${pkg.id}/edit`,
    titleHint: pkg.title,
    details: ownWorkDetails(locale, pkg, issuer, publisherId),
    end: ownWorkState(locale, pkg),
  });
}
