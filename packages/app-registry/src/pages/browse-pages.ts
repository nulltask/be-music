import { actionIcon } from './action-icon.ts';
import { publisherLabel, artistAvatar, teamAvatar } from './publisher-label.ts';
import { compactList, compactRow } from './compact-list.ts';
import { accountSignInPath } from '@be-music/service-auth-client/social-sign-in';
import { type AddOnPolicy } from '../db/schema.ts';
import { libraryButton, type LibraryStatus } from './library-button.ts';
import { sortLinks } from './track-sort-links.ts';
import { chartsInOrder } from '../browse/chart-summary.ts';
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
import type { TrackSort } from '../browse/track-sort.ts';
import type { PackageView } from '../packages/packages.ts';
import type { CourseView } from '../courses/courses.ts';
import type { TableView } from '../tables/tables.ts';
import { formatBytes, formatDate, formatRecent, withValue } from './format.ts';
import { moderatedStudioLink } from './publisher-search.ts';
import { browseText, type BrowseText } from './browse-text.ts';
import { entityIcon, entityLabel, type EntityKind } from './entity-icon.ts';
import type { PageContent } from './layout.ts';
import { listHref, listPagination, type ListState, type PagedList } from './list-pagination.ts';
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
  size?: string;
  label: string;
  href: string;
}

/**
 * The download button of a list row that offers more than one file: a menu of them, named by its tooltip. `id` is
 * unique on the page; it also names the menu's anchor.
 */
function downloadMenu(
  t: BrowseText,
  id: string,
  choices: readonly DownloadChoice[],
  tracks = false,
  collected?: PackageDownloads,
): TemplateResult {
  return popoverTemplate({
    id,
    label: tracks ? t.chooseTrack : t.downloadFormat,
    tooltip: tracks ? t.chooseTrack : t.download,
    tooltipAlign: 'end',
    buttonSize: 'icon',
    buttonVariant: 'outline',
    width: tracks ? 'w-80 max-w-[calc(100vw-2rem)]' : 'w-64',
    className: 'relative inline-flex',
    trigger: actionIcon('Download'),
    content: html`${
        collected === undefined || collected.tracks < 2
          ? nothing
          : html`<div class="mb-1 border-b pb-1">
              <a
                class="hover:bg-muted flex items-center gap-2 rounded-md px-2 py-1.5 font-medium"
                href=${collected.original.url}
                download
                data-package-archive
                ><span class="min-w-0 flex-1 text-left text-sm">${t.downloadAll(collected.tracks)}</span
                ><span class="whitespace-nowrap text-xs text-muted-foreground"
                  >ZIP · ${formatBytes(collected.original.size)}</span
                >${actionIcon('Download')}</a
              >
            </div>`
      }${tracks ? html`<p class="px-2 py-1.5 text-left text-sm font-semibold">${t.downloadTracks}</p>` : nothing}
      <ul class="grid max-h-[50vh] overflow-y-auto" data-download-menu>
        ${choices.map(
          (choice) =>
            html`<li>
              <a class="hover:bg-muted flex items-center gap-2 rounded-md px-2 py-1.5" href=${choice.href} download
                >${choice.size === undefined ? choice.label : html`<span class="min-w-0 flex-1 text-left text-sm wrap-anywhere">${choice.label}</span><span class="whitespace-nowrap text-xs text-muted-foreground">ZIP · ${choice.size}</span>${actionIcon('Download')}`}</a
              >
            </li>`,
        )}
      </ul>`,
  });
}

/** Package rows show a caption on larger screens. */
function addButton(label: string, href: string, caption?: string): TemplateResult {
  return html`<a
    class=${caption ? 'btn max-sm:px-0! sm:w-auto! sm:px-3!' : 'btn'}
    data-size="icon"
    data-variant=${caption ? nothing : 'outline'}
    href=${href}
    aria-label=${label}
    data-tooltip=${label}
    data-align="end"
    data-library="add"
    >${actionIcon('Plus')}${caption ? html`<span class="hidden sm:inline">${caption}</span>` : nothing}</a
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
  packageState?: 'added' | 'available',
): TemplateResult {
  const archive = track.archives?.originalArchive ?? track.archives?.compactArchive;
  const downloadLabel =
    archive === undefined
      ? undefined
      : packageState
        ? t.downloadSingle(formatBytes(archive.size), track.archives?.originalArchive !== archive)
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
  }${packageState === 'added' ? html`<button type="button" class="btn" data-variant="secondary" data-size="icon" data-library="in" aria-disabled="true" aria-label=${t.includedTrack} data-tooltip=${t.includedTrack} data-align="end">${actionIcon('Check')}</button>` : addButton(packageState ? t.addSingle : t.addTrack, track.addURL)}${playButton(packageState ? t.playSingle : t.tryInPlay, track.tryURL, t.playLabel)}`;
}

/** A row's button that opens what it lists in Be-Music Play. */
function playButton(label: string, href: string, caption?: string): TemplateResult {
  return html`<a
    class=${caption ? 'btn max-sm:px-0! sm:w-22!' : 'btn'}
    data-size="icon"
    href=${href}
    data-play
    aria-label=${label}
    data-tooltip=${label}
    data-align="end"
    >${actionIcon('Play')}${caption ? html`<span class="hidden sm:inline">${caption}</span>` : nothing}</a
  >`;
}

interface ListPage extends ListState {
  path: string;
  /** What the list holds, for the icon beside its heading. */
  kind: EntityKind;
  heading: string;
  lead: string;
  searchLabel: string;
  totalLabel?: string;
  /** The list's own parameters, which a new search keeps. */
  more?: Readonly<Record<string, string>>;
  sorting?: TemplateResult;
  pagination?: TemplateResult | typeof nothing;
  /** The list of results, or `undefined` when there are none. */
  results: TemplateResult | undefined;
}

function listBody(t: BrowseText, input: ListPage): TemplateResult {
  const wideSearch = input.kind === 'track' || input.kind === 'package' || input.kind === 'artist';
  return html`<div class="grid gap-2">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h1 class="text-2xl font-semibold tracking-tight">${entityLabel(input.kind, input.heading)}</h1>
        ${input.totalLabel === undefined ? nothing : html`<span class="text-muted-foreground text-sm tabular-nums">${input.totalLabel}</span>`}
      </div>
      <p class="text-muted-foreground text-sm">${input.lead}</p>
      <form
        class=${wideSearch ? 'grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2' : 'flex flex-wrap items-center gap-2'}
        method="get"
        action=${input.path}
        role="search"
      >
        ${Object.entries(input.more ?? {}).map(([name, value]) => html`<input type="hidden" name=${name} value=${value} />`)}
        ${input.kind === 'track' ? html`<label for="list-search" class="col-span-2 text-sm sm:hidden">${input.searchLabel}</label>` : nothing}
        <input
          id="list-search"
          class=${input.kind === 'track' ? 'input h-10 w-full min-w-0 max-sm:placeholder:text-transparent' : wideSearch ? 'input h-10 w-full min-w-0' : 'input max-w-sm'}
          type="search"
          name="q"
          maxlength="64"
          value=${input.q ?? ''}
          aria-label=${input.searchLabel}
          placeholder=${input.searchLabel}
        />
        <button class=${wideSearch ? 'btn h-10' : 'btn'} type="submit">${actionIcon('Search')} ${t.search}</button>
      </form>
      ${input.sorting ?? nothing}
    </div>
    ${input.results ?? html`<p class="text-muted-foreground" role="status">${t.noResults}</p>`}
    ${
      input.pagination ??
      (input.paged || input.nextCursor !== null
        ? html`<p class="flex flex-wrap gap-4 text-sm">
            ${input.paged ? html`<a href=${listHref(input.path, input.q)}>${t.first}</a>` : nothing}
            ${
              input.nextCursor === null
                ? nothing
                : html`<a href=${listHref(input.path, input.q, input.nextCursor)} rel="next">${t.next}</a>`
            }
          </p>`
        : nothing)
    }`;
}

export const publisherAnchor = (publisher: Pick<PublisherLink, 'kind' | 'slug' | 'name'>, issuer?: string) =>
  html`<a class="inline-flex max-w-full align-bottom" href=${publisherPath(publisher)}
    >${publisherLabel(publisher, issuer)}</a
  >`;

/** Maximum number of linked member avatars in a Team row. */
export const LISTED_MEMBER_AVATARS = 5;

/** A Team's members in a list row: their avatars, overlapping, each a link to the Artist's page. */
function memberAvatars(t: BrowseText, members: readonly ArtistLink[]): TemplateResult {
  const shown = members.slice(0, LISTED_MEMBER_AVATARS);

  return html`<span class="hidden items-center sm:flex" role="list" aria-label=${t.members} data-team-members>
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
  </span>`;
}

/** An Artist's or Team's row in a list: its handle, a Team's members and how many tracks it lists, if any. */
export function artistRow(locale: Locale, artist: PublisherListing, issuer?: string): TemplateResult {
  const t = browseText(locale);
  return compactRow({
    avatar:
      artist.kind === 'team'
        ? teamAvatar(artist, 40)
        : artistAvatar({ name: artist.name, avatarURL: artistAvatarURL(issuer, artist.slug) }, 40),
    title: html`<span
      class="inline-flex max-w-full items-center gap-1.5 align-bottom font-semibold"
      data-entity=${artist.kind}
    >
      <span class="truncate">${artist.name}</span>
      ${artist.kind === 'team' ? html`<span class="badge shrink-0" data-variant="secondary">${t.teamBadge}</span>` : nothing}
    </span>`,
    href: publisherPath(artist),
    titleHint: artist.name,
    details: [
      artist.kind === 'artist'
        ? html`<a href=${'/users/' + encodeURIComponent(artist.slug)}>@${artist.slug}</a>`
        : `@${artist.slug}`,
    ],
    end: html`<span
      class="flex flex-col-reverse items-end gap-1 whitespace-nowrap tabular-nums sm:flex-row sm:items-center sm:gap-3"
    >
      ${artist.members?.length ? html`${memberAvatars(t, artist.members)}<span class="text-muted-foreground">${t.memberCount(artist.members.length)}</span>` : nothing}
      ${artist.tracks === 0 ? nothing : html`<span class="badge" data-variant="outline">${t.count.tracks(artist.tracks)}</span>`}
    </span>`,
  });
}

export function artistsBody(locale: Locale, input: PagedList & { items: PublisherListing[] }): TemplateResult {
  const t = browseText(locale);
  return listBody(t, {
    ...input,
    path: '/artists',
    kind: 'artist',
    heading: t.artists,
    pagination: listPagination(t, input, '/artists'),
    lead: t.artistsLead,
    totalLabel: t.creatorTotal(input.total, input.q !== undefined),
    searchLabel: t.searchLabel.artists,
    results:
      input.items.length === 0
        ? emptyList(t, input, '/artists')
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

/** A track with its playback, library and optional download actions. */
export type TrackRowItem = TrackListing & {
  addURL: string;
  tryURL: string;
  archives?: TrackRowArchives;
  proxyUpload?: boolean;
};

function chartBadges(summary: ChartSummary | undefined) {
  const level = summary?.level;
  const modes = summary?.modes ?? [];
  return html`
    ${modes.map((mode) => html`<span class="badge" data-variant="secondary">${keysLabel(mode)}</span>`)}
    ${level ? html`<span class="badge" data-variant="outline">${'Lv. ' + (level.min === level.max ? level.min : `${level.min}–${level.max}`)}</span>` : nothing}
  `;
}

/** `dated` says which time the row shows: the publication, or for a list in that order when the files last changed. */
export function trackRow(
  locale: Locale,
  track: TrackRowItem,
  issuer?: string,
  dated: 'published' | 'modified' = 'published',
): TemplateResult {
  const t = browseText(locale);
  const date = (dated === 'modified' ? track.filesModifiedAt : null) ?? track.publishedAt;
  const publisher = publisherAnchor(track.publisher, issuer);
  const separate = track.proxyUpload === true || track.artist.trim() !== track.publisher.name.trim();

  return compactRow({
    title: entityLabel('track', track.title),
    href: trackPath(track.publisher, track.id),
    titleHint: track.title,
    metadata: html`<div
        class="text-muted-foreground flex flex-wrap items-center gap-x-1.5 text-xs leading-5 wrap-anywhere"
        data-row-details
      >
        ${track.proxyUpload ? proxyUploadRowBadge(t, 'details') : nothing} ${separate ? track.artist : publisher}
        ${track.genre ? html`<span aria-hidden="true">·</span><span>${track.genre}</span>` : nothing}
        ${separate ? html`<span class="inline-flex max-w-full items-center gap-1"><span class="shrink-0">${t.publishedBy}</span>${publisher}</span>` : nothing}
      </div>
      <div class="mt-1 flex flex-wrap items-center gap-1 text-xs">
        ${chartBadges(track.charts)}
        <time class="text-muted-foreground ms-auto hidden tabular-nums sm:inline" datetime=${date}
          >${formatRecent(date, locale)}</time
        >
      </div>`,
    end: html`<div class="flex items-center justify-end gap-2 sm:min-w-44">${trackRowActions(t, track)}</div>`,
  });
}

function emptyList(t: BrowseText, input: ListState, path: '/tracks' | '/packages' | '/artists') {
  return input.q === undefined
    ? html`<p role="status" class="text-muted-foreground">
        ${path === '/artists' ? t.creatorEmpty : path === '/tracks' ? t.trackEmpty : t.packageEmpty}
      </p>`
    : html`<div role="status" class="grid justify-items-center gap-2 py-8 text-center">
        <span class="text-muted-foreground">${actionIcon('SearchX')}</span>
        <p class="font-semibold">
          ${path === '/artists' ? t.creatorMissing : path === '/tracks' ? t.trackMissing : t.packageMissing}
        </p>
        <p class="text-muted-foreground text-sm">${path === '/artists' ? t.retryCreators : t.retryTracks}</p>
        <a class="btn mt-2" data-variant="outline" href=${path}>${t.clearTracks}</a>
      </div>`;
}

/** `/tracks`: every public track, newest first or in the order chosen, with a search and a link that tries each one. */
export function tracksBody(
  locale: Locale,
  input: PagedList & { items: TrackRowItem[]; sort?: TrackSort | undefined },
): TemplateResult {
  const t = browseText(locale);
  const { sort } = input;
  const sorted = { ...input, ...(sort === undefined ? {} : { more: { sort } }) };
  return listBody(t, {
    ...sorted,
    path: '/tracks',
    kind: 'track',
    heading: t.tracks,
    pagination: listPagination(t, sorted, '/tracks'),
    ...(input.total > 1 || sort !== undefined
      ? { sorting: sortLinks(t, { path: '/tracks', q: input.q, sort, own: t.sortNewest }) }
      : {}),
    totalLabel: t.trackTotal(input.total, input.q !== undefined),
    lead: t.tracksLead,
    searchLabel: t.searchLabel.tracks,
    results:
      input.items.length === 0
        ? emptyList(t, input, '/tracks')
        : compactList(
            t.tracks,
            input.items.map((track) =>
              trackRow(locale, track, input.issuer, sort === undefined ? 'published' : 'modified'),
            ),
          ),
  });
}

/** The ZIPs that hold all the tracks of a Package anyone may download. */
export interface PackageDownloads {
  /** How many tracks they hold. */
  tracks: number;
  original: { url: string; size: number };
  /** The compact version of each track that has one, where any does. */
  compact?: { url: string; size: number };
}

/** What a Package's row in the list offers besides its page. */
export interface PackageRowActions {
  /** The ZIP of all its tracks. */
  collected?: PackageDownloads | undefined;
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

interface PackageRevision {
  revision: number;
  publishedAt: string;
}

function packageDate(locale: Locale, revision: PackageRevision) {
  const t = browseText(locale);
  const date = formatRecent(revision.publishedAt, locale);
  const label = revision.revision === 1 ? t.packagePublished : t.packageUpdated;
  return html`<span class="whitespace-nowrap"
    >${locale === 'ja' ? html`${date} ${label}` : html`${label} ${date}`}</span
  >`;
}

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
  const edition = pkg.currentEdition;
  const owner = ownerAnchor(pkg.owner, issuer, publisherId);
  return compactRow({
    title: html`<span class="inline-flex max-w-full items-center gap-1.5 align-bottom font-semibold">
      ${entityIcon('package')}<span class="truncate">${pkg.title}</span>
      <span class="badge shrink-0" data-variant="secondary">${t.packageTracks(pkg.tracks)}</span>
    </span>`,
    href: `/packages/${pkg.slug}`,
    titleHint: pkg.title,
    metadata: html`<div class="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs leading-5">
      ${owner} ${edition === null ? nothing : packageDate(locale, edition)}
    </div>`,
    end: html`${
      pkg.downloads.length === 0
        ? nothing
        : downloadMenu(t, `download-package-${pkg.id}`, pkg.downloads, true, pkg.collected)
    }${addButton(t.addPackage, pkg.addURL, t.addToLibrary)}`,
  });
}

/** `/packages`: the public Packages, with a search; an author's own follow below. */
export function packageListBody(
  locale: Locale,
  input: PagedList & { items: (PackageView & PackageRowActions)[] },
): TemplateResult {
  const t = browseText(locale);
  const shared = packageText(locale);
  return listBody(t, {
    ...input,
    path: '/packages',
    kind: 'package',
    heading: shared.packages,
    pagination: listPagination(t, input, '/packages'),
    lead: t.packagesLead,
    totalLabel: t.packageTotal(input.total, input.q !== undefined),
    searchLabel: t.searchLabel.packages,
    results:
      input.items.length === 0
        ? emptyList(t, input, '/packages')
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
export function copyButton(
  t: BrowseText,
  value: string,
  label: string = t.copyTableURL,
  manual?: string,
): TemplateResult {
  return html`<button
      type="button"
      class="btn"
      data-size="icon"
      data-variant="outline"
      data-copy=${value}
      data-manual=${manual ?? nothing}
      data-copied=${t.copied}
      aria-label=${label}
      data-tooltip=${label}
      data-align="end"
    >
      ${actionIcon('Copy')}
    </button>
    <span class=${manual ? 'text-xs' : 'sr-only'} role="status" data-copy-status></span>`;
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

/** A track as a public page lists it: where its page is and the link that tries it. */
export interface PublicEntry {
  inLibrary?: boolean;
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
  /** When the Release's files last changed, for a list in that order. */
  filesModifiedAt?: string | null;
}

/** The subject of a public page: what it is, its name, and where players follow it. */
export interface PublicPageInput {
  issuer?: string | undefined;
  /** The Scoreboard's origin with its trailing slash (`scoreboardOrigin`), for the chart statistics link. */
  scoreboardOrigin: string;
  slug?: string;
  /** The Publisher's Studio as a moderator reads it; only for a moderator. */
  moderatedStudio?: string;
  /** What a Publisher publishes besides its tracks. */
  publications?: {
    packageCount: number;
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
  packageRevision?: PackageRevision;
  library: LibraryStatus;
  catalogURL: string;
  bemuseURL?: string;
  /** The ZIPs of all the tracks of a Package. */
  collected?: PackageDownloads | undefined;
  /** A Package's Be-Music Play embed listing every entry, shown on the page and offered as embed code. */
  embedURL?: string;
  /** The order of a Publisher's tracks, when one other than the publication's was chosen. */
  sort?: TrackSort | undefined;
  entries: PublicEntry[];
}

function packageTrackList(locale: Locale, input: PublicPageInput) {
  const t = browseText(locale);
  const count = input.entries.length;
  const digits = Math.max(2, String(count).length);
  const rows = input.entries.map((entry, index) => {
    const publisher = entry.publisher ? publisherAnchor(entry.publisher, input.issuer) : entry.publisherName;
    const separate = entry.proxyUpload === true || entry.artist.trim() !== entry.publisherName.trim();
    return compactRow({
      title: html`<span class="inline-block w-8 text-muted-foreground tabular-nums"
          >${String(index + 1).padStart(digits, '0')}</span
        ><span class="font-semibold">${entry.title}</span>`,
      titleHint: entry.title,
      href: entry.href,
      metadata: html`<div class="ms-8 grid min-w-0 gap-1 text-xs">
        <div
          class="flex flex-wrap items-center gap-x-1.5 text-muted-foreground leading-5 wrap-anywhere"
          data-row-details
        >
          ${entry.proxyUpload ? proxyUploadRowBadge(t, 'details') : nothing} ${separate ? entry.artist : publisher}
          ${separate ? html`<span class="inline-flex max-w-full items-center gap-1"><span class="shrink-0">${t.publishedBy}</span>${publisher}</span>` : nothing}
        </div>
        <div class="flex flex-wrap items-center gap-1">${chartBadges(entry.charts)}</div>
      </div>`,
      end: trackRowActions(t, entry, entry.inLibrary ? 'added' : 'available'),
    });
  });
  return html`<section
    id="tracks"
    aria-labelledby="package-tracks-heading"
    class="grid min-w-0 grid-cols-1 gap-2 scroll-mt-32"
  >
    <div class="flex items-baseline justify-between gap-2">
      <h2 id="package-tracks-heading" class="text-lg font-semibold">${t.includedTracks}</h2>
      <span class="text-muted-foreground text-sm tabular-nums">${t.packageTracks(count)}</span>
    </div>
    ${input.library.reasons.length === 0 ? html`<p class="text-muted-foreground text-sm">${packageText(locale).playLead}</p>` : nothing}
    ${compactList(t.includedTracks, rows)}
  </section>`;
}

function collectionCatalogs(locale: Locale, input: PublicPageInput) {
  const t = packageText(locale);
  const row = (name: string, url: string) =>
    html`<div
      data-catalog-row
      class=${input.kind === 'package' ? 'grid min-w-0 grid-cols-1 gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center' : 'grid min-w-0 grid-cols-1 gap-2 py-3'}
    >
      <label class="grid min-w-0 gap-1 font-medium"
        >${name}
        <input readonly class="input w-full min-w-0 font-mono text-xs" value=${url} />
      </label>
      <div class="flex items-center gap-2 sm:self-end">
        <registry-embed-copy
          class="flex flex-wrap items-center gap-2 sm:max-w-56"
          data-label=${t.copyURL}
          data-copied=${browseText(locale).copied}
          data-failed=${t.manualURL}
        ></registry-embed-copy>
        <a
          class="btn"
          data-size="icon"
          data-variant="outline"
          href=${url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label=${t.openCatalog(name)}
          data-tooltip=${t.openCatalog(name)}
          data-align="end"
          >${actionIcon('ExternalLink')}</a
        >
      </div>
    </div>`;
  return html`<details class="min-w-0 text-sm">
    <summary class="cursor-pointer font-medium">${t.externalPlayers}</summary>
    <p class="mt-2 text-muted-foreground">${input.kind === 'package' ? t.externalLead : t.creatorExternalLead}</p>
    <div class="divide-y">
      ${row(t.nativeCatalog, input.catalogURL)}${input.bemuseURL === undefined ? nothing : row(t.bemuse, input.bemuseURL)}
    </div>
  </details>`;
}

/** The button of a Package's page that downloads all its tracks at once: a choice of formats where it has two. */
function packageDownload(t: BrowseText, { tracks, original, compact }: PackageDownloads) {
  const label = html`${actionIcon('Download')} ${t.downloadAll(tracks)}`;
  if (compact === undefined) {
    return html`<a class="btn max-sm:w-full" data-variant="outline" href=${original.url} download data-package-archive
      >${label} (${formatBytes(original.size)})</a
    >`;
  }
  return popoverTemplate({
    id: 'package-download',
    label: t.downloadFormat,
    buttonVariant: 'outline',
    className: 'relative max-sm:w-full [&>button]:h-9 max-sm:[&>button]:w-full',
    trigger: html`${label} ${actionIcon('ChevronDown')}`,
    width: 'w-72 max-w-[calc(100vw-2rem)]',
    content: html`<ul class="grid" data-download-menu>
      ${archiveChoice(t, original, 'original')}${archiveChoice(t, compact, 'compact')}
    </ul>`,
  });
}

function collectionLibrary(
  locale: Locale,
  library: LibraryStatus,
  kind: 'creator' | 'package',
  download?: { collected: PackageDownloads; listed: number },
) {
  const creator = kind === 'creator';
  const t = packageText(locale);
  const browse = browseText(locale);
  const added = library.reasons.length > 0;
  const add = html`<a
    class=${creator ? 'btn w-full h-auto min-h-10 whitespace-normal' : 'btn w-fit max-sm:w-full'}
    href=${library.addURL}
    data-variant=${added ? 'secondary' : nothing}
    data-library=${added ? 'in' : 'add'}
    data-tooltip=${added ? t.added : creator ? t.creatorTooltip : browse.addPackage}
    data-side="bottom"
  >
    ${actionIcon(added ? 'Check' : 'Plus')} ${added ? t.added : t.addAll}
  </a>`;
  return html`<div class="grid gap-2 py-2">
    ${download === undefined ? add : html`<div class="flex flex-wrap items-center gap-2">${add}${packageDownload(browse, download.collected)}</div>`}
    <p class="text-muted-foreground text-sm">
      ${added ? (creator ? t.creatorAddedLead : t.addedLead) : creator ? t.creatorAddLead : t.addLead}
    </p>
    ${
      download === undefined || download.collected.tracks >= download.listed
        ? nothing
        : html`<p class="text-muted-foreground text-sm" data-package-archive-partial>
            ${browse.downloadPartial(download.collected.tracks, download.listed)}
          </p>`
    }
  </div>`;
}

function creatorHeading(t: BrowseText, input: PublicPageInput, slug: string) {
  const tracks = new Set(input.entries.map((entry) => entry.trackId)).size;
  return html`<div class="flex min-w-0 items-center gap-3">
      <span class="shrink-0">
        ${input.kind === 'team' ? teamAvatar({ slug }, 72) : artistAvatar({ name: input.name, avatarURL: artistAvatarURL(input.issuer, slug) }, 72)}
      </span>
      <div class="min-w-0">
        <h1 id="profile-name" class="text-2xl font-semibold tracking-tight">${input.name}</h1>
        ${
          input.kind === 'artist'
            ? html`<a class="text-muted-foreground text-sm" href=${'/users/' + encodeURIComponent(slug)}
                >@${input.slug}</a
              >`
            : /^[0-9a-f-]{36}$/.test(slug)
              ? nothing
              : html`<span class="text-muted-foreground text-sm">@${input.slug}</span>`
        }
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2 tabular-nums" data-publication-counts>
      <span class="badge" data-variant="secondary">${t.profileTracks(tracks)}</span>
      <span class="badge" data-variant="secondary">${t.profilePackages(input.publications?.packageCount ?? 0)}</span>
    </div>`;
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
  const summary = html`<div
    class=${profile ? 'grid min-w-0 grid-cols-1 gap-4 wrap-anywhere' : 'grid min-w-0 grid-cols-1 gap-2 wrap-anywhere'}
  >
    ${
      profile
        ? creatorHeading(browse, input, input.slug!)
        : html`<h1 class="text-2xl font-semibold tracking-tight">${entityLabel(input.kind, input.name)}</h1>`
    }
    ${input.owner ? publisherAnchor(input.owner, input.issuer) : nothing}
    ${
      input.packageRevision === undefined
        ? nothing
        : html`<div class="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <span class="badge" data-variant="secondary">${browse.packageTracks(input.entries.length)}</span>
            <span class="badge" data-variant="outline">${t.revision(input.packageRevision.revision)}</span>
            ${packageDate(locale, input.packageRevision)}
          </div>`
    }
    ${input.description ? html`<p class="whitespace-pre-wrap">${input.description}</p>` : nothing}
    ${profile ? collectionLibrary(locale, input.library, 'creator') : nothing}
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
      input.links === undefined || input.links.length === 0
        ? nothing
        : html`<ul class="grid min-w-0 grid-cols-1 gap-2 text-sm" aria-label=${browse.links}>
            ${input.links.map(
              (link) =>
                html`<li>
                  <a
                    class="inline-flex max-w-full items-start gap-2"
                    href=${link}
                    rel="nofollow ugc noopener noreferrer"
                    target="_blank"
                    ><span class="mt-0.5 shrink-0">${actionIcon('ExternalLink')}</span
                    ><span class="break-all">${link.replace(/^https:\/\//, '')}</span></a
                  >
                </li>`,
            )}
          </ul>`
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
    ${
      pkg
        ? html`${collectionLibrary(locale, input.library, 'package', input.collected && { collected: input.collected, listed: input.entries.length })}${collectionCatalogs(locale, input)}`
        : html` <p class="flex flex-wrap items-center gap-3">
              ${profile ? nothing : libraryButton(locale, input.library)}
              <a
                class="inline-flex items-center gap-1.5 text-sm [&>svg]:shrink-0"
                href=${scoreboardCreatorURL(input.scoreboardOrigin, input.kind as 'artist' | 'team', input.id)}
                >${actionIcon('ChartColumn')} ${browse.playStats} ${actionIcon('ExternalLink')}</a
              >
              ${moderatedStudioLink(locale, input.moderatedStudio)}
            </p>
            ${collectionCatalogs(locale, input)}
            ${profile ? nothing : html`<p class="text-muted-foreground text-sm">${t.libraryLead} ${browse.tryLead}</p>`}`
    }
  </div>`;
  const tracks = html` ${input.slug && input.entries.length ? html`<h2 class="font-semibold">${browse.tracks} · ${input.entries.length}</h2>` : nothing}
  ${profile && input.entries.length > 1 ? sortLinks(browse, { path: publisherPath({ kind: input.kind as 'artist' | 'team', slug: input.slug! }), sort: input.sort, own: browse.sortPublished }) : nothing}
  ${input.embedURL === undefined ? nothing : embedPreview(browse, input.name, input.embedURL, 'package')}
  ${
    input.entries.length === 0
      ? html`<p class="text-muted-foreground">${t.nothingListed}</p>`
      : pkg
        ? packageTrackList(locale, input)
        : compactList(
            browse.tracks,
            input.entries.map((entry) =>
              compactRow({
                title: entityLabel('track', entry.title),
                href: entry.href,
                titleHint: entry.title,
                details: [
                  entry.proxyUpload === true
                    ? html`${proxyUploadRowBadge(browse, 'details')}${entry.artist}`
                    : entry.artist,
                  ...chartSummaryDetails(browse, entry.charts),
                  input.sort !== undefined && entry.filesModifiedAt
                    ? formatRecent(entry.filesModifiedAt, locale)
                    : null,
                  entry.publisher ? publisherAnchor(entry.publisher, input.issuer) : null,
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
        <aside
          aria-labelledby="profile-name"
          class="min-w-0 border-b pb-6 md:sticky md:top-36 md:-m-1 md:max-h-[calc(100dvh-10rem)] md:overflow-x-hidden md:overflow-y-auto md:border-r md:border-b-0 md:p-1 md:pr-6 [&_[data-tooltip]]:before:max-w-full [&_[data-tooltip]]:before:whitespace-normal"
        >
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
    intakePaused: boolean;
    manage: boolean;
    termsVersion: string;
    publisherId: string | undefined;
    pending: { id: string; generation: number; title: string; author: string }[];
  };
  /** Adding the track to the library, and why it is there already. */
  library: LibraryStatus;
  /** The Releases a licensed distributor uploaded on the rights holder's behalf. */
  proxyUploads?: ReadonlySet<string>;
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
  if (input.intakePaused && input.pending.length === 0) return nothing;
  const approval = input.policy === 'approval';
  return html`<div id="add-ons" class="grid min-w-0 grid-cols-1 gap-3 scroll-mt-32">
    ${
      input.pending.length === 0
        ? nothing
        : html`<h2 class="text-lg font-semibold">${t.reviewHeading}</h2>
            <ul class="grid min-w-0 grid-cols-1 gap-2">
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
    ${
      input.intakePaused
        ? nothing
        : html`<section class="card min-w-0" data-size="sm" aria-labelledby="add-ons-heading">
            <header><h2 id="add-ons-heading" class="text-lg font-semibold">${t.heading}</h2></header>
            <section class="grid min-w-0 grid-cols-1 gap-3">
              <p class="text-sm">${t.lead}</p>
              <p class="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
                <span class="badge" data-variant="secondary">${approval ? t.approval : t.open}</span
                ><span>${approval ? t.approvalNote : t.openNote}</span>
              </p>
              ${
                input.publisherId === undefined
                  ? html`<a class="btn w-fit max-sm:w-full" href=${accountSignInPath(`${base}#add-ons`)}
                      >${actionIcon('Upload')} ${t.signIn}</a
                    >`
                  : html`${uploadControls(author, { publisherId: input.publisherId, termsVersion: input.termsVersion, addOnTrackId: trackId })}
                    ${termsNote(author, author.termsNote)}`
              }
            </section>
          </section>`
    }
  </div>`;
}

/** The iframe that embeds `src`, as the track page offers it to other sites. */
export function embedCode(src: string, title: string): string {
  const escaped = (text: string) =>
    text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<iframe src="${escaped(src)}" title="${escaped(title)}" width="854" height="480" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
}

/** The preview player and embed code for a track or a package. */
function embedPreview(t: BrowseText, title: string, src: string, kind: 'track' | 'package'): TemplateResult {
  return html`<section class="grid min-w-0 grid-cols-1 gap-2" aria-labelledby="preview-heading">
    <h2 class="text-lg font-semibold" id="preview-heading">${kind === 'track' ? t.trackPreview : t.packagePreview}</h2>
    ${kind === 'package' ? html`<p class="text-muted-foreground text-sm">${t.packagePreviewLead}</p>` : nothing}
    ${playEmbedFrame(src, t.previewTitle(title))}
    <details class="min-w-0 text-sm" data-embed-code>
      <summary class="cursor-pointer">
        <span class="inline-flex items-center gap-1.5 align-middle">${actionIcon('CodeXml')} ${t.embedTitle}</span>
      </summary>
      <p class="text-muted-foreground my-2">${kind === 'track' ? t.embedLead : t.packageEmbedLead}</p>
      <textarea class="textarea w-full font-mono text-xs" readonly rows="5" aria-label=${t.embedCode}>
${embedCode(src, t.previewTitle(title))}</textarea>
      <registry-embed-copy
        class="mt-2 flex flex-wrap items-center gap-2"
        data-label=${t.copyEmbed}
        data-copied=${t.copied}
        data-failed=${t.manualEmbed}
      ></registry-embed-copy>
    </details>
  </section>`;
}

/** One format of a download menu: its name, size and what it holds. */
function archiveChoice(t: BrowseText, archive: { url: string; size: number }, format: 'original' | 'compact') {
  const original = format === 'original';
  return html`<li>
    <a
      class="hover:bg-muted grid gap-1 rounded-md p-2 text-sm"
      href=${archive.url}
      download
      ?data-original-archive=${original}
      ?data-compact-archive=${!original}
    >
      <span class="flex flex-wrap justify-between gap-1 font-medium"
        >${original ? t.originalLabel : t.compactLabel}<span class="text-muted-foreground text-xs"
          >${formatBytes(archive.size)}</span
        ></span
      >
      <span class="text-muted-foreground text-xs">${original ? t.originalDescription : t.compactDescription}</span>
    </a>
  </li>`;
}

function trackDownload(t: BrowseText, release: PublicTrack['releases'][number]) {
  const { originalArchive: original, compactArchive: compact } = release;
  if (original && compact) {
    return popoverTemplate({
      id: 'track-download',
      label: t.downloadFormat,
      buttonVariant: 'outline',
      className: 'relative max-sm:w-full [&>button]:h-9 max-sm:[&>button]:w-full',
      trigger: html`${actionIcon('Download')} ${t.download} ${actionIcon('ChevronDown')}`,
      width: 'w-72 max-w-[calc(100vw-2rem)]',
      content: html`<ul class="grid" data-download-menu>
        ${archiveChoice(t, original, 'original')}${archiveChoice(t, compact, 'compact')}
      </ul>`,
    });
  }
  const archive = original ?? compact;
  if (!archive) return nothing;
  return html`<a
    class="btn"
    data-variant="outline"
    href=${archive.url}
    download
    ?data-original-archive=${!!original}
    ?data-compact-archive=${!!compact}
  >
    ${actionIcon('Download')}
    ${original ? t.downloadOriginals(formatBytes(archive.size)) : t.downloadCompact(formatBytes(archive.size))}
  </a>`;
}

/**
 * A track's page under its Publisher (section 3.5): its charts, a link that tries it in Be-Music Play and one that
 * adds it to the library. A track other Publishers deliver too lists each Release apart.
 */
export function trackBody(locale: Locale, input: TrackPageInput): PageContent {
  const t = browseText(locale);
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
  const separate = track.artist.trim() !== track.publisher.name.trim() || (main && input.proxyUploads?.has(main.id));
  const publisher = publisherAnchor(track.publisher, input.issuer);
  const body = html`<div class="grid min-w-0 grid-cols-1 gap-2">
      <h1 class="text-3xl font-semibold tracking-tight wrap-anywhere">${entityLabel('track', track.title)}</h1>
      <p class="flex flex-wrap items-center gap-x-2 wrap-anywhere">
        ${separate ? track.artist : publisher}
        ${track.genre ? html`<span class="text-muted-foreground">· ${track.genre}</span>` : nothing}
      </p>
      ${separate ? html`<p class="flex items-center gap-2 text-sm">${t.publishedBy} ${publisher}</p>` : nothing}
      ${
        main
          ? html` <div class="flex flex-wrap items-center gap-1.5">
                ${chartBadges(main.summary)}
                ${main.bpm ? html`<span class="badge" data-variant="outline">${main.bpm} ${t.bpm}</span>` : nothing}
              </div>
              <p class="text-muted-foreground mb-2 text-sm">
                <time datetime=${main.publishedAt}
                  >${t.publishedOn(new Intl.DateTimeFormat(locale === 'ja' ? 'ja-JP' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(main.publishedAt)))}</time
                >
                ${main.filesModifiedAt === null ? nothing : html`· ${withValue(t.filesModifiedOn, formatDate(main.filesModifiedAt, locale, true))}`}
                · ${t.chartCount(main.charts.length)}
              </p>`
          : nothing
      }
      <div class="flex flex-wrap items-center gap-3 max-sm:[&>.btn]:w-full">
        ${
          main === undefined
            ? nothing
            : html`<a class="btn" href=${input.playURL(main.id)} data-play>${actionIcon('Play')} ${t.tryInPlay}</a>`
        }
        ${libraryButton(locale, input.library)} ${main ? trackDownload(t, main) : nothing}
      </div>
      <p class="text-muted-foreground text-sm">${t.trackPlayLead}</p>
      ${main?.originalArchive && !main.compactArchive ? html`<p class="text-muted-foreground text-sm">${t.originalDescription}</p>` : nothing}
      ${
        main?.compactArchive
          ? html` ${main.originalArchive ? nothing : html`<p class="text-muted-foreground text-sm">${t.compactDescription}</p>`}
              <details class="text-sm">
                <summary class="cursor-pointer">${t.compactDetails}</summary>
                <p class="text-muted-foreground mt-1">${t.compactLead}</p>
              </details>`
          : nothing
      }
      <p class="flex flex-wrap items-center gap-3">
        <a
          class="inline-flex items-center gap-1.5 text-sm"
          href=${scoreboardCreatorURL(input.scoreboardOrigin, 'track', track.id)}
          >${actionIcon('ChartColumn')} ${t.playStats} ${actionIcon('ExternalLink')}</a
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
      </p>
    </div>
    ${input.embedURL === undefined ? nothing : embedPreview(t, track.title, input.embedURL, 'track')}
    ${track.releases.map(
      (release, index) =>
        html`<section class="grid min-w-0 grid-cols-1 gap-2" aria-labelledby=${`release-${index}-heading`}>
          <h2 class="flex flex-wrap items-center gap-3 text-lg font-semibold" id=${`release-${index}-heading`}>
            ${t.charts} ${input.proxyUploads?.has(release.id) === true ? proxyUploadBadge(t) : nothing}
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
            <span class="ml-auto text-muted-foreground text-sm font-normal"
              >${t.chartCount(release.charts.length)}</span
            >
          </h2>
          <ul class="divide-y rounded-xl border px-4 text-sm" aria-label=${t.charts}>
            ${chartsInOrder(release.charts, ({ sourcePath }) => sourcePath).map((chart) => {
              const title = chart.title ?? track.title;
              return html`<li
                class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_5rem_5rem_6rem_auto]"
              >
                <div class="min-w-0 wrap-anywhere font-medium">
                  ${title}
                  ${chart.subtitle ? html`<span class="text-muted-foreground font-normal">${chart.subtitle}</span>` : nothing}
                </div>
                <div class="flex flex-wrap items-center gap-2 sm:contents">
                  <span
                    >${chart.mode === null ? nothing : html`<span class="badge" data-variant="secondary">${keysLabel(chart.mode)}</span>`}</span
                  >
                  <span
                    >${chart.level === null ? nothing : html`<span class="badge" data-variant="outline">${t.chartLevel} ${chart.level}</span>`}</span
                  >
                  <span class="text-muted-foreground text-xs"
                    >${chart.bpm === null ? nothing : `${chart.bpm} ${t.bpm}`}</span
                  >
                </div>
                <div class="max-sm:col-start-2 max-sm:row-start-1 max-sm:row-span-2">
                  ${chart.playable ? playButton(t.playChart(title), input.playURL(release.id, chart.chartId), t.playLabel) : nothing}
                </div>
                <div class="col-span-full flex flex-wrap items-start gap-x-3 text-muted-foreground text-xs">
                  <details class="min-w-0">
                    <summary class="cursor-pointer">${t.file}</summary>
                    <div><code class="break-all">${chart.sourcePath}</code></div>
                    <div><code class="break-all">${t.md5} ${chart.md5}</code></div>
                  </details>
                  ${rankingLink(t, input, chart, title)}
                </div>
              </li>`;
            })}
          </ul>
          <div class="flex items-start justify-between gap-3 text-muted-foreground text-sm">
            <details class="min-w-0">
              <summary class="cursor-pointer">${t.releaseInfo}</summary>
              <p class="mt-2">${t.revision(release.revision)}</p>
              <div class="flex flex-wrap items-center gap-2">
                ${t.releaseId}
                <span class="break-all"><code data-release-id>${release.id}</code></span>
                ${copyButton(t, release.id, t.copyReleaseId, t.manualReleaseId)}
              </div>
            </details>
            <a class="inline-flex shrink-0 items-center gap-1.5 hover:underline" href=${`/report/${release.id}`}
              >${actionIcon('Flag')} ${t.report}</a
            >
          </div>
        </section>`,
    )}
    ${
      input.addOns === undefined || input.addOns.policy === 'closed'
        ? nothing
        : addOnSection(locale, track.id, input.addOns)
    }`;
  return { crumbs, body };
}
