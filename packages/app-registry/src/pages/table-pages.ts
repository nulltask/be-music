import { publisherLabel } from './publisher-label.ts';
import { actionIcon } from './action-icon.ts';
import { AUTHOR_LINKS, ownWorkDetails, ownWorkState, type StudioLinks } from './studio-row.ts';
import { compactList, compactRow } from './compact-list.ts';
import { createRegistrationDialog } from './create-registration-dialog.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { ChartLinks } from '../browse/chart-links.ts';
import type { PublisherContext } from '../publishers/context.ts';
import { orderedLevels, tableTSV, type StoredTableEntry } from '../tables/format.ts';
import type { TableDraftView, TableRevisionSummary, TableView } from '../tables/tables.ts';
import { publisherPath } from '../browse/browse.ts';
import { pageText } from './text.ts';
import { publisherAnchor } from './browse-pages.ts';
import { browseText } from './browse-text.ts';
import { entityLabel } from './entity-icon.ts';
import { tableCard } from './link-cards.ts';
import { previewFacts, type PublicPageMeta } from './link-preview.ts';
import { contextPublisherField, STUDIO_PATH, STUDIO_TRACKS_PATH, type PageContent } from './layout.ts';
import { packageText } from './package-text.ts';
import { allTakenDown, takenDownLink } from './taken-down.ts';
import { takeDownControl } from './take-down.ts';
import { visibilityControl } from './visibility-control.ts';
import { tableText } from './table-text.ts';

const card = (id: string, title: string, body: TemplateResult | typeof nothing) =>
  html`<section class="card" data-size="sm" aria-labelledby=${`${id}-heading`} id=${id}>
    <header><h2 id=${`${id}-heading`}>${title}</h2></header>
    <section class="grid gap-4">${body}</section>
  </section>`;

const visibilityOptions = (locale: Locale, selected: string) =>
  (['public', 'unlisted', 'private'] as const).map(
    (visibility) =>
      html`<option value=${visibility} ?selected=${visibility === selected}>
        ${packageText(locale).visibilities[visibility]}
      </option>`,
  );

/** The Account's difficulty tables and a form to start one (docs/registry-spec.md section 3.7). */
export function tablesBody(
  locale: Locale,
  input: {
    issuer?: string | undefined;
    context: PublisherContext | undefined;
    list: { tables: TableView[]; takenDown: number };
    /** Whether those that were taken down are listed, too. */
    takenDown?: boolean;
  },
): TemplateResult {
  const t = tableText(locale);
  const shared = packageText(locale);
  return html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${browseText(locale).mine.tables}</h1>
      <p class="text-muted-foreground text-sm">${t.tablesLead}</p>
    </div>
    ${
      input.context === undefined
        ? nothing
        : createRegistrationDialog(locale, {
            id: 'new-table-dialog',
            title: t.newTable,
            action: '/tables',
            fields: html`
              ${contextPublisherField(shared.owner, 'ownerPublisherId', input.context, input.issuer)}
              <label class="grid gap-1 text-sm"
                >${t.name} <input class="input" name="name" required maxlength="200" autocomplete="off"
              /></label>
              <label class="grid gap-1 text-sm"
                >${t.symbol} <input class="input w-20" name="symbol" required maxlength="8" autocomplete="off"
              /></label>
            `,
          })
    }
    ${
      input.list.tables.length === 0
        ? input.list.takenDown > 0
          ? allTakenDown(locale, 'tables')
          : html`<p class="text-muted-foreground">${t.none}</p>`
        : compactList(
            browseText(locale).mine.tables,
            input.list.tables.map((table) => myTableRow(locale, table, input.issuer, input.context?.current.id)),
          )
    }
    ${takenDownLink(locale, 'tables', { count: input.list.takenDown, shown: input.takenDown })}`;
}

export interface TableEditInput {
  issuer?: string | undefined;
  table: TableView;
  draft: TableDraftView;
  revisions: TableRevisionSummary[];
  notice?: 'saved' | 'stale';
  issues?: readonly string[];
}

/** Editing a difficulty table: its details, charts, publishing, revisions and taking it down (section 3.7). */
export function tableEditBody(locale: Locale, input: TableEditInput): PageContent {
  const t = tableText(locale);
  const shared = packageText(locale);
  const { table, draft } = input;
  const revision = table.currentRevision?.revision;
  const generation = html`<input type="hidden" name="generation" value=${String(draft.generation)} />`;
  const crumbs: PageContent['crumbs'] = [
    { label: pageText(locale).drafts, href: STUDIO_TRACKS_PATH },
    { label: browseText(locale).mine.tables, href: `${STUDIO_PATH}/tables`, kind: 'table' },
    { label: `${draft.symbol} ${draft.name}`, kind: 'table' },
  ];
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${draft.symbol} ${draft.name}</h1>
      <p class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
        ${publisherLabel(table.owner, input.issuer)}
        <span class="badge" data-variant="secondary">${shared.states[table.state]}</span>
        ${table.tableURL === null ? nothing : html`<a href=${table.tableURL}>${t.tableURL}</a>`}
      </p>
      ${
        input.notice === undefined
          ? nothing
          : html`<p class=${input.notice === 'stale' ? 'text-destructive text-sm' : 'text-sm'} role="status">
              ${input.notice === 'stale' ? shared.stale : shared.saved}
            </p>`
      }
      ${
        input.issues === undefined || input.issues.length === 0
          ? nothing
          : html`<div class="alert" data-variant="destructive" role="alert">
              <h2>${t.issues}</h2>
              <section>
                <ul>
                  ${input.issues.map((issue) => html`<li>${issue}</li>`)}
                </ul>
              </section>
            </div>`
      }
    </div>
    ${card(
      'details',
      shared.details,
      html`<form class="grid gap-3" method="post" action=${`/tables/${table.id}/draft`}>
        ${generation}
        <div class="flex flex-wrap gap-3">
          <label class="grid gap-1 text-sm"
            >${t.name} <input class="input" name="name" required maxlength="200" value=${draft.name}
          /></label>
          <label class="grid gap-1 text-sm"
            >${t.symbol} <input class="input w-20" name="symbol" required maxlength="8" value=${draft.symbol}
          /></label>
          <label class="grid gap-1 text-sm"
            >${shared.visibility}
            <select class="select" name="visibility">
              ${visibilityOptions(locale, draft.visibility)}
            </select></label
          >
        </div>
        <label class="grid gap-1 text-sm"
          >${t.levelOrder} <input class="input" name="levelOrder" value=${draft.levelOrder.join(' ')} />
          <span class="text-muted-foreground">${t.levelOrderLead}</span>
        </label>
        <div data-editor="courseIds" data-title=${t.courseIds} data-base=${`/tables/${table.id}`}></div>
        <label class="grid gap-1 text-sm"
          >${t.courseIds}
          <textarea class="textarea font-mono" name="courseIds" rows="2">${draft.courseIds.join('\n')}</textarea>
          <span class="text-muted-foreground">${t.courseIdsLead}</span>
        </label>
        <div data-editor="entries" data-title=${t.entries} data-base=${`/tables/${table.id}`}></div>
        <label class="grid gap-1 text-sm"
          >${t.entries}
          <textarea class="textarea font-mono text-xs" name="entries" rows="12" wrap="off">
${tableTSV(draft.entries)}</textarea>
          <span class="text-muted-foreground">${t.entriesLead}</span>
        </label>
        <p><button class="btn" type="submit">${actionIcon('Save')} ${shared.save}</button></p>
      </form>`,
    )}
    ${card(
      'add-release',
      t.addRelease,
      html`<p class="text-muted-foreground text-sm">${t.addReleaseLead}</p>
        <form class="flex flex-wrap items-end gap-2" method="post" action=${`/tables/${table.id}/release`}>
          ${generation}
          <label class="grid gap-1 text-sm"
            >${t.releaseId}
            <input
              class="input"
              name="releaseId"
              pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"
              data-suggest-url=${`/tables/${table.id}/release-suggestions`}
              data-suggest-list="release-suggestions"
              data-suggest-empty=${shared.noSuggestions}
              placeholder=${locale === 'ja' ? '曲名・アーティスト名・ID' : 'Title, artist or ID'}
              required
              maxlength="200"
              autocomplete="off"
          /></label>
          <label class="grid gap-1 text-sm"
            >${t.level} <input class="input w-20" name="level" required maxlength="16" autocomplete="off"
          /></label>
          <button class="btn" type="submit">${actionIcon('Plus')} ${shared.add}</button>
        </form>
        <div class="not-data-open:sr-only rounded-md border p-1 text-sm" id="release-suggestions"></div>`,
    )}
    ${card(
      'add-files',
      t.addFiles,
      html`<p class="text-muted-foreground text-sm">${t.addFilesLead}</p>
        <form
          class="flex flex-wrap items-end gap-2"
          method="post"
          enctype="multipart/form-data"
          action=${`/tables/${table.id}/chart-files`}
        >
          ${generation}
          <input
            class="input"
            type="file"
            name="files"
            multiple
            required
            accept=".bms,.bme,.bml,.pms,.mbm,.bmc,.bmd,.bmson"
          />
          <label class="grid gap-1 text-sm"
            >${t.level} <input class="input w-20" name="level" required maxlength="16" autocomplete="off"
          /></label>
          <button class="btn" type="submit">${actionIcon('Plus')} ${shared.add}</button>
        </form>`,
    )}
    ${card(
      'publish',
      shared.publish,
      html`<p class="text-sm" role="status">
          ${revision === undefined || table.state !== 'published' ? shared.publishedNever : t.published(revision)}
        </p>
        <p class="text-muted-foreground text-sm">${t.publishLead((revision ?? 0) + 1)}</p>
        <div class="flex flex-wrap gap-2">
          <form method="post" action=${`/tables/${table.id}/publish`}>
            ${generation}
            <button class="btn" type="submit" ?disabled=${draft.entries.length === 0}>
              ${actionIcon('Upload')} ${shared.publish}
            </button>
          </form>
        </div>
        ${
          table.state === 'published'
            ? visibilityControl(
                `/tables/${table.id}/visibility`,
                {
                  label: shared.visibility,
                  choices: shared.visibilities,
                  note: shared.visibilityNote.table,
                  submit: shared.changeVisibility,
                },
                table.visibility,
              )
            : nothing
        }
        ${
          table.state === 'published'
            ? takeDownControl(`/tables/${table.id}/take-down`, {
                ...shared.takeDownDialog,
                warning: shared.takeDownDialog.warning.table,
              })
            : nothing
        }
        ${
          input.revisions.length === 0
            ? nothing
            : compactList(
                t.revisions,
                input.revisions.map((item) =>
                  compactRow({
                    title: t.revision(item.revision),
                    href: `/v0/tables/${table.id}/revisions/${item.revision}/data.json`,
                    details: [t.charts(item.entries), item.publishedAt.slice(0, 10)],
                  }),
                ),
              )
        }`,
    )}`;
  return { crumbs, body };
}

/** What a table's pages tell link previews, and search engines where `listed`: both name the page for readers. */
export const tableMeta = (
  locale: Locale,
  { table, entries }: { table: TableView; entries: readonly unknown[] },
  listed: boolean,
): Omit<PublicPageMeta, 'origin'> => ({
  path: `/difficulty-tables/${table.slug}`,
  description: previewFacts([
    browseText(locale).nav.tables,
    tableText(locale).charts(entries.length),
    table.owner.name,
  ]),
  listed,
  card: tableCard(table, entries.length)(locale),
});

/**
 * The page at a table's URL (section 3.7): what people see, and the `<meta name="bmstable">` the tools read. The
 * charts are grouped by level, in the table's order.
 */
export function tablePublicBody(
  locale: Locale,
  input: {
    issuer?: string | undefined;
    table: TableView;
    levelOrder: readonly string[];
    entries: readonly Omit<StoredTableEntry, 'releaseId'>[];
    /** `https://play…/library/add?type=table&id=…` (section 3.7). */
    addURL: string;
    /** The charts the Registry hosts, for the readers' page: their tracks' pages and a way to try them. */
    chartLinks?: ChartLinks;
  },
): PageContent {
  const t = tableText(locale);
  const { table } = input;
  const levels = orderedLevels(input.levelOrder, input.entries);
  const byLevel = new Map<string, StoredTableEntry[]>(levels.map((level) => [level, []]));
  for (const entry of input.entries) byLevel.get(entry.level)?.push(entry);
  const crumbs: PageContent['crumbs'] =
    input.chartLinks === undefined
      ? []
      : [
          { label: browseText(locale).nav.tables, href: '/difficulty-tables', kind: 'table' },
          {
            label: table.owner.name,
            artistSlug: table.owner.slug,
            href: publisherPath(table.owner),
            kind: table.owner.kind,
          },
          { label: `${table.symbol} ${table.name}`, kind: 'table' },
        ];
  const body = html`<div class="grid gap-2">
      ${input.chartLinks === undefined ? html`<p class="text-muted-foreground text-sm">${t.tables}</p>` : nothing}
      <h1 class="text-2xl font-semibold tracking-tight">
        ${entityLabel('table', html`${table.symbol} ${table.name}`)}
      </h1>
      <p class="text-muted-foreground text-sm">
        ${input.chartLinks === undefined ? table.owner.name : publisherAnchor(table.owner, input.issuer)} ·
        ${t.charts(input.entries.length)}
      </p>
      <p class="text-sm">${t.tableURL}: <code class="break-all">${table.tableURL}</code></p>
      <p class="text-muted-foreground text-sm">${t.addLead}</p>
      <p>
        <a class="btn" data-variant="outline" href=${input.addURL} data-library="add"
          >${actionIcon('Plus')} ${browseText(locale).addTable}</a
        >
      </p>
    </div>
    ${levels.map((level) => {
      const charts = byLevel.get(level) ?? [];
      return html`<section class="grid gap-2" aria-label=${`${table.symbol}${level}`}>
        <h2 class="text-lg font-semibold">${table.symbol}${level}</h2>
        ${compactList(
          `${table.symbol}${level}`,
          charts.map((entry) => {
            const link = input.chartLinks?.of(entry, `table:${table.id}:${level}`);
            const title = entry.title ?? link?.trackTitle ?? entry.md5;
            return compactRow({
              title: link === undefined ? title : entityLabel('track', title),
              href: link?.href,
              titleHint: title,
              details: [entry.artist, entry.comment],
              end:
                entry.url === undefined && entry.url_diff === undefined && link === undefined
                  ? nothing
                  : html`<div class="flex max-w-28 flex-wrap justify-end gap-x-2 gap-y-1 sm:max-w-none">
                      ${entry.url === undefined ? nothing : html`<a href=${entry.url} rel="nofollow ugc">${t.source}</a>`}
                      ${entry.url_diff === undefined ? nothing : html`<a href=${entry.url_diff} rel="nofollow ugc">${t.addOn}</a>`}
                      ${link?.tryURL === undefined ? nothing : html`<a href=${link.tryURL} data-try>${browseText(locale).try}</a>`}
                    </div>`,
            });
          }),
        )}
      </section>`;
    })}`;
  return { crumbs, body };
}

/**
 * A difficulty table's row in the author's own list: its owner (left out in `publisherId`'s own list), visibility and
 * last change, then its state unless published; it opens the edit page.
 */
export function myTableRow(
  locale: Locale,
  table: TableView,
  issuer: string | undefined,
  publisherId?: string,
  links: StudioLinks = AUTHOR_LINKS,
): TemplateResult {
  const href = links.table(table);
  return compactRow({
    title: entityLabel('table', `${table.symbol} ${table.name}`),
    ...(href === undefined ? {} : { href }),
    titleHint: `${table.symbol} ${table.name}`,
    details: ownWorkDetails(locale, table, issuer, publisherId),
    end: ownWorkState(locale, table),
  });
}
