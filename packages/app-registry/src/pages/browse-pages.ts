import { actionIcon } from './action-icon.ts';
import { publisherLabel, artistAvatar, teamAvatar } from './publisher-label.ts';
import { compactList, compactRow, numberedTitle } from './compact-list.ts';
import { accountSignInPath } from '@be-music/service-auth-client/social-sign-in';
import { type AddOnPolicy } from '../db/schema.ts';
import type { LibraryReason } from '../library/contains.ts';
import { keysLabel, termsNote, uploadControls } from './draft-pages.ts';
import type { ChartSummary } from '../browse/chart-summary.ts';
import { pageText } from './text.ts';
import type { Locale } from '@be-music/service-web-theme';
import type { ScoreboardChartSummary, ScoreboardChartset } from '@be-music/registry-schema';
import { scoreboardChartURL, scoreboardChartsetURL, scoreboardCreatorURL } from '../http/scoreboard-origin.ts';
import { html, nothing, popoverTemplate, type TemplateResult } from '@be-music/service-web-theme/server';
import {
  artistAvatarURL,
  publisherPath,
  trackPath,
  type ArtistLink,
  type PublisherListing,
  type PublicTrack,
  type PublisherLink,
  type TrackChart,
  type TrackListing,
} from '../browse/browse.ts';
import type { PackageView } from '../packages/packages.ts';
import type { CourseView } from '../courses/courses.ts';
import type { TableView } from '../tables/tables.ts';
import { formatBytes, formatRecent } from './format.ts';
import { browseText, type BrowseText } from './browse-text.ts';
import { entityLabel, type EntityKind } from './entity-icon.ts';
import type { PageContent } from './layout.ts';
import { playEmbedFrame } from './play-embed.ts';
import { packageText } from './package-text.ts';
import { courseText } from './course-text.ts';
import { tableText } from './table-text.ts';
import { courseExports } from './course-exports.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';

/** A track's downloadable ZIPs, as the track page offers them. */
export interface TrackRowArchives {
  originalArchive?: { url: string; size: number };
  compactArchive?: { url: string; size: number };
}

/**
 * The badge of a Release a distributor the rights holder licensed uploaded on the holder's behalf, so a reader knows
 * the publisher is not the work's author.
 */
export function proxyUploadBadge(t: BrowseText): TemplateResult {
  return html`<span class="badge" data-variant="outline" data-proxy-upload data-tooltip=${t.proxyUploadHint}
    >${t.proxyUpload}</span
  >`;
}

/**
 * The same badge in a list row. A wide screen shows it before the row's actions (`end`); a narrow one leads the
 * details with its short form (`details`), so the actions leave the title its room and the details their first
 * items. The details line clips a tooltip, so that one names the badge and its hint as its title.
 */
function proxyUploadRowBadge(t: BrowseText, placement: 'end' | 'details'): TemplateResult {
  // The narrow badge leads the first detail instead of being one, so a wide screen shows no separator before it.
  return placement === 'end'
    ? html`<span
        class="badge hidden sm:inline-flex"
        data-variant="outline"
        data-proxy-upload="end"
        data-tooltip=${t.proxyUploadHint}
        data-align="end"
        >${t.proxyUpload}</span
      >`
    : html`<span
        class="badge me-1.5 px-1.5 py-0 align-middle sm:hidden"
        data-variant="outline"
        data-proxy-upload="details"
        title=${`${t.proxyUpload}: ${t.proxyUploadHint}`}
        >${t.proxyUploadShort}</span
      >`;
}

/** A file a list row offers in its download menu. */
export interface DownloadChoice {
  label: string;
  href: string;
}

/**
 * The download button of a list row that offers more than one file: a menu of them, named by its tooltip. `id` is
 * unique on the page; it also names the menu's anchor.
 */
function downloadMenu(t: BrowseText, id: string, choices: readonly DownloadChoice[]): TemplateResult {
  return popoverTemplate({
    id,
    label: t.downloadFormat,
    tooltip: t.download,
    tooltipAlign: 'end',
    buttonSize: 'icon',
    buttonVariant: 'outline',
    width: 'w-64',
    className: 'relative inline-flex',
    trigger: actionIcon('Download'),
    content: html`<ul class="grid" data-download-menu>
      ${choices.map(
        (choice) =>
          html`<li>
            <a class="hover:bg-muted flex items-center gap-2 rounded-md px-2 py-1.5" href=${choice.href} download
              >${choice.label}</a
            >
          </li>`,
      )}
    </ul>`,
  });
}

/** The Play button at the end of a list row: it opens the subject in Be-Music Play. */
/** A row's icon-only button that adds its subject to the library in Be-Music Play, named `label`. */
function addButton(label: string, href: string): TemplateResult {
  return html`<a
    class="btn"
    data-size="icon"
    data-variant="outline"
    href=${href}
    aria-label=${label}
    data-tooltip=${label}
    data-align="end"
    data-library="add"
    >${actionIcon('Plus')}</a
  >`;
}

/**
 * The icon-only buttons at the end of a track's row: when the rights allow, download its ZIP (the original files
 * where offered, otherwise the compact version), then add the track to the library, then play it in Be-Music Play.
 * Every list row orders its actions the same way. The label names each action.
 */
function trackRowActions(
  t: BrowseText,
  track: {
    title: string;
    addURL: string;
    tryURL: string;
    archives?: TrackRowArchives | undefined;
    proxyUpload?: boolean | undefined;
  },
): TemplateResult {
  const archive = track.archives?.originalArchive ?? track.archives?.compactArchive;
  const downloadLabel =
    archive === undefined
      ? undefined
      : track.archives?.originalArchive === archive
        ? t.downloadOriginals(formatBytes(archive.size))
        : t.downloadCompact(formatBytes(archive.size));
  return html`${track.proxyUpload === true ? proxyUploadRowBadge(t, 'end') : nothing}${
    archive === undefined
      ? nothing
      : html`<a
          class="btn"
          data-size="icon"
          data-variant="outline"
          href=${archive.url}
          download
          data-row-archive
          aria-label=${downloadLabel}
          data-tooltip=${downloadLabel}
          data-align="end"
          >${actionIcon('Download')}</a
        >`
  }${addButton(t.addTrack, track.addURL)}${playButton(t.tryInPlay, track.tryURL)}`;
}

/** A row's button that opens what it lists in Be-Music Play. */
function playButton(label: string, href: string): TemplateResult {
  return html`<a
    class="btn"
    data-size="icon"
    href=${href}
    data-play
    aria-label=${label}
    data-tooltip=${label}
    data-align="end"
    >${actionIcon('Play')}</a
  >`;
}

/** A list page's URL with its search and cursor; an empty search and the first page add nothing. */
export function listHref(path: string, q: string | undefined, cursor?: string | null): string {
  const params = new URLSearchParams();
  if (q !== undefined && q.trim() !== '') params.set('q', q.trim());
  if (cursor) params.set('cursor', cursor);
  const query = params.toString();
  return query === '' ? path : `${path}?${query}`;
}

/** What every public list shares: the search as it was asked and where its next page is. */
export interface ListState {
  issuer?: string | undefined;
  q?: string;
  /** Whether this is a page after the first. */
  paged: boolean;
  nextCursor: string | null;
}

interface ListPage extends ListState {
  path: string;
  /** What the list holds, for the icon beside its heading. */
  kind: EntityKind;
  heading: string;
  lead: string;
  searchLabel: string;
  /** The list of results, or `undefined` when there are none. */
  results: TemplateResult | undefined;
}

function listBody(t: BrowseText, input: ListPage): TemplateResult {
  return html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${entityLabel(input.kind, input.heading)}</h1>
      <p class="text-muted-foreground text-sm">${input.lead}</p>
      <form class="flex flex-wrap items-center gap-2" method="get" action=${input.path} role="search">
        <input
          class="input max-w-sm"
          type="search"
          name="q"
          maxlength="64"
          value=${input.q ?? ''}
          aria-label=${input.searchLabel}
          placeholder=${input.searchLabel}
        />
        <button class="btn" type="submit">${actionIcon('Search')} ${t.search}</button>
      </form>
    </div>
    ${input.results ?? html`<p class="text-muted-foreground" role="status">${t.noResults}</p>`}
    ${
      input.paged || input.nextCursor !== null
        ? html`<p class="flex flex-wrap gap-4 text-sm">
            ${input.paged ? html`<a href=${listHref(input.path, input.q)}>${t.first}</a>` : nothing}
            ${
              input.nextCursor === null
                ? nothing
                : html`<a href=${listHref(input.path, input.q, input.nextCursor)} rel="next">${t.next}</a>`
            }
          </p>`
        : nothing
    }`;
}

export const publisherAnchor = (publisher: Pick<PublisherLink, 'kind' | 'slug' | 'name'>, issuer?: string) =>
  html`<a class="inline-flex max-w-full align-bottom" href=${publisherPath(publisher)}
    >${publisherLabel(publisher, issuer)}</a
  >`;

/** How many members a Team's row in a list shows before it counts the rest. */
export const LISTED_MEMBER_AVATARS = 5;

/** A Team's members in a list row: their avatars, overlapping, each a link to the Artist's page. */
function memberAvatars(t: BrowseText, members: readonly ArtistLink[]): TemplateResult {
  const shown = members.slice(0, LISTED_MEMBER_AVATARS);
  const rest = members.length - shown.length;
  return html`<span class="flex items-center" role="list" aria-label=${t.members} data-team-members>
    <span class="flex -space-x-1.5">
      ${shown.map(
        (artist) =>
          html`<a
            role="listitem"
            class="ring-background rounded-full ring-2"
            href=${publisherPath(artist)}
            title=${artist.name}
            aria-label=${artist.name}
            >${artistAvatar(artist, 20)}</a
          >`,
      )}
    </span>
    ${rest > 0 ? html`<span class="text-muted-foreground ms-1.5">${t.moreMembers(rest)}</span>` : nothing}
  </span>`;
}

/** An Artist's or Team's row in a list: its handle, a Team's members and how many tracks it lists, if any. */
export function artistRow(locale: Locale, artist: PublisherListing, issuer?: string): TemplateResult {
  const t = browseText(locale);
  return compactRow({
    title: publisherLabel(artist, issuer),
    href: publisherPath(artist),
    titleHint: artist.name,
    details: [
      artist.kind === 'artist'
        ? html`<a href=${'/users/' + encodeURIComponent(artist.slug)}>@${artist.slug}</a>`
        : `@${artist.slug}`,
    ],
    end: html`${
      artist.members === undefined || artist.members.length === 0 ? nothing : memberAvatars(t, artist.members)
    }${artist.tracks === 0 ? nothing : html`<span class="text-muted-foreground">${t.count.tracks(artist.tracks)}</span>`}`,
  });
}

export function artistsBody(locale: Locale, input: ListState & { items: PublisherListing[] }): TemplateResult {
  const t = browseText(locale);
  return listBody(t, {
    ...input,
    path: '/artists',
    kind: 'artist',
    heading: t.artists,
    lead: t.artistsLead,
    searchLabel: t.searchLabel.artists,
    results:
      input.items.length === 0
        ? undefined
        : compactList(
            t.artists,
            input.items.map((artist) => artistRow(locale, artist, input.issuer)),
          ),
  });
}

/** What a track's charts offer, as its row says it: the key modes (`7KEY / 14KEY`) and the level span (`Level 3–12`). */
export function chartSummaryDetails(t: BrowseText, charts: ChartSummary | undefined): (string | null)[] {
  if (charts === undefined) return [];
  const { level } = charts;
  return [
    charts.modes.length === 0 ? null : charts.modes.map(keysLabel).join(' / '),
    level === null ? null : `${t.level} ${level.min === level.max ? level.min : `${level.min}–${level.max}`}`,
  ];
}

/**
 * A track's row in a list: its artist, key modes, level span, genre, Publisher and when it was published, then its
 * download and Play buttons. A narrow screen cuts the details from the end, so what a player picks a chart by comes
 * first.
 */
export type TrackRowItem = TrackListing & {
  addURL: string;
  tryURL: string;
  archives?: TrackRowArchives;
  proxyUpload?: boolean;
};

export function trackRow(locale: Locale, track: TrackRowItem, issuer?: string): TemplateResult {
  return compactRow({
    title: entityLabel('track', track.title),
    href: trackPath(track.publisher, track.id),
    titleHint: track.title,
    details: [
      track.proxyUpload === true
        ? html`${proxyUploadRowBadge(browseText(locale), 'details')}${track.artist}`
        : track.artist,
      ...chartSummaryDetails(browseText(locale), track.charts),
      track.genre,
      publisherAnchor(track.publisher, issuer),
      formatRecent(track.publishedAt, locale),
    ],
    end: trackRowActions(browseText(locale), track),
  });
}

/** `/tracks`: every public track, newest first, with a search and a link that tries each one. */
export function tracksBody(locale: Locale, input: ListState & { items: TrackRowItem[] }): TemplateResult {
  const t = browseText(locale);
  return listBody(t, {
    ...input,
    path: '/tracks',
    kind: 'track',
    heading: t.tracks,
    lead: t.tracksLead,
    searchLabel: t.searchLabel.tracks,
    results:
      input.items.length === 0
        ? undefined
        : compactList(
            t.tracks,
            input.items.map((track) => trackRow(locale, track, input.issuer)),
          ),
  });
}

/** What a Package's row in the list offers besides its page. */
export interface PackageRowActions {
  /** Each listed Release's ZIP, where its rights allow a download. */
  downloads: DownloadChoice[];
  /** Be-Music Play's confirmation that adds the Package to the library. */
  addURL: string;
  /** How many of its tracks anyone can see. */
  tracks: number;
}

/** The owner a row names, unless the page is the owner's own (`publisherId`). */
const ownerAnchor = (owner: PublisherLink, issuer: string | undefined, publisherId: string | undefined) =>
  owner.id === publisherId ? null : publisherAnchor(owner, issuer);

/**
 * A Package's row in a list: its owner, Edition and when that was published, then how many tracks it lists, its
 * downloads and the button that adds it. On its owner's page (`publisherId`) the owner is left out.
 */
export function packageRow(
  locale: Locale,
  pkg: PackageView & PackageRowActions,
  issuer?: string,
  publisherId?: string,
): TemplateResult {
  const t = browseText(locale);
  const shared = packageText(locale);
  return compactRow({
    title: entityLabel('package', pkg.title),
    href: `/packages/${pkg.slug}`,
    titleHint: pkg.title,
    details: [
      ownerAnchor(pkg.owner, issuer, publisherId),
      pkg.currentEdition === null ? null : shared.edition(pkg.currentEdition.revision),
      pkg.currentEdition === null ? null : formatRecent(pkg.currentEdition.publishedAt, locale),
    ],
    end: html`<span class="text-muted-foreground">${t.count.tracks(pkg.tracks)}</span>${
        pkg.downloads.length === 0 ? nothing : downloadMenu(t, `download-package-${pkg.id}`, pkg.downloads)
      }${addButton(t.addToLibrary, pkg.addURL)}`,
  });
}

/** `/packages`: the public Packages, with a search; an author's own follow below. */
export function packageListBody(
  locale: Locale,
  input: ListState & { items: (PackageView & PackageRowActions)[] },
): TemplateResult {
  const t = browseText(locale);
  const shared = packageText(locale);
  return listBody(t, {
    ...input,
    path: '/packages',
    kind: 'package',
    heading: shared.packages,
    lead: t.packagesLead,
    searchLabel: t.searchLabel.packages,
    results:
      input.items.length === 0
        ? undefined
        : compactList(
            shared.packages,
            input.items.map((pkg) => packageRow(locale, pkg, input.issuer)),
          ),
  });
}

/** A published Course's row end: its stage count, its exports in a menu, and the buttons that add and play it. */
function courseRowEnd(t: BrowseText, course: CourseView & { addURL: string; playURL: string }): TemplateResult {
  const exports = courseExports(course);
  return html`<span class="text-muted-foreground"
      >${t.count.stages(course.currentRevision!.definition.stages.length)}</span
    >${exports.length === 0 ? nothing : downloadMenu(t, `download-course-${course.id}`, exports)}${addButton(t.addCourse, course.addURL)}${playButton(t.tryInPlay, course.playURL)}`;
}

/**
 * A Course's row in a list: its kind, owner and when it was last published, then its stages, exports and the buttons that add and play it.
 * On its owner's page (`publisherId`) the owner is left out.
 */
export function courseRow(
  locale: Locale,
  course: CourseView & { addURL: string; playURL: string },
  issuer?: string,
  publisherId?: string,
): TemplateResult {
  const text = courseText(locale);
  return compactRow({
    title: entityLabel('course', course.name),
    href: `/courses/${course.slug}`,
    titleHint: course.name,
    details: [
      text.kinds[course.kind],
      ownerAnchor(course.owner, issuer, publisherId),
      course.currentRevision === null ? null : formatRecent(course.currentRevision.publishedAt, locale),
    ],
    end: course.currentRevision === null ? nothing : courseRowEnd(browseText(locale), course),
  });
}

/** `/courses`: the public Courses and dan certifications, with a search; an author's own follow below. */
export function courseListBody(
  locale: Locale,
  input: ListState & { items: (CourseView & { addURL: string; playURL: string })[] },
): TemplateResult {
  const t = browseText(locale);
  const text = courseText(locale);
  return listBody(t, {
    ...input,
    path: '/courses',
    kind: 'course',
    heading: text.courses,
    lead: t.coursesLead,
    searchLabel: t.searchLabel.courses,
    results:
      input.items.length === 0
        ? undefined
        : compactList(
            text.courses,
            input.items.map((course) => courseRow(locale, course, input.issuer)),
          ),
  });
}

/**
 * The button that copies a difficulty table's URL, the value a player adds to beatoraja or Be-Music Play.
 * `client/copy.ts` copies it and says so in the tooltip; without the script the button does nothing.
 */
export function copyButton(t: BrowseText, value: string): TemplateResult {
  return html`<button
      type="button"
      class="btn"
      data-size="icon"
      data-variant="outline"
      data-copy=${value}
      data-copied=${t.copied}
      aria-label=${t.copyTableURL}
      data-tooltip=${t.copyTableURL}
      data-align="end"
    >
      ${actionIcon('Copy')}
    </button>
    <span class="sr-only" role="status" data-copy-status></span>`;
}

/**
 * A difficulty table's row in a list: its owner and when it was last published, how many charts it holds and the
 * button that copies its URL. On its owner's page (`publisherId`) the owner is left out.
 */
export function tableRow(locale: Locale, table: TableView, issuer?: string, publisherId?: string): TemplateResult {
  const text = tableText(locale);
  return compactRow({
    title: entityLabel('table', `${table.symbol} ${table.name}`),
    href: `/difficulty-tables/${table.slug}`,
    titleHint: `${table.symbol} ${table.name}`,
    details: [
      ownerAnchor(table.owner, issuer, publisherId),
      table.currentRevision === null ? null : formatRecent(table.currentRevision.publishedAt, locale),
    ],
    end: html`${
      table.currentRevision === null
        ? nothing
        : html`<span class="text-muted-foreground">${text.charts(table.currentRevision.entries)}</span>`
    }${table.tableURL === null ? nothing : copyButton(browseText(locale), table.tableURL)}`,
  });
}

/** `/difficulty-tables`: the public difficulty tables, each linking the URL players add (`/tables/{slug}/`). */
export function tableListBody(locale: Locale, input: ListState & { items: TableView[] }): TemplateResult {
  const t = browseText(locale);
  const text = tableText(locale);
  return listBody(t, {
    ...input,
    path: '/difficulty-tables',
    kind: 'table',
    heading: text.tables,
    lead: t.tablesLead,
    searchLabel: t.searchLabel.tables,
    results:
      input.items.length === 0
        ? undefined
        : compactList(
            text.tables,
            input.items.map((table) => tableRow(locale, table, input.issuer)),
          ),
  });
}

/** Where a subject is added to the library in Be-Music Play, and why the signed-in Account has it there already. */
export interface LibraryStatus {
  /** `https://play…/library/add?type=…&id=…` (section 3.5). */
  addURL: string;
  /** Why it is in the library (`libraryReasons`); empty when it is not, and always for a visitor. */
  reasons: readonly LibraryReason[];
}

/**
 * The "Add to library" button of a subject's page: it opens Be-Music Play's confirmation, which adds it so its new
 * releases arrive there. Once the subject is in the library, it says so and why ("In your library (Artist “…”)"), and
 * leads to the same page, where it can be removed. A `wide` button fills a narrow column, such as the one under an
 * avatar, so it puts the reasons on a line of their own instead of running out of the button.
 */
export function libraryButton(locale: Locale, status: LibraryStatus, options: { wide?: boolean } = {}) {
  const t = browseText(locale);
  const inLibrary = status.reasons.length > 0;
  const reasons = status.reasons
    .map((reason) => t.libraryReason(reason.kind, reason.name))
    .join(t.libraryReasonSeparator);
  const wide = options.wide === true;
  const label = !inLibrary
    ? t.addToLibrary
    : wide
      ? html`<span class="grid gap-0.5 text-left"
          ><span>${t.inLibrary('')}</span
          ><span class="text-muted-foreground text-xs font-normal" data-library-reasons>${reasons}</span></span
        >`
      : t.inLibrary(reasons);
  return html`<a
    class=${wide ? 'btn h-auto w-full justify-start py-2 whitespace-normal' : 'btn'}
    data-variant=${inLibrary ? 'secondary' : 'outline'}
    href=${status.addURL}
    data-library=${inLibrary ? 'in' : 'add'}
    data-tooltip=${t.libraryHint}
    data-side="bottom"
    >${actionIcon(inLibrary ? 'Check' : 'Plus')} ${label}</a
  >`;
}

/** A track as a public page lists it: where its page is and the link that tries it. */
export interface PublicEntry {
  trackId: string;
  title: string;
  artist: string;
  publisherName: string;
  publisher?: PublisherLink;
  position?: number;
  href: string;
  /** Be-Music Play's confirmation that adds the track to the library. */
  addURL: string;
  tryURL: string;
  archives?: TrackRowArchives;
  /** Whether a licensed distributor uploaded the Release on the rights holder's behalf. */
  proxyUpload?: boolean;
  /** The key modes and level span of the charts the entry lists. */
  charts?: ChartSummary;
}

/** The subject of a public page: what it is, its name, and where players follow it. */
export interface PublicPageInput {
  issuer?: string | undefined;
  /** The Scoreboard's origin with its trailing slash (`scoreboardOrigin`), for the chart statistics link. */
  scoreboardOrigin: string;
  slug?: string;
  /** What a Publisher publishes besides its tracks. */
  publications?: {
    packages: (PackageView & PackageRowActions)[];
    courses: (CourseView & { addURL: string; playURL: string })[];
    tables: TableView[];
  };
  kind: 'artist' | 'team' | 'package';
  id: string;
  name: string;
  description?: string;
  /** An Artist's links, as it gave them. */
  links?: readonly string[];
  /** A Team's members, as their Artists. */
  members?: readonly ArtistLink[];
  teams?: readonly { slug: string; name: string }[];
  /** The Package's owner. */
  owner?: PublisherLink;
  /** The Package's latest Edition, shown beside its name. */
  edition?: number;
  library: LibraryStatus;
  catalogURL: string;
  bemuseURL?: string;
  /** A Package's Be-Music Play embed listing every entry, shown on the page and offered as embed code. */
  embedURL?: string;
  entries: PublicEntry[];
}

/**
 * A public page of an Artist, Team or Package (section 3.5): what it publishes now, a link that tries
 * each track, and a link that adds the subject to Be-Music Play. That link only opens the player's confirmation, which
 * asks a visitor to sign in; it subscribes nothing by itself.
 */
export function publicBody(locale: Locale, input: PublicPageInput): PageContent {
  const t = packageText(locale);
  const browse = browseText(locale);
  const pkg = input.kind === 'package';
  const publications = input.publications;
  const groups = (
    publications === undefined
      ? []
      : [
          {
            kind: 'package',
            heading: browse.nav.packages,
            rows: publications.packages.map((row) => packageRow(locale, row, input.issuer, input.id)),
          },
          {
            kind: 'course',
            heading: browse.nav.courses,
            rows: publications.courses.map((row) => courseRow(locale, row, input.issuer, input.id)),
          },
          {
            kind: 'table',
            heading: browse.nav.tables,
            rows: publications.tables.map((row) => tableRow(locale, row, input.issuer, input.id)),
          },
        ]
  ).filter((group) => group.rows.length);
  const crumbs: PageContent['crumbs'] = [
    input.kind === 'team'
      ? { label: browse.nav.artists, href: '/artists', kind: 'artist' }
      : {
          label: pkg ? browse.nav.packages : browse.nav.artists,
          href: `/${input.kind}s`,
          kind: input.kind,
        },
    ...(input.owner === undefined
      ? []
      : [
          {
            label: input.owner.name,
            artistSlug: input.owner.slug,
            href: publisherPath(input.owner),
            kind: input.owner.kind,
          },
        ]),
    { label: input.name, artistSlug: input.slug, kind: input.kind },
  ];
  const profile = !pkg && input.slug !== undefined;
  const summary = html`<div class=${profile ? 'grid min-w-0 grid-cols-1 gap-4 wrap-anywhere' : 'grid gap-2'}>
    ${input.edition === undefined ? nothing : html`<p class="text-muted-foreground text-sm">${t.edition(input.edition)}</p>`}
    ${
      profile
        ? html`<div class="flex min-w-0 items-center gap-3">
            <span class="shrink-0">
              ${input.kind === 'team' ? teamAvatar({ slug: input.slug! }, 56) : artistAvatar({ name: input.name, avatarURL: artistAvatarURL(input.issuer, input.slug!) }, 56)}
            </span>
            <div class="min-w-0">
              <h1 id="profile-name" class="text-xl font-semibold tracking-tight">${input.name}</h1>
              ${
                input.kind === 'artist'
                  ? html`<a class="text-muted-foreground text-sm" href=${'/users/' + encodeURIComponent(input.slug!)}
                      >@${input.slug}</a
                    >`
                  : /^[0-9a-f-]{36}$/.test(input.slug!)
                    ? nothing
                    : html`<span class="text-muted-foreground text-sm">@${input.slug}</span>`
              }
            </div>
          </div>`
        : html`<h1 class="text-2xl font-semibold tracking-tight">${entityLabel(input.kind, input.name)}</h1>`
    }
    ${profile ? libraryButton(locale, input.library, { wide: true }) : nothing}
    ${input.owner ? publisherAnchor(input.owner, input.issuer) : nothing}
    ${input.description ? html`<p class="whitespace-pre-wrap">${input.description}</p>` : nothing}
    ${
      input.links === undefined || input.links.length === 0
        ? nothing
        : html`<ul class="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label=${browse.links}>
            ${input.links.map(
              (link) => html`<li><a class="break-all" href=${link} rel="nofollow ugc noopener">${link}</a></li>`,
            )}
          </ul>`
    }
    ${
      input.teams?.length
        ? html`<section class="grid gap-2 text-sm" aria-labelledby="teams-heading">
            <h2 class="text-muted-foreground font-medium" id="teams-heading">${browse.teams}</h2>
            <ul class="grid min-w-0 grid-cols-1 gap-1.5">
              ${input.teams.map((team) => html`<li class="min-w-0">${publisherAnchor({ kind: 'team', ...team })}</li>`)}
            </ul>
          </section>`
        : nothing
    }
    ${
      input.members === undefined || input.members.length === 0
        ? nothing
        : html`<section aria-labelledby="members-heading" class="grid min-w-0 grid-cols-1 gap-2" data-team-members>
            <h2 id="members-heading" class="text-muted-foreground text-sm font-medium">${browse.members}</h2>
            <ul class="grid min-w-0 grid-cols-1 gap-2">
              ${input.members.map(
                (artist) =>
                  html`<li class="min-w-0">
                    <a class="flex min-w-0 items-center gap-2 text-sm" href=${publisherPath(artist)}>
                      <span class="shrink-0">${artistAvatar(artist, 28)}</span>
                      <span class="grid min-w-0">
                        <span>${artist.name}</span>
                        <span class="text-muted-foreground text-xs">@${artist.slug}</span>
                      </span>
                    </a>
                  </li>`,
              )}
            </ul>
          </section>`
    }
    <p class="flex flex-wrap items-center gap-3">
      ${profile ? nothing : libraryButton(locale, input.library)}
      ${pkg ? nothing : html`<a class="text-sm" href=${scoreboardCreatorURL(input.scoreboardOrigin, input.kind as 'artist' | 'team', input.id)}>${t.chartStats}</a>`}
      <a class="text-sm" href=${input.catalogURL}>${t.catalog}</a>
      ${input.bemuseURL === undefined ? nothing : html`<a class="text-sm" href=${input.bemuseURL}>${t.bemuse}</a>`}
    </p>
    <p class="text-muted-foreground text-sm">${t.libraryLead} ${profile ? nothing : browse.tryLead}</p>
  </div>`;
  const tracks = html` ${input.slug && input.entries.length ? html`<h2 class="font-semibold">${browse.tracks} · ${input.entries.length}</h2>` : nothing}
  ${input.embedURL === undefined ? nothing : embedPreview(browse, input.name, input.embedURL)}
  ${
    input.entries.length === 0
      ? html`<p class="text-muted-foreground">${t.nothingListed}</p>`
      : compactList(
          browse.tracks,
          input.entries.map((entry, index) =>
            compactRow({
              title: pkg
                ? numberedTitle(index + 1, entityLabel('track', entry.title))
                : entityLabel('track', entry.title),
              href: entry.href,
              titleHint: entry.title,
              details: [
                entry.proxyUpload === true
                  ? html`${proxyUploadRowBadge(browse, 'details')}${entry.artist}`
                  : entry.artist,
                ...chartSummaryDetails(browse, entry.charts),
                entry.publisher ? publisherAnchor(entry.publisher, input.issuer) : pkg ? entry.publisherName : null,
              ],
              end: trackRowActions(browse, entry),
            }),
          ),
          { id: 'tracks' },
        )
  }
  ${profile && input.entries.length ? html`<p class="text-muted-foreground text-sm">${browse.tryLead}</p>` : nothing}`;
  const sections = groups.map(({ kind, heading, rows }) => ({
    link: html`<a href=${'#' + kind}>${heading} (${rows.length})</a>`,
    content: html`<section id=${kind} class="grid gap-2">
      <h2 class="font-semibold">${heading} · ${rows.length}</h2>
      ${compactList(heading, rows)}
    </section>`,
  }));
  if (input.entries.length) {
    const section = { link: html`<a href="#tracks">${browse.tracks} (${input.entries.length})</a>`, content: tracks };
    if (profile) sections.unshift(section);
    else sections.push(section);
  }
  const works = html`
    ${sections.length > 1 ? html`<nav class="flex flex-wrap gap-4 text-sm">${sections.map((section) => section.link)}</nav>` : nothing}
    ${sections.length ? sections.map((section) => section.content) : tracks}
  `;
  const body = profile
    ? html`<div
        class="grid min-w-0 grid-cols-1 items-start gap-6 md:grid-cols-[17rem_minmax(0,1fr)] md:gap-8"
        ?data-user-page=${input.kind === 'artist'}
        ?data-team-page=${input.kind === 'team'}
      >
        <aside aria-labelledby="profile-name" class="min-w-0 border-b pb-6 md:border-r md:border-b-0 md:pr-6 md:pb-0">
          ${summary}
        </aside>
        <div data-publications class="grid min-w-0 grid-cols-1 gap-5">${works}</div>
      </div>`
    : html`${summary}${works}`;
  return { crumbs, body };
}

export interface TrackPageInput {
  issuer?: string | undefined;
  track: PublicTrack;
  /** The Scoreboard's origin with its trailing slash (`scoreboardOrigin`), for its chart and statistics links. */
  scoreboardOrigin: string;
  /** How each chart has been played on the Scoreboard, by chart fingerprint; a chart it has no page for is absent. */
  chartSummaries?: ReadonlyMap<string, ScoreboardChartSummary>;
  /** The work the Scoreboard files the track's charts under, when they agree on one (a reference only, ADR 0055). */
  chartset?: ScoreboardChartset;
  addOns?: {
    policy: AddOnPolicy;
    manage: boolean;
    termsVersion: string;
    publisherId: string | undefined;
    pending: { id: string; generation: number; title: string; author: string }[];
  };
  /** Adding the track to the library, and why it is there already. */
  library: LibraryStatus;
  /** The Releases a licensed distributor uploaded on the rights holder's behalf. */
  proxyUploads?: ReadonlySet<string>;
  catalogURL: string;
  /** Be-Music Play's play link on a Release, on its chart `chartId` when given (`playChartURL`). */
  playURL: (releaseId: string, chartId?: string) => string;
  /** The Be-Music Play embed previewing the newest Release, shown on the page and offered as embed code. */
  embedURL?: string;
}

/**
 * A chart's link to its ranking on the Scoreboard (ADR 0055), with how many have played it there. Only a chart the
 * Scoreboard reported has a page there: one nobody has played yet, or any chart while the Scoreboard does not answer,
 * gets no link.
 */
function rankingLink(t: BrowseText, input: TrackPageInput, chart: TrackChart, title: string) {
  const summary = input.chartSummaries?.get(chart.chartFingerprint);
  if (summary === undefined) return nothing;
  return html`${summary.players === 0 ? nothing : html`<span class="text-muted-foreground">${t.players(summary.players)}</span>`}
    <a
      class="underline underline-offset-4"
      href=${scoreboardChartURL(input.scoreboardOrigin, chart.chartFingerprint)}
      aria-label=${t.rankingOf(title)}
      data-ranking
      >${t.ranking}</a
    >`;
}

/** The track's add-on section, only on a track that accepts add-ons: pending reviews and the upload. */
function addOnSection(locale: Locale, trackId: string, input: NonNullable<TrackPageInput['addOns']>) {
  const t = browseText(locale).addOns;
  const author = pageText(locale);
  const base = `/tracks/${trackId}`;
  return html`<section id="add-ons" aria-labelledby="add-ons-heading" class="grid gap-3">
    <h2 id="add-ons-heading" class="text-lg font-semibold">${t.heading}</h2>
    ${
      input.pending.length === 0
        ? nothing
        : html`<ul class="grid gap-2">
            ${input.pending.map(
              (request) =>
                html`<li>
                  <form
                    class="flex flex-wrap items-center gap-2"
                    action=${`${base}/add-ons/${request.id}/review`}
                    method="post"
                    hx-post=${`${base}/add-ons/${request.id}/review`}
                    hx-target=${IN_PLACE_TARGET}
                    hx-select=${IN_PLACE_TARGET}
                    hx-swap=${IN_PLACE_SWAP}
                  >
                    <input type="hidden" name="generation" value=${String(request.generation)} />
                    <span class="text-sm">${request.title} · ${request.author}</span>
                    <button
                      class="btn"
                      data-size="sm"
                      data-variant="outline"
                      type="submit"
                      formaction=${`${base}/add-ons/${request.id}/try`}
                      formtarget="_blank"
                    >
                      ${actionIcon('Play')} ${author.prepare.tryIt}
                    </button>
                    <button class="btn" data-size="sm" name="decision" value="approved" type="submit">
                      ${actionIcon('Check')} ${t.approve}
                    </button>
                    <button
                      class="btn"
                      data-size="sm"
                      data-variant="outline"
                      name="decision"
                      value="rejected"
                      type="submit"
                    >
                      ${actionIcon('X')} ${t.reject}
                    </button>
                  </form>
                </li>`,
            )}
          </ul>`
    }
    <p class="text-muted-foreground text-sm">${t.lead} ${t.policies[input.policy]}</p>
    ${
      input.publisherId === undefined
        ? html`<a class="text-sm font-medium underline underline-offset-4" href=${accountSignInPath(`${base}#add-ons`)}
            >${t.signIn}</a
          >`
        : html`${uploadControls(author, { publisherId: input.publisherId, termsVersion: input.termsVersion, addOnTrackId: trackId })}
          ${termsNote(author, author.termsNote)}`
    }
  </section>`;
}

/** The iframe that embeds `src`, as the track page offers it to other sites. */
export function embedCode(src: string, title: string): string {
  const escaped = (text: string) =>
    text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<iframe src="${escaped(src)}" title="${escaped(title)}" width="854" height="480" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
}

/** The embedded preview of a track's newest Release, with the code that embeds it elsewhere. */
function embedPreview(t: BrowseText, title: string, src: string): TemplateResult {
  return html`<section class="grid gap-2" aria-labelledby="preview-heading">
    <h2 class="text-lg font-semibold" id="preview-heading">${t.preview}</h2>
    ${playEmbedFrame(src, t.previewTitle(title))}
    <details class="text-sm" open>
      <summary class="cursor-pointer">${t.embedCode}</summary>
      <p class="text-muted-foreground my-2">${t.embedLead}</p>
      <textarea class="textarea font-mono text-xs" readonly rows="3" aria-label=${t.embedCode}>
${embedCode(src, t.previewTitle(title))}</textarea>
    </details>
  </section>`;
}

/**
 * A track's page under its Publisher (section 3.5): its charts, a link that tries it in Be-Music Play and one that
 * adds it to the library. A track other Publishers deliver too lists each Release apart.
 */
export function trackBody(locale: Locale, input: TrackPageInput): PageContent {
  const t = browseText(locale);
  const shared = packageText(locale);
  const { track } = input;
  const [main] = track.releases;
  const crumbs: PageContent['crumbs'] = [
    { label: t.nav.tracks, href: '/tracks', kind: 'track' },
    {
      label: track.publisher.name,
      artistSlug: track.publisher.slug,
      href: publisherPath(track.publisher),
      kind: track.publisher.kind,
    },
    { label: track.title, kind: 'track' },
  ];
  const body = html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${entityLabel('track', track.title)}</h1>
      <p>
        ${publisherAnchor(track.publisher, input.issuer)} ·
        ${track.artist}${track.genre ? html` <span class="text-muted-foreground">· ${track.genre}</span>` : nothing}
      </p>
      <p class="flex flex-wrap items-center gap-3">
        ${
          main === undefined
            ? nothing
            : html`<a class="btn" href=${input.playURL(main.id)} data-play>${actionIcon('Play')} ${t.tryInPlay}</a>`
        }
        ${
          main?.originalArchive === undefined
            ? nothing
            : html`<a class="btn" data-variant="outline" href=${main.originalArchive.url} download data-original-archive
                >${actionIcon('Download')} ${t.downloadOriginals(formatBytes(main.originalArchive.size))}</a
              >`
        }
        ${
          main?.compactArchive === undefined
            ? nothing
            : html`<a class="btn" data-variant="outline" href=${main.compactArchive.url} download data-compact-archive
                >${actionIcon('Download')} ${t.downloadCompact(formatBytes(main.compactArchive.size))}</a
              >`
        }
        ${libraryButton(locale, input.library)}
      </p>
      <p class="flex flex-wrap items-center gap-3">
        <a class="text-sm" href=${scoreboardCreatorURL(input.scoreboardOrigin, 'track', track.id)}
          >${shared.chartStats}</a
        >
        ${
          input.chartset === undefined
            ? nothing
            : html`<a
                class="text-sm"
                href=${scoreboardChartsetURL(input.scoreboardOrigin, input.chartset.id)}
                data-chartset
                >${t.scoreboardWork}: ${input.chartset.title}</a
              >`
        }
        <a class="text-sm" href=${input.catalogURL}>${shared.catalog}</a>
      </p>
      <p class="text-muted-foreground text-sm">
        ${t.tryLead} ${main?.compactArchive === undefined ? nothing : t.compactLead}
      </p>
    </div>
    ${input.embedURL === undefined ? nothing : embedPreview(t, track.title, input.embedURL)}
    ${
      input.addOns === undefined || input.addOns.policy === 'closed'
        ? nothing
        : addOnSection(locale, track.id, input.addOns)
    }
    ${track.releases.map(
      (release, index) =>
        html`<section class="grid gap-2" aria-labelledby=${`release-${index}-heading`}>
          <h2 class="flex flex-wrap items-center gap-3 text-lg font-semibold" id=${`release-${index}-heading`}>
            ${t.charts}
            <span class="text-muted-foreground text-sm font-normal">${t.revision(release.revision)}</span>
            ${input.proxyUploads?.has(release.id) === true ? proxyUploadBadge(t) : nothing}
            ${
              index === 0
                ? nothing
                : html`<a class="text-sm font-normal" href=${input.playURL(release.id)} data-play>${t.try}</a>`
            }
            ${
              index === 0 || release.originalArchive === undefined
                ? nothing
                : html`<a
                    class="inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4"
                    href=${release.originalArchive.url}
                    download
                    data-original-archive
                    >${actionIcon('Download')} ${t.originals}</a
                  >`
            }
            ${
              index === 0 || release.compactArchive === undefined
                ? nothing
                : html`<a
                    class="inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4"
                    href=${release.compactArchive.url}
                    download
                    data-compact-archive
                    >${actionIcon('Download')} ${t.compact}</a
                  >`
            }
          </h2>
          <p class="text-muted-foreground text-xs">
            ${t.releaseId} <code data-release-id>${release.id}</code> ·
            <a href=${`/report/${release.id}`}>${t.report}</a>
          </p>
          ${compactList(
            t.charts,
            release.charts.map((chart) =>
              compactRow({
                title: chart.title ?? track.title,
                titleHint: chart.title ?? track.title,
                details: [
                  chart.subtitle,
                  chart.mode === null ? null : keysLabel(chart.mode),
                  chart.level === null ? null : `${t.level} ${chart.level}`,
                  chart.bpm === null ? null : `${chart.bpm} ${t.bpm}`,
                ],
                end: html`${rankingLink(t, input, chart, chart.title ?? track.title)}<a
                    class="btn"
                    data-size="icon"
                    href=${input.playURL(release.id, chart.chartId)}
                    data-play
                    aria-label=${t.playChart(chart.title ?? track.title)}
                    data-tooltip=${t.playChart(chart.title ?? track.title)}
                    data-align="end"
                    >${actionIcon('Play')}</a
                  >`,
                extra: html`<details>
                  <summary class="text-muted-foreground cursor-pointer">${t.file}</summary>
                  <div><code class="break-all">${chart.sourcePath}</code></div>
                  <div><code class="break-all">${t.md5} ${chart.md5}</code></div>
                </details>`,
              }),
            ),
          )}
        </section>`,
    )}`;
  return { crumbs, body };
}
