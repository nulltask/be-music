import { createRegistrationDialog } from './create-registration-dialog.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { CompilationDraftView, CompilationView } from '../compilations/compilations.ts';
import type { ReleaseSummary } from '../compilations/listing.ts';
import type { CompilationDraftSummary } from '../drafts/list.ts';
import type { PublisherContext } from '../publishers/context.ts';
import { browseText } from './browse-text.ts';
import { termsNote, uploadControls } from './draft-pages.ts';
import { entityLink } from './entity-icon.ts';
import { contextPublisherField, REGISTRATIONS_PATH, type PageContent } from './layout.ts';
import { compilationText, type CompilationText } from './compilation-text.ts';
import { playEmbedFrame } from './play-embed.ts';
import { takeDownControl } from './take-down.ts';
import { pageText } from './text.ts';

const card = (id: string, title: string, body: TemplateResult | typeof nothing) =>
  html`<section class="card" data-size="sm" aria-labelledby=${`${id}-heading`} id=${id}>
    <header><h2 id=${`${id}-heading`}>${title}</h2></header>
    <section class="grid gap-4">${body}</section>
  </section>`;

const notice = (t: CompilationText, value: 'saved' | 'stale' | undefined) =>
  value === undefined
    ? nothing
    : html`<p class=${value === 'stale' ? 'text-destructive text-sm' : 'text-sm'} role="status">
        ${value === 'stale' ? t.stale : t.saved}
      </p>`;

const visibilityOptions = (t: CompilationText, selected: string) =>
  (['public', 'unlisted'] as const).map(
    (visibility) =>
      html`<option value=${visibility} ?selected=${visibility === selected}>${t.visibilities[visibility]}</option>`,
  );

/** The Account's Compilations and a form to start one (docs/registry-spec.md section 3.4). */
export function compilationsBody(
  locale: Locale,
  input: { context: PublisherContext | undefined; compilations: CompilationView[] },
): TemplateResult {
  const t = compilationText(locale);
  return html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${browseText(locale).mine.compilations}</h1>
      <p class="text-muted-foreground text-sm">${t.compilationsLead}</p>
    </div>
    ${
      input.context === undefined
        ? nothing
        : createRegistrationDialog(locale, {
            id: 'new-compilation-dialog',
            title: t.newCompilation,
            action: '/compilations',
            fields: html`
              ${contextPublisherField(t.owner, 'ownerPublisherId', input.context)}
              <label class="grid gap-1 text-sm"
                >${t.slug}
                <input
                  class="input"
                  name="slug"
                  required
                  minlength="3"
                  maxlength="40"
                  pattern="[a-z0-9](?:-?[a-z0-9]){2,39}"
                  autocomplete="off"
              /></label>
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
      input.compilations.length === 0
        ? html`<p class="text-muted-foreground">${t.none}</p>`
        : html`<div class="table-container">
            <table class="table">
              <thead>
                <tr>
                  <th>${t.title}</th>
                  <th>${t.owner}</th>
                  <th>${t.visibility}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${input.compilations.map(
                  (compilation) =>
                    html`<tr>
                      <td><a href=${`/compilations/${compilation.id}/edit`}>${compilation.title}</a></td>
                      <td>${compilation.owner.name}</td>
                      <td>${t.visibilities[compilation.visibility]}</td>
                      <td><span class="badge" data-variant="secondary">${t.states[compilation.state]}</span></td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </div>`
    }`;
}

export interface CompilationEditInput {
  compilation: CompilationView;
  draft: CompilationDraftView;
  releases: Map<string, ReleaseSummary>;
  candidates: ReleaseSummary[];
  /** Registrations started from the Compilation and not yet published. */
  uploads: CompilationDraftSummary[];
  locale: Locale;
  /** The terms an upload from this page agrees to. */
  termsVersion: string;
  /** The draft states, in the page's language. */
  draftStates: Record<CompilationDraftSummary['state'], string>;
  notice?: 'saved' | 'stale';
}

export const releaseLabel = (release: ReleaseSummary | undefined, id: string) =>
  release === undefined ? id : `${release.title} — ${release.artist} (${release.publisherName}, r${release.revision})`;

function entriesSection(t: CompilationText, input: CompilationEditInput) {
  const { compilation, draft } = input;
  const action = `/compilations/${compilation.id}/entries`;
  const generation = html`<input type="hidden" name="generation" value=${String(draft.generation)} />`;
  const entryButton = (op: string, releaseId: string, label: string, disabled = false) =>
    html`<form method="post" action=${action} class="inline">
      ${generation}<input type="hidden" name="releaseId" value=${releaseId} />
      <button class="btn" data-size="sm" data-variant="outline" name="op" value=${op} ?disabled=${disabled}>
        ${label}
      </button>
    </form>`;
  const listed = new Set(draft.entries.map((entry) => entry.releaseId));
  const candidates = input.candidates.filter((release) => !listed.has(release.id));
  return card(
    'entries',
    t.entries,
    html`<p class="text-muted-foreground text-sm">${t.entriesLead}</p>
      ${
        draft.entries.length === 0
          ? html`<p class="text-sm">${t.noEntries}</p>`
          : html`<div class="table-container">
              <table class="table">
                <thead>
                  <tr>
                    <th>${t.position}</th>
                    <th>${t.release}</th>
                    <th></th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${draft.entries.map((entry, index) => {
                    const release = input.releases.get(entry.releaseId);
                    const available = release !== undefined && release.state === 'published' && !release.held;
                    return html`<tr>
                      <td>${index + 1}</td>
                      <td>
                        ${releaseLabel(release, entry.releaseId)}
                        ${available ? nothing : html`<span class="badge" data-variant="destructive">${t.unavailable}</span>`}
                      </td>
                      <td class="text-sm">${t.charts(entry.chartIds === null ? null : entry.chartIds.length)}</td>
                      <td class="flex flex-wrap gap-1">
                        ${entryButton('up', entry.releaseId, t.up, index === 0)}
                        ${entryButton('down', entry.releaseId, t.down, index === draft.entries.length - 1)}
                        ${entryButton('remove', entry.releaseId, t.remove)}
                      </td>
                    </tr>`;
                  })}
                </tbody>
              </table>
            </div>`
      }
      <details class="grid gap-2 text-sm" data-add-registered>
        <summary class="cursor-pointer underline">${t.addRegistered}</summary>
        <p class="text-muted-foreground mt-2 text-sm">${t.addRegisteredLead}</p>
        <form class="mt-2 flex flex-wrap items-end gap-2" method="post" action=${action}>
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
              data-suggest-url=${`/compilations/${compilation.id}/release-suggestions`}
              data-suggest-list="release-suggestions"
              data-suggest-empty=${t.noSuggestions}
          /></label>
          <button class="btn" data-variant="outline" type="submit">${t.add}</button>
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
 * The Compilation's main way to gain an entry: uploading a BMS, which starts a registration under the Compilation's
 * owner, and the registrations started from it that are not published yet (section 3.4).
 */
function uploadsSection(t: CompilationText, input: CompilationEditInput) {
  const { compilation } = input;
  const page = pageText(input.locale);
  return card(
    'uploads',
    t.uploads,
    html`<p class="text-muted-foreground text-sm">${t.uploadsLead}</p>
      ${
        compilation.state === 'yanked'
          ? nothing
          : html`${uploadControls(page, {
              publisherId: compilation.owner.id,
              termsVersion: input.termsVersion,
              compilationId: compilation.id,
            })}
            ${termsNote(page, page.termsNote)}`
      }
      ${
        input.uploads.length === 0
          ? nothing
          : html`<div class="grid gap-1">
              <h3 class="text-sm font-medium">${t.uploadsInProgress}</h3>
              <ul class="grid gap-1 text-sm" data-compilation-uploads>
                ${input.uploads.map(
                  (upload) =>
                    html`<li class="flex flex-wrap items-center gap-2">
                      ${entityLink('track', `/drafts/${upload.id}`, upload.title ?? t.untitled)}
                      <span class="badge" data-variant="secondary">${input.draftStates[upload.state]}</span>
                    </li>`,
                )}
              </ul>
            </div>`
      }`,
  );
}

/** Editing a Compilation: its details, ordered entries, and publishing or taking it down (section 3.4). */
/**
 * The draft's entries played in Be-Music Play's embed. The frame loads `/compilations/:id/preview-embed`, which hands
 * out a fresh preview link each time, so a page left open never frames one that has expired.
 */
function previewSection(t: CompilationText, input: CompilationEditInput) {
  const { compilation, draft } = input;
  if (draft.entries.length === 0) return nothing;
  return card(
    'preview',
    t.preview,
    html`<p class="text-muted-foreground text-sm">${t.previewLead}</p>
      ${playEmbedFrame(`/compilations/${compilation.id}/preview-embed`, t.previewTitle(draft.title))}`,
  );
}

export function compilationEditBody(locale: Locale, input: CompilationEditInput): PageContent {
  const t = compilationText(locale);
  const { compilation, draft } = input;
  const revision = compilation.currentEdition?.revision;
  const nextRevision = (revision ?? 0) + 1;
  const crumbs: PageContent['crumbs'] = [
    { label: pageText(locale).drafts, href: REGISTRATIONS_PATH },
    {
      label: browseText(locale).mine.compilations,
      href: `${REGISTRATIONS_PATH}/compilations`,
      kind: 'compilation',
    },
    { label: draft.title, kind: 'compilation' },
  ];
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${draft.title}</h1>
      <p class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
        ${compilation.owner.name}
        <span class="badge" data-variant="secondary">${t.states[compilation.state]}</span>
        ${
          compilation.state === 'published'
            ? html`<a href=${`/compilations/${compilation.slug}`}>${t.publicPage}</a>`
            : nothing
        }
      </p>
      ${notice(t, input.notice)}
    </div>
    ${uploadsSection(t, input)} ${entriesSection(t, input)} ${previewSection(t, input)}
    ${card(
      'details',
      t.details,
      html`<form class="grid gap-3" method="post" action=${`/compilations/${compilation.id}/draft`}>
        <input type="hidden" name="generation" value=${String(draft.generation)} />
        <label class="grid gap-1 text-sm"
          >${t.title} <input class="input" name="title" required maxlength="200" value=${draft.title}
        /></label>
        <label class="grid gap-1 text-sm"
          >${t.description}
          <textarea class="textarea" name="description" maxlength="2000">${draft.description}</textarea>
        </label>
        <label class="grid gap-1 text-sm"
          >${t.visibility}
          <select class="select" name="visibility">
            ${visibilityOptions(t, draft.visibility)}
          </select></label
        >
        <p><button class="btn" type="submit">${t.save}</button></p>
      </form>`,
    )}
    ${card(
      'publish',
      t.publish,
      html`<p class="text-sm" role="status">
          ${revision === undefined || compilation.state !== 'published' ? t.publishedNever : t.published(revision)}
        </p>
        <p class="text-muted-foreground text-sm">${t.publishLead(nextRevision)}</p>
        <div class="flex flex-wrap gap-2">
          <form method="post" action=${`/compilations/${compilation.id}/publish`}>
            <input type="hidden" name="generation" value=${String(draft.generation)} />
            <button class="btn" type="submit" ?disabled=${draft.entries.length === 0}>${t.publish}</button>
          </form>
        </div>
        ${
          compilation.state === 'published'
            ? takeDownControl(`/compilations/${compilation.id}/take-down`, {
                ...t.takeDownDialog,
                warning: t.takeDownDialog.warning.compilation,
              })
            : nothing
        }`,
    )}`;
  return { crumbs, body };
}

/** The draft page's control over which other Compilations may list a published Release (section 3.4). */
export function grantControl(locale: Locale, input: { draftId: string; releaseId: string; publicGranted: boolean }) {
  const t = compilationText(locale);
  return html`<form class="grid gap-2" method="post" action=${`/drafts/${input.draftId}/compilation-grant`}>
    <input type="hidden" name="releaseId" value=${input.releaseId} />
    ${input.publicGranted ? html`<p class="text-sm">${t.grantedPublic}</p>` : nothing}
    <p>
      <button class="btn" data-variant="outline" name="allow" value=${input.publicGranted ? '0' : '1'} type="submit">
        ${input.publicGranted ? t.revokePublic : t.grantPublic}
      </button>
    </p>
  </form>`;
}
