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
  packageRow,
  tableRow,
  trackRow,
  type PackageRowActions,
  type TrackRowItem,
} from './browse-pages.ts';
import { listHref } from './list-pagination.ts';
import { browseText } from './browse-text.ts';
import { compactList } from './compact-list.ts';
import { entityIcon, entityLabel, type EntityKind } from './entity-icon.ts';
import { GUIDE_PATH, STUDIO_PATH } from './layout.ts';

/** Where the search on the front page goes: every public list at once. */
export const SEARCH_PATH = '/search';

/** The front page's and the search page's text (docs/registry-spec.md section 3). */
const TEXT = {
  en: {
    heading: 'Be-Music Registry',
    lead: 'Find your next favorite BMS track. Play supported tracks right away in Be-Music Play.',
    searchLabel: 'Search by track, package, or creator name',
    search: 'Search',
    counts: 'What the Registry holds',
    newTracks: 'New tracks',
    newPackages: 'New packages',
    newCourses: 'New Courses',
    newTables: 'New difficulty tables',
    newArtists: 'New creators',
    seeAll: {
      tracks: 'All tracks',
      packages: 'All packages',
      artists: 'All creators',
      courses: 'All courses',
      tables: 'All difficulty tables',
    },
    empty: 'No tracks have been published yet.',
    about: 'Build your collection',
    aboutLead:
      'Add a creator to your library and their new tracks will appear there automatically. You can also save tracks to your device when downloads are available.',
    intakePaused: 'Submissions are currently paused. You can still browse published work.',
    publishTitle: 'Publish your BMS',
    publishLead: 'Publish tracks and packages in Studio on your own or as a team.',
    signInStudio: 'Sign in to open Studio',
    guestPublish: 'To publish your work, add a passkey or link your Google or Discord account.',
    openStudio: 'Open Studio',
    guide: 'Guide for authors',
    searchHeading: 'Find BMS tracks',
    searchResults: (q: string) => `Results for “${q}”`,
    searchLead: 'Enter a keyword, such as a track title or creator name.',
    noResults: 'No results found',
    retry: 'Try a shorter search or a different keyword.',
    moreResults: 'See all results',
  },
  ja: {
    heading: 'Be-Music Registry',
    lead: 'お気に入りの BMS を見つけよう。対応する楽曲は Be-Music Play ですぐに遊べます。',
    searchLabel: '楽曲名、パッケージ名、クリエイター名で検索',
    search: '検索',
    counts: 'Registry の登録数',
    newTracks: '新着楽曲',
    newPackages: '新着パッケージ',
    newCourses: '新着のコース',
    newTables: '新着の難易度表',
    newArtists: '新着クリエイター',
    seeAll: {
      tracks: '楽曲一覧',
      packages: 'パッケージ一覧',
      artists: 'クリエイター一覧',
      courses: 'コース一覧',
      tables: '難易度表一覧',
    },
    empty: 'まだ楽曲が公開されていません。',
    about: 'お気に入りの作品を集めよう',
    aboutLead:
      '気になるクリエイターをライブラリに追加すると、新しい作品を受け取れます。ダウンロードに対応した作品は、手元に保存することもできます。',
    intakePaused: '現在、作品の新規受付を停止しています。公開済みの作品は引き続き閲覧できます。',
    publishTitle: 'あなたの BMS を公開しよう',
    publishLead: '個人でもチームでも、Studio から楽曲やパッケージを公開できます。',
    signInStudio: 'ログインして Studio を開く',
    guestPublish: '作品を公開するには、パスキーを追加するか、Google または Discord と連携してください。',
    openStudio: 'Studio を開く',
    guide: 'BMS を公開する方へ',
    searchHeading: 'BMS を探す',
    searchResults: (q: string) => `「${q}」の検索結果`,
    searchLead: '楽曲名やクリエイター名など、気になるキーワードを入力してください。',
    noResults: '検索結果が見つかりませんでした',
    retry: 'キーワードを短くするか、別の言葉で検索してみてください。',
    moreResults: 'すべての結果を見る',
  },
} as const;

type Text = (typeof TEXT)[Locale];

/** What the Registry is for, in a sentence or two. */
export const homeLead = (locale: Locale): string => TEXT[locale].lead;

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
  intakePaused: boolean;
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
    class="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2"
    method="get"
    action=${SEARCH_PATH}
    role="search"
    data-home-search
  >
    <label for="registry-search" class="col-span-2 text-sm sm:hidden">${t.searchLabel}</label>
    <input
      id="registry-search"
      class="input h-10 w-full min-w-0 max-sm:placeholder:text-transparent"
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
              <span class="flex-1 text-sm">${nav[list.key]}</span>
              <span class="text-lg leading-6 font-semibold tabular-nums" data-count-value
                >${counts[list.key].toLocaleString(locale)}</span
              >
              ${actionIcon('ChevronRight')}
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
      ${input.more === undefined ? nothing : html`<a class="inline-flex shrink-0 items-center gap-1 text-sm" href=${input.more.href}>${input.more.label}${actionIcon('ChevronRight')}</a>`}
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
function publishLink(t: Text, viewer: LandingInput['viewer']): TemplateResult {
  if (viewer === 'guest') return html`<p class="text-muted-foreground text-sm">${t.guestPublish}</p>`;
  return html`<p class="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
    <a class="btn" data-variant="outline" href=${viewer === 'author' ? STUDIO_PATH : accountSignInPath(STUDIO_PATH)}
      >${viewer === 'author' ? t.openStudio : t.signInStudio}${actionIcon('ArrowUpRight')}</a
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
      more: input.counts[key] > 0 ? { label: t.seeAll[key], href: list.path } : undefined,
      rows: rows[key],
      ...(empty === undefined ? {} : { empty }),
    });
  };
  const sideLists = [
    section('artists', t.newArtists),
    section('tables', t.newTables),
    section('courses', t.newCourses),
  ];
  const hasSideLists = sideLists.some((list) => list !== nothing);
  const guide = html`<p class="text-sm"><a class="underline underline-offset-4" href=${GUIDE_PATH}>${t.guide}</a></p>`;
  return html`<div class="grid gap-4" data-landing>
      <div class="grid gap-1">
        <h1 class="text-2xl font-semibold tracking-tight">${t.heading}</h1>
        <p class="text-muted-foreground text-sm">${t.lead}</p>
      </div>
      ${searchForm(t)} ${countLinks(locale, t, input.counts, input.showCoursesAndTables)}
    </div>
    <div class=${hasSideLists ? 'grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : 'grid'}>
      <div class="grid min-w-0 content-start gap-8">
        ${section('tracks', t.newTracks, t.empty)} ${section('packages', t.newPackages)}
      </div>
      ${hasSideLists ? html`<div class="grid min-w-0 content-start gap-8">${sideLists}</div>` : nothing}
    </div>
    <div class=${input.intakePaused ? 'grid' : 'grid gap-4 md:grid-cols-2'}>
      <section class="card" data-size="sm" aria-labelledby="about-heading" data-home-about>
        <header><h2 id="about-heading">${t.about}</h2></header>
        <section class="grid gap-3">
          <p class="text-muted-foreground text-sm">${t.aboutLead}</p>
          ${
            input.intakePaused
              ? html`<p class="text-muted-foreground text-sm">${t.intakePaused}</p>
                  ${guide}`
              : nothing
          }
        </section>
      </section>
      ${
        input.intakePaused
          ? nothing
          : html`<section class="card" data-size="sm" aria-labelledby="publish-heading" data-home-publish>
              <header><h2 id="publish-heading">${t.publishTitle}</h2></header>
              <section class="grid gap-3">
                <p class="text-muted-foreground text-sm">${t.publishLead}</p>
                ${publishLink(t, input.viewer)} ${guide}
              </section>
            </section>`
      }
    </div>`;
}

export interface SearchInput extends HomeLists {
  issuer?: string | undefined;
  q?: string;
  totals: RegistryCounts | undefined;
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
              ${LISTS.map((list) => {
                const total = input.totals?.[list.key] ?? 0;
                const count = total.toLocaleString(locale);
                return listSection({
                  id: `found-${list.key}`,
                  kind: list.kind,
                  heading: locale === 'ja' ? `${nav[list.key]}（${count}件）` : `${nav[list.key]} (${count})`,
                  more:
                    total > rows[list.key].length ? { label: t.moreResults, href: listHref(list.path, q) } : undefined,
                  rows: rows[list.key],
                });
              })}
            </div>`
          : html`<div class="grid justify-items-center gap-2 py-8 text-center" role="status">
              <span class="text-muted-foreground">${actionIcon('SearchX')}</span>
              <p class="font-semibold">${t.noResults}</p>
              <p class="text-muted-foreground text-sm">${t.retry}</p>
            </div>`
    }`;
}
