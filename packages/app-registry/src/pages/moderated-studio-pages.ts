import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { CourseView } from '../courses/courses.ts';
import type { DraftView } from '../drafts/drafts.ts';
import { RIGHTS_USES } from '../drafts/rights-model.ts';
import type { EarlierRevision, MyTrackPage } from '../drafts/tracks.ts';
import type { UploadSessionView } from '../drafts/uploads.ts';
import type { MyPackagePage, ReleaseSummary } from '../packages/listing.ts';
import type { PackageDraftView, PackageView } from '../packages/packages.ts';
import type { PublisherView } from '../publishers/publishers.ts';
import type { ReleaseView } from '../releases/publish.ts';
import type { ScanReport } from '../scan/analyze.ts';
import type { TableView } from '../tables/tables.ts';
import { actionIcon } from './action-icon.ts';
import { adminText } from './admin-text.ts';
import { browseText } from './browse-text.ts';
import { compactList, compactRow, numberedTitle } from './compact-list.ts';
import { myCourseRow } from './course-pages.ts';
import { draftPageName, releaseSummary, section, type DraftShareLinks } from './draft-pages.ts';
import { formatBytes, formatDate, withValue } from './format.ts';
import { ADMIN_PATH, ADMIN_STUDIO_PATH, moderatedStudioPath, type PageContent } from './layout.ts';
import { listPagination } from './list-pagination.ts';
import { earlierRevisionsView, myTrackRow, stateBadge } from './my-track-rows.ts';
import { trackSearchForm } from './my-tracks-page.ts';
import { myPackageRow } from './package-pages.ts';
import { packageText } from './package-text.ts';
import { playEmbedFrame } from './play-embed.ts';
import { publisherLabel } from './publisher-label.ts';
import { publisherSearchForm } from './publisher-search.ts';
import { reportBody } from './scan-report.ts';
import { openView } from './share-view.ts';
import { studioBody, type StudioInput } from './studio-pages.ts';
import { moderatorLinks, visibilityBadge } from './studio-row.ts';
import { myTableRow } from './table-pages.ts';
import { pageText } from './text.ts';

/**
 * A Publisher's Studio as a moderator reads it (docs/registry-spec.md section 10.1). These pages hold no form that
 * changes anything: the author's pages stay the author's, and a moderator acts through the moderators' page.
 */

const TEXT = {
  en: {
    readOnly: 'You are viewing this Creator’s Studio as a moderator. Nothing can be changed here.',
    noPublishers: 'No Creators match your search.',
    searchLead: 'Search for an Artist or a Team by name or username.',
    noTracks: 'No tracks.',
    noPackages: 'No packages.',
    noCourses: 'No courses.',
    noTables: 'No difficulty tables.',
    information: 'Registration',
    visibility: 'Visibility',
    notSet: 'Not set',
    rights: 'Rights',
    undeclared: 'The rights have not been declared.',
    declaredUses: 'Declared uses',
    source: 'Main BMS',
    account: 'Account ID of the uploader',
    updated: 'Last changed',
    archived: 'The author archived this registration.',
    files: 'Files',
    noFiles: 'No files. The uploaded files may have been cleaned up.',
    preview: 'Preview',
    entries: 'Tracks in the draft',
    noEntries: 'The draft has no tracks.',
    unknownRelease: 'Release not found',
  },
  ja: {
    readOnly: 'モデレーターとして、このクリエイターの Studio を閲覧しています。ここでは変更できません。',
    noPublishers: '該当するクリエイターがいません。',
    searchLead: 'アーティストかチームを、名前かユーザー名で検索してください。',
    noTracks: '楽曲はありません。',
    noPackages: 'パッケージはありません。',
    noCourses: 'コースはありません。',
    noTables: '難易度表はありません。',
    information: '登録内容',
    visibility: '公開範囲',
    notSet: '未設定',
    rights: '権利',
    undeclared: '権利はまだ申告されていません。',
    declaredUses: '申告した用途',
    source: '本体の BMS',
    account: '登録者のアカウント ID',
    updated: '最終更新',
    archived: '作者がこの登録をアーカイブしています。',
    files: 'ファイル',
    noFiles: 'ファイルはありません。アップロードされたファイルは、整理されて削除された可能性があります。',
    preview: 'プレビュー',
    entries: '下書きの収録曲',
    noEntries: '下書きに収録曲はありません。',
    unknownRelease: 'リリースが見つかりません',
  },
} as const;

/** One of the lists of a Publisher's works. */
export type StudioList = 'tracks' | 'packages' | 'courses' | 'tables';

type Crumbs = NonNullable<PageContent['crumbs']>;

/** The trail from the moderators' page to a Publisher's Studio, then to `rest`. */
function crumbsOf(locale: Locale, publisher: PublisherView | undefined, rest: Crumbs = []): Crumbs {
  const studio = browseText(locale).nav.studio;
  return [
    { label: adminText(locale).heading, href: ADMIN_PATH },
    { label: studio, ...(publisher === undefined ? {} : { href: ADMIN_STUDIO_PATH }) },
    ...(publisher === undefined
      ? []
      : [
          {
            label: publisher.displayName,
            kind: publisher.kind,
            artistSlug: publisher.slug,
            ...(rest.length === 0 ? {} : { href: moderatedStudioPath(publisher.id) }),
          },
        ]),
    ...rest,
  ];
}

const readOnlyNote = (locale: Locale) =>
  html`<p class="text-muted-foreground flex items-start gap-2 text-sm" data-read-only>
    <span class="shrink-0">${actionIcon('Eye')}</span>${TEXT[locale].readOnly}
  </p>`;

const heading = (locale: Locale, title: string | TemplateResult, details: TemplateResult | typeof nothing = nothing) =>
  html`<div class="grid gap-2">
    <h1 class="text-2xl font-semibold tracking-tight wrap-anywhere">${title}</h1>
    ${details} ${readOnlyNote(locale)}
  </div>`;

const labelOf = (publisher: PublisherView, issuer: string | undefined) =>
  publisherLabel({ ...publisher, name: publisher.displayName }, issuer);

/** `/admin/studio`: the Publishers a moderator's search finds, each row opening its Studio. */
export function publisherLookupBody(
  locale: Locale,
  input: { issuer?: string | undefined; q: string | undefined; publishers: readonly PublisherView[] },
): PageContent {
  const t = TEXT[locale];
  const title = adminText(locale).studio.heading;
  return {
    crumbs: crumbsOf(locale, undefined),
    body: html`<div class="grid gap-2">
        <h1 class="text-2xl font-semibold tracking-tight">${title}</h1>
        <p class="text-muted-foreground text-sm">${adminText(locale).studio.lead}</p>
      </div>
      ${publisherSearchForm(locale, input.q)}
      ${
        input.publishers.length > 0
          ? compactList(
              title,
              input.publishers.map((publisher) =>
                compactRow({
                  title: labelOf(publisher, input.issuer),
                  href: moderatedStudioPath(publisher.id),
                  titleHint: publisher.displayName,
                  ...(publisher.slug === publisher.id ? {} : { details: [`@${publisher.slug}`] }),
                }),
              ),
            )
          : html`<p class="text-muted-foreground text-sm" role="status">
              ${input.q === undefined ? t.searchLead : t.noPublishers}
            </p>`
      }`,
  };
}

/** A Publisher's overview, as its author's Studio opens on it. */
export function moderatedOverviewBody(
  locale: Locale,
  publisher: PublisherView,
  input: Omit<StudioInput, 'context' | 'moderated'>,
): PageContent {
  return {
    crumbs: crumbsOf(locale, publisher),
    body: html`${heading(locale, labelOf(publisher, input.issuer))}
    ${studioBody(locale, { ...input, context: { current: publisher }, moderated: moderatorLinks(publisher.id) })}`,
  };
}

/** The frame of one list: its heading, then its rows or `none`. */
function listPage(
  locale: Locale,
  publisher: PublisherView,
  input: {
    kind: StudioList;
    total?: string;
    search?: TemplateResult;
    rows: readonly TemplateResult[];
    none: string;
    pages?: TemplateResult | typeof nothing;
  },
): PageContent {
  const title = browseText(locale).mine[input.kind];
  return {
    crumbs: crumbsOf(locale, publisher, [{ label: title }]),
    body: html`${heading(
      locale,
      title,
      input.total === undefined
        ? nothing
        : html`<p class="text-muted-foreground text-sm tabular-nums">${input.total}</p>`,
    )}
    ${input.search ?? nothing}
    ${
      input.rows.length === 0
        ? html`<p class="text-muted-foreground text-sm" role="status">${input.none}</p>`
        : compactList(title, input.rows)
    }
    ${input.pages ?? nothing}`,
  };
}

/** Every track of the Publisher, those taken down included. */
export function moderatedTracksBody(
  locale: Locale,
  publisher: PublisherView,
  { list, q, issuer }: { list: MyTrackPage; q: string | undefined; issuer?: string | undefined },
): PageContent {
  const links = moderatorLinks(publisher.id);
  const path = links.list('tracks');
  return listPage(locale, publisher, {
    kind: 'tracks',
    total: pageText(locale).trackTotal(list.total),
    search: trackSearchForm(locale, { q }, path),
    rows: list.tracks.map((track) => myTrackRow(locale, track, issuer, publisher.id, false, links)),
    none: TEXT[locale].noTracks,
    pages: listPagination(browseText(locale), { ...list, ...(q ? { q } : {}) }, '/studio/tracks', path),
  });
}

export function moderatedPackagesBody(
  locale: Locale,
  publisher: PublisherView,
  { list, issuer }: { list: MyPackagePage; issuer?: string | undefined },
): PageContent {
  const links = moderatorLinks(publisher.id);
  return listPage(locale, publisher, {
    kind: 'packages',
    total: browseText(locale).packageTotal(list.total, false),
    rows: list.packages.map((pkg) => myPackageRow(locale, pkg, issuer, publisher.id, links)),
    none: TEXT[locale].noPackages,
    pages: listPagination(browseText(locale), list, '/studio/packages', links.list('packages')),
  });
}

export const moderatedCoursesBody = (
  locale: Locale,
  publisher: PublisherView,
  { courses, issuer }: { courses: readonly CourseView[]; issuer?: string | undefined },
): PageContent =>
  listPage(locale, publisher, {
    kind: 'courses',
    rows: courses.map((course) => myCourseRow(locale, course, issuer, publisher.id, moderatorLinks(publisher.id))),
    none: TEXT[locale].noCourses,
  });

export const moderatedTablesBody = (
  locale: Locale,
  publisher: PublisherView,
  { tables, issuer }: { tables: readonly TableView[]; issuer?: string | undefined },
): PageContent =>
  listPage(locale, publisher, {
    kind: 'tables',
    rows: tables.map((table) => myTableRow(locale, table, issuer, publisher.id, moderatorLinks(publisher.id))),
    none: TEXT[locale].noTables,
  });

/** Named values, one under the other; those without a value are left out. */
const facts = (items: readonly (readonly [string, string | TemplateResult | null | undefined])[]) =>
  html`<dl class="grid gap-2 text-sm">
    ${items.map(([name, value]) =>
      value === undefined || value === null || value === ''
        ? nothing
        : html`<div>
            <dt class="text-muted-foreground text-xs">${name}</dt>
            <dd class="wrap-anywhere">${value}</dd>
          </div>`,
    )}
  </dl>`;

export interface ModeratedDraftInput {
  issuer?: string | undefined;
  draft: DraftView;
  publishedTitle?: string;
  uploads: readonly UploadSessionView[];
  report: ScanReport | null;
  release: ReleaseView | null;
  earlier: readonly EarlierRevision[];
  share?: DraftShareLinks;
  /** The page that frames the prepared draft in Be-Music Play. */
  previewURL?: string;
  scoreboardOrigin: string | undefined;
}

/** What a draft's page is called. */
export const moderatedDraftTitle = (
  locale: Locale,
  input: Pick<ModeratedDraftInput, 'draft' | 'publishedTitle'>,
): string => draftPageName(pageText(locale), input);

/** One registration: what it says, what its author declared, its files and its Release. */
export function moderatedDraftBody(locale: Locale, input: ModeratedDraftInput): PageContent {
  const t = TEXT[locale];
  const p = pageText(locale);
  const { draft, release, report, uploads } = input;
  const links = moderatorLinks(draft.publisher.id);
  const title = moderatedDraftTitle(locale, input);
  const { track, releaseVisibility } = draft.config;
  const { declaration } = draft.rights;
  const visibility = release?.visibility ?? releaseVisibility;
  return {
    crumbs: crumbsOf(locale, draft.publisher, [
      { label: browseText(locale).mine.tracks, href: links.list('tracks') },
      { label: title, kind: 'track' },
    ]),
    body: html`${heading(
      locale,
      title,
      html`<p class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
          ${labelOf(draft.publisher, input.issuer)} ${stateBadge(p, draft.state)}
        </p>
        ${draft.archivedAt === null ? nothing : html`<p class="text-sm">${t.archived}</p>`}`,
    )}
    ${section(
      'information',
      t.information,
      facts([
        [p.title, track?.title],
        [p.artist, track?.artist],
        [p.genre, track?.genre],
        [t.visibility, visibility === undefined ? t.notSet : visibilityBadge(locale, visibility)],
        [
          p.forPackage,
          draft.package === null
            ? null
            : html`<a class="underline underline-offset-4" href=${links.package(draft.package.id)}
                >${draft.package.title}</a
              >`,
        ],
        [t.updated, formatDate(draft.updatedAt, locale, true)],
      ]),
    )}
    ${section(
      'rights',
      t.rights,
      declaration === null
        ? html`<p class="text-muted-foreground text-sm">${t.undeclared}</p>`
        : html`<p class="text-sm">
              ${withValue((at) => p.declared(p.roles[declaration.role], at, declaration.termsVersion), formatDate(declaration.declaredAt, locale, true))}
            </p>
            ${facts([
              [
                t.declaredUses,
                RIGHTS_USES.filter((use) => declaration.uses[use])
                  .map((use) => p.uses[use])
                  .join(locale === 'ja' ? '、' : ', '),
              ],
              // The author typed it: shown as text, never as a link.
              [t.source, declaration.sourceURL],
              [t.account, html`<code class="break-all">${declaration.declaredBy}</code>`],
            ])}`,
    )}
    ${
      release === null
        ? nothing
        : section(
            'publish',
            p.publish.heading,
            html`${releaseSummary(p, locale, release)}
              ${release.state === 'yanked' || release.held ? nothing : openView(locale, input.share)}
              <p class="text-sm break-all">${p.publish.releaseId} <code data-release-id>${release.id}</code></p>
              ${earlierRevisionsView(locale, input.earlier, links)}`,
          )
    }
    ${input.previewURL === undefined ? nothing : section('preview', t.preview, playEmbedFrame(input.previewURL, p.prepare.previewTitle))}
    ${report === null ? nothing : section('scan', p.scanHeading, reportBody(locale, report, input.scoreboardOrigin, undefined, draft.state === 'PUBLISHED'))}
    ${section(
      'files',
      t.files,
      uploads.length === 0
        ? html`<p class="text-muted-foreground text-sm">${t.noFiles}</p>`
        : html`<details>
            <summary class="cursor-pointer text-sm font-medium">${p.fileList(uploads.length)}</summary>
            <ul class="mt-3 grid max-h-96 gap-1 overflow-y-auto text-sm" data-moderated-files>
              ${uploads.map(
                (upload) =>
                  html`<li class="flex items-center gap-2">
                    <code class="break-all">${upload.path}</code>
                    <span class="text-muted-foreground shrink-0">${formatBytes(upload.expectedSize)}</span>
                  </li>`,
              )}
            </ul>
          </details>`,
    )}`,
  };
}

/** One Package: what its draft says and lists. */
export function moderatedPackageBody(
  locale: Locale,
  publisher: PublisherView,
  input: {
    issuer?: string | undefined;
    package: PackageView;
    draft: PackageDraftView;
    releases: ReadonlyMap<string, ReleaseSummary>;
  },
): PageContent {
  const t = TEXT[locale];
  const words = packageText(locale);
  const { package: pkg, draft, releases } = input;
  const links = moderatorLinks(publisher.id);
  return {
    crumbs: crumbsOf(locale, publisher, [
      { label: browseText(locale).mine.packages, href: links.list('packages') },
      { label: draft.title, kind: 'package' },
    ]),
    body: html`${heading(
        locale,
        draft.title,
        html`<p class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
          ${labelOf(publisher, input.issuer)}
          <span class="badge" data-variant="secondary">${words.states[pkg.state]}</span>
          ${visibilityBadge(locale, pkg.state === 'published' ? pkg.visibility : draft.visibility)}
          ${
            pkg.state === 'published' && pkg.visibility !== 'private'
              ? html`<a class="underline underline-offset-4" href=${`/packages/${pkg.slug}`}>${words.publicPage}</a>`
              : nothing
          }
        </p>`,
      )}
      ${draft.description ? html`<p class="text-sm wrap-anywhere whitespace-pre-wrap">${draft.description}</p>` : nothing}
      <section class="grid min-w-0 gap-2" aria-labelledby="entries-heading">
        <h2 class="font-medium" id="entries-heading">${t.entries}</h2>
        ${
          draft.entries.length === 0
            ? html`<p class="text-muted-foreground text-sm">${t.noEntries}</p>`
            : compactList(
                t.entries,
                draft.entries.map(({ releaseId }, index) => {
                  const release = releases.get(releaseId);
                  return release === undefined
                    ? compactRow({ title: numberedTitle(index + 1, t.unknownRelease), details: [releaseId] })
                    : compactRow({
                        title: numberedTitle(index + 1, release.title),
                        titleHint: release.title,
                        details: [release.artist, release.publisherName, words.revision(release.revision)],
                        end:
                          release.state === 'yanked'
                            ? stateBadge(pageText(locale), 'YANKED')
                            : visibilityBadge(locale, release.visibility),
                      });
                }),
              )
        }
      </section>`,
  };
}
