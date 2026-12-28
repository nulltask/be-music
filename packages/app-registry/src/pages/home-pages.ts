import type { Locale } from '@be-music/service-web-theme';
import { accountSignInPath } from '@be-music/service-auth-client/social-sign-in';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { PublisherListing } from '../browse/browse.ts';
import type { RegistryCounts } from '../browse/counts.ts';
import type { CourseView } from '../courses/courses.ts';
import type { PackageView } from '../packages/packages.ts';
import type { TableView } from '../tables/tables.ts';
import { actionIcon } from './action-icon.ts';
import {
  artistRow,
  courseRow,
  listHref,
  packageRow,
  tableRow,
  trackRow,
  type PackageRowActions,
  type TrackRowItem,
} from './browse-pages.ts';
import { browseText } from './browse-text.ts';
import { compactList } from './compact-list.ts';
import { entityIcon, entityLabel, type EntityKind } from './entity-icon.ts';
import { STUDIO_PATH } from './layout.ts';
import { pageText } from './text.ts';

/** Where the search on the front page goes: every public list at once. */
export const SEARCH_PATH = '/search';

/** The front page's and the search page's text (docs/registry-spec.md section 3). */
const TEXT = {
  en: {
    heading: 'Be-Music Registry',
    lead: 'BMS tracks and Packages published by their Creators.',
    searchLabel: 'Search the Registry',
    search: 'Search',
    counts: 'What the Registry holds',
    newTracks: 'New tracks',
    newPackages: 'New Packages',
    newCourses: 'New Courses',
    newTables: 'New difficulty tables',
    newArtists: 'New Creators',
    seeAll: 'See all',
    empty: 'Nothing has been published yet.',
    about: 'About the Registry',
    aboutLead:
      'Creators publish their BMS here, as Artists or Teams. Try a track in Be-Music Play, download it where its Creator allows, or add a Creator to your library to get their new releases.',
    publishLead: 'Publish your BMS from Studio.',
    openStudio: 'Open Studio',
    searchHeading: 'Search',
    searchResults: (q: string) => `Results for “${q}”`,
    searchLead: 'Search every public list at once.',
    noResults: (q: string) => `Nothing matches “${q}”.`,
    moreResults: 'See all results',
  },
  ja: {
    heading: 'Be-Music Registry',
    lead: 'クリエイター自身が公開した BMS の楽曲やパッケージを探せます。',
    searchLabel: '楽曲やクリエイターを検索',
    search: '検索',
    counts: 'Registry の登録数',
    newTracks: '新着の楽曲',
    newPackages: '新着のパッケージ',
    newCourses: '新着のコース',
    newTables: '新着の難易度表',
    newArtists: '新しいクリエイター',
    seeAll: 'すべて見る',
    empty: 'まだ公開されたものはありません。',
    about: 'Registry について',
    aboutLead:
      'クリエイターが、アーティストまたはチームとして BMS を公開しています。Be-Music Play でテストプレイしたり、許可された作品をダウンロードしたり、クリエイターをライブラリに追加して新しいリリースを受け取ったりできます。',
    publishLead: '自分の BMS は Studio から公開できます。',
    openStudio: 'Studio を開く',
    searchHeading: '検索',
    searchResults: (q: string) => `「${q}」の検索結果`,
    searchLead: '公開されているすべての一覧をまとめて検索します。',
    noResults: (q: string) => `「${q}」に一致するものはありません。`,
    moreResults: 'すべての結果を見る',
  },
} as const;

type Text = (typeof TEXT)[Locale];

/** The newest of each public list, as the front page and the search page show them. */
export interface HomeLists {
  tracks: TrackRowItem[];
  packages: (PackageView & PackageRowActions)[];
  courses: (CourseView & { addURL: string; playURL: string })[];
  tables: TableView[];
  artists: PublisherListing[];
}

export interface LandingInput extends HomeLists {
  issuer?: string | undefined;
  /**
   * Who reads the page. A visitor signs in to register; a guest account cannot register and is asked to keep its
   * account instead; an author goes on to Studio.
   */
  viewer: 'visitor' | 'guest' | 'author';
  showCoursesAndTables?: boolean | undefined;
  counts: RegistryCounts;
}

/** The public lists in the order the front page counts them, each with its kind and path. */
const LISTS = [
  { key: 'tracks', kind: 'track', path: '/tracks' },
  { key: 'packages', kind: 'package', path: '/packages' },
  { key: 'courses', kind: 'course', path: '/courses' },
  { key: 'tables', kind: 'table', path: '/difficulty-tables' },
  { key: 'artists', kind: 'artist', path: '/artists' },
] as const satisfies readonly { key: keyof RegistryCounts & keyof HomeLists; kind: EntityKind; path: string }[];

type ListKey = (typeof LISTS)[number]['key'];

/** The search over every public list: the front page's first thing, and the search page's heading. */
function searchForm(t: Text, q?: string): TemplateResult {
  return html`<form
    class="flex w-full max-w-2xl gap-2"
    method="get"
    action=${SEARCH_PATH}
    role="search"
    data-home-search
  >
    <input
      class="input h-10 flex-1"
      type="search"
      name="q"
      maxlength="64"
      value=${q ?? ''}
      aria-label=${t.searchLabel}
      placeholder=${t.searchLabel}
    />
    <button class="btn h-10" type="submit">${actionIcon('Search')} ${t.search}</button>
  </form>`;
}

/** How many of each kind the Registry holds, each a link to its list. */
function countLinks(locale: Locale, t: Text, counts: RegistryCounts, showCoursesAndTables = false): TemplateResult {
  const nav = browseText(locale).nav;
  return html`<nav aria-label=${t.counts}>
    <ul
      class=${showCoursesAndTables ? 'grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5' : 'grid grid-cols-1 gap-2 sm:grid-cols-3'}
      data-registry-counts
    >
      ${LISTS.filter(({ key }) => showCoursesAndTables || (key !== 'courses' && key !== 'tables')).map(
        (list) =>
          html`<li>
            <a
              class="card hover:bg-muted/50 flex flex-row items-center gap-3 px-3 py-2.5 no-underline"
              href=${list.path}
              data-count=${list.key}
            >
              <span class="text-xl">${entityIcon(list.kind)}</span>
              <span class="grid">
                <span class="text-lg leading-6 font-semibold tabular-nums" data-count-value
                  >${counts[list.key].toLocaleString(locale)}</span
                >
                <span class="text-muted-foreground text-xs">${nav[list.key]}</span>
              </span>
            </a>
          </li>`,
      )}
    </ul>
  </nav>`;
}

/** One of a page's lists: its heading with the link to the whole list, then its rows. */
function listSection(input: {
  id: string;
  kind: EntityKind;
  heading: string;
  more: { label: string; href: string } | undefined;
  rows: readonly TemplateResult[];
  empty?: string;
}): TemplateResult | typeof nothing {
  if (input.rows.length === 0 && input.empty === undefined) return nothing;
  return html`<section
    class="grid min-w-0 content-start gap-2"
    aria-labelledby=${`${input.id}-heading`}
    data-home-list=${input.id}
  >
    <header class="flex items-baseline justify-between gap-3">
      <h2 class="text-base font-semibold" id=${`${input.id}-heading`}>${entityLabel(input.kind, input.heading)}</h2>
      ${input.more === undefined ? nothing : html`<a class="text-sm" href=${input.more.href}>${input.more.label} →</a>`}
    </header>
    ${
      input.rows.length === 0
        ? html`<p class="text-muted-foreground text-sm">${input.empty}</p>`
        : compactList(input.heading, input.rows)
    }
  </section>`;
}

/** Each list's rows, as its own list page renders them. */
function rowsOf(locale: Locale, lists: HomeLists, issuer: string | undefined): Record<ListKey, TemplateResult[]> {
  return {
    tracks: lists.tracks.map((track) => trackRow(locale, track, issuer)),
    packages: lists.packages.map((pkg) => packageRow(locale, pkg, issuer)),
    courses: lists.courses.map((course) => courseRow(locale, course, issuer)),
    tables: lists.tables.map((table) => tableRow(locale, table, issuer)),
    artists: lists.artists.map((artist) => artistRow(locale, artist, issuer)),
  };
}

/** The way in for an author: Studio, a sign-in first, or for a guest account, how to keep it. */
function publishLink(locale: Locale, t: Text, viewer: LandingInput['viewer']): TemplateResult {
  const p = pageText(locale);
  if (viewer === 'guest') return html`<p class="text-muted-foreground text-sm">${p.guestLead}</p>`;
  return html`<p class="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
    <span class="text-muted-foreground">${t.publishLead}</span>
    <a class="btn" data-variant="outline" href=${viewer === 'author' ? STUDIO_PATH : accountSignInPath(STUDIO_PATH)}
      >${viewer === 'author' ? t.openStudio : p.signIn}</a
    >
  </p>`;
}

/**
 * `/`: where a reader meets the works. The search over every list and what the Registry holds come first, then the
 * newest of each list, as compact as the lists themselves; publishing is left to Studio, which the page only links.
 */
export function landingBody(locale: Locale, input: LandingInput): TemplateResult {
  const t = TEXT[locale];
  const rows = rowsOf(locale, input, input.issuer);
  const section = (key: ListKey, heading: string, empty?: string) => {
    const list = LISTS.find((item) => item.key === key)!;
    return listSection({
      id: `new-${key}`,
      kind: list.kind,
      heading,
      more: input.counts[key] > 0 ? { label: t.seeAll, href: list.path } : undefined,
      rows: rows[key],
      ...(empty === undefined ? {} : { empty }),
    });
  };
  return html`<div class="grid gap-4" data-landing>
      <div class="grid gap-1">
        <h1 class="text-2xl font-semibold tracking-tight">${t.heading}</h1>
        <p class="text-muted-foreground text-sm">${t.lead}</p>
      </div>
      ${searchForm(t)} ${countLinks(locale, t, input.counts, input.showCoursesAndTables)}
    </div>
    <div class="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div class="grid min-w-0 content-start gap-8">
        ${section('tracks', t.newTracks, t.empty)} ${section('packages', t.newPackages)}
      </div>
      <div class="grid min-w-0 content-start gap-8">
        ${section('artists', t.newArtists)} ${section('tables', t.newTables)} ${section('courses', t.newCourses)}
      </div>
    </div>
    <section class="card" data-size="sm" aria-labelledby="about-heading" data-home-about>
      <header><h2 id="about-heading">${t.about}</h2></header>
      <section class="grid gap-3">
        <p class="text-muted-foreground max-w-prose text-sm">${t.aboutLead}</p>
        ${publishLink(locale, t, input.viewer)}
      </section>
    </section>`;
}

export interface SearchInput extends HomeLists {
  issuer?: string | undefined;
  q?: string;
  /** The lists whose search found more than the page shows. */
  more: ReadonlySet<ListKey>;
}

/** `/search?q=`: the first few of each list that match, each with the link to all of that list's results. */
export function searchBody(locale: Locale, input: SearchInput): TemplateResult {
  const t = TEXT[locale];
  const nav = browseText(locale).nav;
  const rows = rowsOf(locale, input, input.issuer);
  const q = input.q;
  const found = q !== undefined && LISTS.some((list) => rows[list.key].length > 0);
  return html`<div class="grid gap-3" data-search-page>
      <div class="grid gap-1">
        <h1 class="text-2xl font-semibold tracking-tight">${q === undefined ? t.searchHeading : t.searchResults(q)}</h1>
        ${q === undefined ? html`<p class="text-muted-foreground text-sm">${t.searchLead}</p>` : nothing}
      </div>
      ${searchForm(t, q)}
    </div>
    ${
      q === undefined
        ? nothing
        : found
          ? html`<div class="grid gap-8">
              ${LISTS.map((list) =>
                listSection({
                  id: `found-${list.key}`,
                  kind: list.kind,
                  heading: nav[list.key],
                  more: input.more.has(list.key) ? { label: t.moreResults, href: listHref(list.path, q) } : undefined,
                  rows: rows[list.key],
                }),
              )}
            </div>`
          : html`<p class="text-muted-foreground" role="status">${t.noResults(q)}</p>`
    }`;
}
