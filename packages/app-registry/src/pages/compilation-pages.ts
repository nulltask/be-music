import type { CatalogEntry } from '@be-music/registry-schema';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { CompilationDraftView, CompilationView } from '../compilations/compilations.ts';
import type { ReleaseSummary } from '../compilations/listing.ts';
import type { CompilationDraftSummary } from '../drafts/list.ts';
import type { MyPublishers } from '../publishers/organizations.ts';
import { compilationText, type CompilationText } from './compilation-text.ts';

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
  input: { publishers: MyPublishers; compilations: CompilationView[] },
): TemplateResult {
  const t = compilationText(locale);
  const owners = [
    ...(input.publishers.artist === null ? [] : [input.publishers.artist]),
    ...input.publishers.organizations,
  ];
  return html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${t.compilations}</h1>
      <p class="text-muted-foreground text-sm">${t.compilationsLead}</p>
    </div>
    ${card(
      'new-compilation',
      t.newCompilation,
      html`<form class="flex flex-wrap items-end gap-2" method="post" action="/compilations">
        <label class="grid gap-1 text-sm"
          >${t.owner}
          <select class="select" name="ownerPublisherId" required>
            ${owners.map((publisher) => html`<option value=${publisher.id}>${publisher.displayName}</option>`)}
          </select></label
        >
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
        <button class="btn" type="submit">${t.create}</button>
      </form>`,
    )}
    ${
      input.compilations.length === 0
        ? html`<p class="text-muted-foreground">${t.none}</p>`
        : html`<table class="table">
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
          </table>`
    }`;
}

export interface CompilationEditInput {
  compilation: CompilationView;
  draft: CompilationDraftView;
  releases: Map<string, ReleaseSummary>;
  candidates: ReleaseSummary[];
  /** Registrations started from the Compilation and not yet published. */
  uploads: CompilationDraftSummary[];
  /** The draft states, in the page's language. */
  draftStates: Record<CompilationDraftSummary['state'], string>;
  notice?: 'saved' | 'stale';
}

const releaseLabel = (release: ReleaseSummary | undefined, id: string) =>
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
          : html`<table class="table">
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
            </table>`
      }
      <form class="flex flex-wrap items-end gap-2" method="post" action=${action}>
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
          >${t.addById} <input class="input" name="releaseId" maxlength="36" autocomplete="off"
        /></label>
        <button class="btn" type="submit">${t.add}</button>
      </form>`,
  );
}

/** Registering a BMS for the Compilation, and the registrations started from it (section 3.4). */
function uploadsSection(t: CompilationText, input: CompilationEditInput) {
  const { compilation } = input;
  return card(
    'uploads',
    t.uploads,
    html`<p class="text-muted-foreground text-sm">${t.uploadsLead}</p>
      ${
        input.uploads.length === 0
          ? html`<p class="text-sm">${t.noUploads}</p>`
          : html`<ul class="grid gap-1 text-sm">
              ${input.uploads.map(
                (upload) =>
                  html`<li class="flex flex-wrap items-center gap-2">
                    <a href=${`/drafts/${upload.id}`}>${upload.title ?? t.untitled}</a>
                    <span class="badge" data-variant="secondary">${input.draftStates[upload.state]}</span>
                  </li>`,
              )}
            </ul>`
      }
      ${
        compilation.state === 'yanked'
          ? nothing
          : html`<form
              class="flex flex-wrap items-end gap-2"
              method="post"
              action=${`/compilations/${compilation.id}/drafts`}
            >
              <label class="grid gap-1 text-sm"
                >${t.trackTitle} <input class="input" name="title" maxlength="200" autocomplete="off"
              /></label>
              <button class="btn" type="submit">${t.startUpload}</button>
            </form>`
      }`,
  );
}

/** Editing a Compilation: its details, ordered entries, and publishing or taking it down (section 3.4). */
export function compilationEditBody(locale: Locale, input: CompilationEditInput): TemplateResult {
  const t = compilationText(locale);
  const { compilation, draft } = input;
  const revision = compilation.currentEdition?.revision;
  const nextRevision = (revision ?? 0) + 1;
  return html`<div class="grid gap-2">
      <p class="text-sm"><a href="/compilations">← ${t.back}</a></p>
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
    ${entriesSection(t, input)} ${uploadsSection(t, input)}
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
          ${
            compilation.state === 'published'
              ? html`<form method="post" action=${`/compilations/${compilation.id}/take-down`}>
                  <button class="btn" data-variant="destructive" type="submit">${t.takeDown}</button>
                </form>`
              : nothing
          }
        </div>`,
    )}`;
}

/** The subject of a public page: what it is, its name, and where players follow it. */
export interface PublicPageInput {
  kind: 'artist' | 'organization' | 'compilation' | 'track';
  id: string;
  name: string;
  description?: string;
  /** The Compilation's latest Edition, shown beside its name. */
  edition?: number;
  /** `https://play…/library/add?type=…&id=…` (section 3.5). */
  followURL: string;
  catalogURL: string;
  bemuseURL?: string;
  entries: CatalogEntry[];
}

/**
 * A public page of an Artist, Organization, Compilation or Track (section 3.5): what it publishes now, and a link
 * that adds it to Be-Music Play. The link only opens the player's confirmation; it subscribes nothing by itself.
 */
export function publicBody(locale: Locale, input: PublicPageInput): TemplateResult {
  const t = compilationText(locale);
  const compilation = input.kind === 'compilation';
  return html`<div class="grid gap-2">
      <p class="text-muted-foreground text-sm">
        ${t[input.kind]} ${input.edition === undefined ? nothing : html`· ${t.edition(input.edition)}`}
      </p>
      <h1 class="text-2xl font-semibold tracking-tight">${input.name}</h1>
      ${input.description ? html`<p class="whitespace-pre-wrap">${input.description}</p>` : nothing}
      <p class="flex flex-wrap items-center gap-3">
        <a class="btn no-underline" href=${input.followURL}>${t.follow}</a>
        <a class="text-sm" href=${input.catalogURL}>${t.catalog}</a>
        ${input.bemuseURL === undefined ? nothing : html`<a class="text-sm" href=${input.bemuseURL}>${t.bemuse}</a>`}
      </p>
      <p class="text-muted-foreground text-sm">${t.followLead}</p>
    </div>
    ${
      input.entries.length === 0
        ? html`<p class="text-muted-foreground">${t.nothingListed}</p>`
        : html`<table class="table">
            <thead>
              <tr>
                ${compilation ? html`<th>${t.position}</th>` : nothing}
                <th>${t.title}</th>
                <th>${t.trackArtist}</th>
                <th>${t.publisher}</th>
              </tr>
            </thead>
            <tbody>
              ${input.entries.map(
                (entry) =>
                  html`<tr>
                    ${compilation ? html`<td>${(entry.position ?? 0) + 1}</td>` : nothing}
                    <td><a href=${`/tracks/${entry.trackId}`}>${entry.title}</a></td>
                    <td>${entry.artist}</td>
                    <td>${entry.publisher.name}</td>
                  </tr>`,
              )}
            </tbody>
          </table>`
    }`;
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
