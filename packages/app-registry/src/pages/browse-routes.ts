import { readIntake } from '../operations/intake.ts';
import { EMBED_JS_HASH } from './client.generated.ts';
import { serviceOrigins } from '@be-music/service-web-theme';
import type { Hono } from 'hono';
import {
  browseArtists,
  browseTracks,
  loadPublicTrack,
  loadPublisherLink,
  embedCatalogURL,
  embedReleaseURL,
  playChartURL,
  playEntryURL,
  playCourseURL,
  publisherPath,
  teamMemberArtists,
  trackPath,
} from '../browse/browse.ts';
import { readNativeCatalog, type CatalogTarget } from '../catalogs/build.ts';
import { contentOriginOf } from '../releases/publish.ts';
import { proxyUploadedReleases, releaseArchives } from '../releases/read.ts';
import { loadPackageBySlug, loadPublisherBySlug, packageListedReleases } from '../packages/listing.ts';
import { packageTrackArchives } from '../packages/archive.ts';
import { searchPackages, type PackageView } from '../packages/packages.ts';
import { searchCourses, type CourseView } from '../courses/courses.ts';
import { searchTables } from '../tables/tables.ts';
import { MAX_PAGE_SIZE } from '../publishers/publishers.ts';
import type { TrackListing } from '../browse/browse.ts';
import { isTrackSort, MODIFIED_KEY, sortByModified, type TrackSort } from '../browse/track-sort.ts';
import { filesModifiedAtOf } from '../releases/files-modified.ts';
import { pageSlug } from '../browse/page-subject.ts';
import { summarizeCharts } from '../browse/chart-summary.ts';
import { formatBytes } from './format.ts';
import { currentActor, type Actor, type AppContext, type AppEnv } from '../context.ts';
import type { Cell, Row } from '../db/rows.ts';
import { ADD_ON_POLICIES } from '../db/schema.ts';
import { addOnBaseForTrack, pendingAddOns, reviewAddOn, setAddOnPolicy } from '../drafts/add-ons.ts';
import { publisherAllows } from '../drafts/access.ts';
import { termsVersionOf } from '../drafts/rights-model.ts';
import { Problem } from '../http/problem.ts';
import { createAddOnReviewPreview } from '../prepare/preview.ts';
import { isModerator } from '../moderation/moderation.ts';
import { loadPublicArtist } from '../publishers/artists.ts';
import { scoreboardOrigin } from '../http/scoreboard-origin.ts';
import { agreedChartset, scoreboardChartSummaries, scoreboardChartsets } from '../scoreboard/lookups.ts';
import {
  artistsBody,
  chartSummaryDetails,
  publicBody,
  trackBody,
  tracksBody,
  type PackageDownloads,
  type PackageRowActions,
  type TrackRowItem,
} from './browse-pages.ts';
import type { ListState } from './list-pagination.ts';
import type { PublicEntry, PublicPageInput } from './browse-pages.ts';
import { browseText } from './browse-text.ts';
import { moderatedStudioPath } from './layout.ts';
import { packageCard, publisherCard, trackCard, type PageCardOf } from './link-cards.ts';
import { previewFacts } from './link-preview.ts';
import type { LibraryStatus } from './library-button.ts';
import { libraryReasons, libraryTrackIds, type LibraryTarget } from '../library/contains.ts';
import {
  authorOrSignIn,
  frameFor,
  generationOf,
  idParam,
  listFrame,
  page,
  publicFrame,
  seeOther,
  text,
} from './page-kit.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A slug from the path; 404 when it can be none. */
export function slugParam(c: AppContext): string {
  const slug = pageSlug(c.req.param('slug') ?? '');
  if (slug === undefined) throw new Problem(404, 'not-found', 'No such page.');
  return slug;
}

/** Where Be-Music Play confirms adding a subject to the library (docs/registry-spec.md section 3.5). */
export const libraryAddURL = (c: AppContext, kind: string, id: string) =>
  new URL(`/library/add?type=${kind}&id=${id}`, serviceOrigins(new URL(c.req.url).hostname).play).href;

/**
 * A subject's "Add to library" link, and why the signed-in Account has it in its library already (`libraryReasons`);
 * a visitor or a guest has nothing there.
 */
async function libraryStatus(c: AppContext, actor: Actor | null, target: LibraryTarget): Promise<LibraryStatus> {
  const reasons =
    actor === null || actor.anonymous
      ? []
      : await libraryReasons({ env: c.env, now: c.get('deps').now }, actor.sub, target);
  return { addURL: libraryAddURL(c, target.kind, target.id), reasons };
}

/** Tracks with what their list rows offer: the Play link, the ZIP to download, and whether a distributor uploaded them. */
export async function trackRowItems(c: AppContext, tracks: readonly TrackListing[]): Promise<TrackRowItem[]> {
  const releaseIds = tracks.map((track) => track.releaseId);
  const [archives, proxies] = await Promise.all([releaseArchives(c, releaseIds), proxyUploadedReleases(c, releaseIds)]);
  return tracks.map((track) => {
    const trackArchives = archives.get(track.releaseId);
    return {
      ...track,
      addURL: libraryAddURL(c, 'track', track.id),
      tryURL: playChartURL(c, { releaseId: track.releaseId }),
      ...(trackArchives === undefined ? {} : { archives: trackArchives }),
      proxyUpload: proxies.has(track.releaseId),
    };
  });
}

/** Packages with what their list rows offer: each listed Release's ZIP and the link that follows the Package. */
export async function packageRowItems(
  c: AppContext,
  packages: readonly PackageView[],
): Promise<(PackageView & PackageRowActions)[]> {
  const packageIds = packages.map((pkg) => pkg.id);
  const [listed, collected] = await Promise.all([
    packageListedReleases(c, packageIds),
    packageDownloads(c, packageIds),
  ]);
  const archives = await releaseArchives(
    c,
    [...listed.values()].flat().map((release) => release.releaseId),
  );
  return packages.map((pkg) => ({
    ...pkg,
    addURL: libraryAddURL(c, 'package', pkg.id),
    tracks: listed.get(pkg.id)?.length ?? 0,
    collected: collected.get(pkg.id),
    downloads: (listed.get(pkg.id) ?? []).flatMap((release) => {
      const { originalArchive, compactArchive } = archives.get(release.releaseId) ?? {};
      const archive = originalArchive ?? compactArchive;
      return archive === undefined
        ? []
        : [{ label: release.title, size: formatBytes(archive.size), href: archive.url }];
    }),
  }));
}

/** The ZIPs of all the tracks of each Package that has one anyone may download (section 4.4). */
async function packageDownloads(c: AppContext, packageIds: readonly string[]): Promise<Map<string, PackageDownloads>> {
  const base = `${contentOriginOf(c.env)}/releases/packages`;
  const total = (sizes: number[]) => sizes.reduce((sum, size) => sum + size, 0);
  const found = await packageTrackArchives(c.env.DB, packageIds);
  return new Map(
    [...found].map(([id, tracks]) => [
      id,
      {
        tracks: tracks.length,
        original: { url: `${base}/${id}/original.zip`, size: total(tracks.map((track) => track.original.size)) },
        ...(tracks.some((track) => track.compact !== undefined)
          ? {
              compact: {
                url: `${base}/${id}/compact.zip`,
                size: total(tracks.map((track) => (track.compact ?? track.original).size)),
              },
            }
          : {}),
      },
    ]),
  );
}

/** Courses with the link that follows each one. */
export const courseRowItems = (c: AppContext, courses: readonly CourseView[]) =>
  courses.map((course) => ({
    ...course,
    addURL: libraryAddURL(c, 'course', course.id),
    playURL: playCourseURL(c, course.id),
  }));

/** What a Publisher's page lists besides its tracks: its public Packages, Courses and difficulty tables. */
async function publicationsOf(
  c: AppContext,
  ownerPublisherId: string,
): Promise<NonNullable<PublicPageInput['publications']>> {
  const query = { ownerPublisherId, limit: MAX_PAGE_SIZE };
  const showCoursesAndTables = c.env.SHOW_COURSES_AND_TABLES === 'true';
  const [packages, courses, tables] = await Promise.all([
    searchPackages(c, query, true),
    showCoursesAndTables ? searchCourses(c, query) : { items: [] },
    showCoursesAndTables ? searchTables(c, query) : { items: [] },
  ]);
  return {
    packageCount: packages.total!,
    packages: await packageRowItems(c, packages.items),
    courses: courseRowItems(c, courses.items),
    tables: tables.items,
  };
}

const origin = (c: AppContext) => c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;

/** The visitor, if signed in. A page anyone may read still renders when the session cannot be read. */
export const visitor = (c: AppContext): Promise<Actor | null> => currentActor(c).catch(() => null);

/** The search and paging of a list page, as its query asked for them. */
export function listState(c: AppContext, nextCursor: string | null): ListState & { nextCursor: string | null } {
  const q = c.req.query('q')?.trim();
  return {
    issuer: c.env.AUTH_ISSUER,
    ...(q ? { q } : {}),
    paged: c.req.query('cursor') !== undefined,
    nextCursor,
  };
}

/** The list's `q` and `cursor`; a page takes no other search parameter. */
export function listQuery(c: AppContext): Record<string, string> {
  const query: Record<string, string> = {};
  for (const name of ['q', 'cursor'] as const) {
    const value = c.req.query(name);
    if (value !== undefined && value.trim() !== '') query[name] = value;
  }
  return query;
}

/** The order a page's `sort` names (`TRACK_SORTS`); any other value is the list's own order. */
function sortQuery(c: AppContext): TrackSort | undefined {
  const sort = c.req.query('sort');
  return isTrackSort(sort) ? sort : undefined;
}

/** When the files of each Release last changed, and the time each stands at in an order by it. */
async function modifiedTimes(c: AppContext, releaseIds: readonly string[]) {
  const { results } = await c.env.DB.prepare(
    `select r.id, r.files_modified_at, ${MODIFIED_KEY} as sort_key from releases r
     where r.id in (select value from json_each(?))`,
  )
    .bind(JSON.stringify(releaseIds))
    .all<Row<'releases', 'id' | 'files_modified_at'> & { sort_key: number }>();
  return new Map(results.map((row) => [row.id, row]));
}

export async function catalogEntries(c: AppContext, target: CatalogTarget) {
  const snapshot = await readNativeCatalog({ env: c.env, now: c.get('deps').now }, target);
  return snapshot?.entries ?? [];
}

/** The Publisher a path names by slug; a path that names it by ID, as the API and the catalogs do, leads there. */
async function publisherOfPath(c: AppContext, kind: 'artist' | 'team', slug: string) {
  try {
    return await loadPublisherBySlug(c, kind, slug);
  } catch (error) {
    const byId = UUID.test(slug) ? await loadPublisherLink(c, kind, slug) : undefined;
    if (byId === undefined) throw error;
    return c.redirect(publisherPath(byId), 302);
  }
}

async function publicPage(
  c: AppContext,
  actor: Actor | null,
  input: Omit<PublicPageInput, 'scoreboardOrigin'>,
  meta: {
    path: string;
    listed: boolean;
    facts: (t: ReturnType<typeof browseText>) => (string | null)[];
    card: PageCardOf;
  },
) {
  const viewed = await frameFor(c, actor);
  const frame = publicFrame(c, viewed, {
    path: meta.path,
    listed: meta.listed,
    description: input.description?.trim() || previewFacts(meta.facts(browseText(viewed.locale))),
    card: meta.card(viewed.locale),
  });
  return page(
    c,
    actor === null ? { ...frame, embedScript: `/assets/embed.js?v=${EMBED_JS_HASH}` } : frame,
    input.name,
    publicBody(frame.locale, {
      ...input,
      issuer: c.env.AUTH_ISSUER,
      scoreboardOrigin: scoreboardOrigin(c.env, c.req.url),
    }),
  );
}

/**
 * The public pages (docs/registry-spec.md section 3.5): the lists of Artists and tracks, and the pages of an Artist,
 * a Team, a Package and a track. Anyone reads them; a signed-in Account also sees what it follows
 * already. The lists of Packages, Courses and difficulty tables are mounted with their own routes; none of them
 * shows what the visitor registered, which the author pages under `/studio` list.
 */
export function mountBrowsePages(pages: Hono<AppEnv>): void {
  pages.get('/artists', async (c) => {
    const result = await browseArtists(c, listQuery(c), undefined, true);
    const frame = await frameFor(c, await visitor(c));
    return page(
      c,
      listFrame(c, frame, '/artists', browseText(frame.locale).artistsLead),
      browseText(frame.locale).artists,
      artistsBody(frame.locale, {
        ...listState(c, result.nextCursor),
        items: result.items,
        total: result.total!,
        page: result.page!,
        pages: result.pages!,
        previousCursor: result.previousCursor!,
      }),
    );
  });

  pages.get('/tracks', async (c) => {
    const sort = sortQuery(c);
    const result = await browseTracks(c, { ...listQuery(c), sort }, undefined, true);
    const frame = await frameFor(c, await visitor(c));
    const items = await trackRowItems(c, result.items);
    return page(
      c,
      listFrame(c, frame, '/tracks', browseText(frame.locale).tracksLead),
      browseText(frame.locale).tracks,
      tracksBody(frame.locale, {
        ...listState(c, result.nextCursor),
        sort,
        items,
        total: result.total!,
        page: result.page!,
        pages: result.pages!,
        previousCursor: result.previousCursor!,
      }),
    );
  });

  // A track's own link stays the same when its Publisher's handle changes; its page lives under the Publisher.
  pages.get('/tracks/:id', async (c) => {
    const track = await loadPublicTrack(c, idParam(c));
    return c.redirect(trackPath(track.publisher, track.id), 302);
  });

  pages.post('/tracks/:id/add-on-policy', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const value = text(await c.req.formData(), 'policy');
    const policy = ADD_ON_POLICIES.find((item) => item === value);
    if (policy === undefined) throw new Problem(400, 'invalid-body', 'Choose an add-on policy.');
    await setAddOnPolicy(c, author.actor, id, policy);
    return seeOther(c, `/tracks/${id}#add-ons`);
  });

  pages.post('/tracks/:id/add-ons/:draftId/review', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const draftId = c.req.param('draftId');
    if (!UUID.test(draftId)) throw new Problem(404, 'not-found', 'No such registration.');
    const form = await c.req.formData();
    const decision = text(form, 'decision');
    if (decision !== 'approved' && decision !== 'rejected')
      throw new Problem(400, 'invalid-body', 'Choose a decision.');
    await reviewAddOn(c, author.actor, id, draftId, generationOf(form), decision);
    return seeOther(c, `/tracks/${id}#add-ons`);
  });

  pages.post('/tracks/:id/add-ons/:draftId/try', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const draftId = c.req.param('draftId');
    if (!UUID.test(draftId)) throw new Problem(404, 'not-found', 'No such registration.');
    const generation = generationOf(await c.req.formData());
    const preview = await createAddOnReviewPreview(c, author.actor, idParam(c), draftId, generation);
    return seeOther(c, preview.playURL);
  });

  pages.get('/packages/:slug', (c) => packagePage(c));

  for (const kind of ['artist', 'team'] as const) {
    const base = `/${kind}s/:slug`;

    const profile = (c: AppContext) => publisherProfilePage(c, kind);
    pages.get(base, profile);
    if (kind === 'artist') pages.get('/users/:slug', profile);

    // The Publisher's page lists its tracks.
    pages.get(`${base}/tracks`, (c) => c.redirect(`${publisherPath({ kind, slug: slugParam(c) })}#tracks`, 302));

    pages.get(`${base}/tracks/:id`, (c) => publisherTrackPage(c, kind));
  }
}

/** A published Package's page; an editor of an unpublished one is sent to where it can be published. */
async function packagePage(c: AppContext) {
  const actor = await visitor(c);
  const { package: pkg } = await loadPackageBySlug(c, actor, slugParam(c));
  if (pkg.state !== 'published' || pkg.currentEdition === null) {
    // An editor reaches an unpublished Package's page; send them to where it can be published.
    return seeOther(c, `/packages/${pkg.id}/edit`);
  }
  const entries = await catalogEntries(c, { kind: 'package', id: pkg.id });
  const library = await libraryStatus(c, actor, { kind: 'package', id: pkg.id });
  const added = library.reasons.length > 0;
  const included =
    actor && !actor.anonymous && !added
      ? await libraryTrackIds(
          { env: c.env, now: c.get('deps').now },
          actor.sub,
          entries.map((entry) => entry.trackId),
        )
      : undefined;
  const releaseIds = entries.map((entry) => entry.releaseId);
  const [archives, proxies, collected] = await Promise.all([
    releaseArchives(c, releaseIds),
    proxyUploadedReleases(c, releaseIds),
    packageDownloads(c, [pkg.id]),
  ]);
  const owners = new Map(
    (
      await c.env.DB.prepare(
        `select id,slug from publishers where id in (select value from json_each(?)) and status='active'`,
      )
        .bind(JSON.stringify([...new Set(entries.map((e) => e.publisher.id))]))
        .all<Row<'publishers', 'id' | 'slug'>>()
    ).results.map((row) => [row.id, row.slug]),
  );
  return publicPage(
    c,
    actor,
    {
      kind: 'package',
      id: pkg.id,
      name: pkg.title,
      description: pkg.description,
      owner: pkg.owner,
      packageRevision: pkg.currentEdition,
      library,
      catalogURL: pkg.catalogURL!,
      bemuseURL: pkg.bemuseURL!,
      collected: collected.get(pkg.id),
      ...(entries.length === 0 ? {} : { embedURL: embedCatalogURL(c, pkg.catalogURL!) }),
      entries: entries.map((entry): PublicEntry => ({
        trackId: entry.trackId,
        inLibrary: added || included?.has(entry.trackId) === true,
        title: entry.title,
        artist: entry.artist,
        publisherName: entry.publisher.name,
        ...(owners.has(entry.publisher.id)
          ? { publisher: { ...entry.publisher, slug: owners.get(entry.publisher.id)! } }
          : {}),
        ...(entry.position === undefined ? {} : { position: entry.position }),
        href: `/tracks/${entry.trackId}`,
        addURL: libraryAddURL(c, 'track', entry.trackId),
        tryURL: playEntryURL(c, entry, `package:${pkg.id}`),
        archives: archives.get(entry.releaseId),
        proxyUpload: proxies.has(entry.releaseId),
        charts: summarizeCharts(entry.charts ?? []),
      })),
    },
    {
      path: `/packages/${pkg.slug}`,
      listed: pkg.visibility === 'public',
      facts: (t) => [pkg.owner.name, t.packageTracks(entries.length)],
      card: packageCard(pkg, entries.length),
    },
  );
}

/** An Artist's or a Team's page with its tracks. */
async function publisherProfilePage(c: AppContext, kind: 'artist' | 'team') {
  const slug = slugParam(c);
  const publisher = await publisherOfPath(c, kind, slug);
  if (publisher instanceof Response) return publisher;
  const actor = await visitor(c);
  const sort = sortQuery(c);
  const [published, artist, members, teams, library, publications] = await Promise.all([
    catalogEntries(c, { kind, id: publisher.id }),
    kind === 'artist' ? loadPublicArtist(c, publisher.id) : undefined,
    kind === 'team' ? teamMemberArtists(c, [publisher.id]) : undefined,
    kind === 'artist'
      ? c.env.DB.prepare(`select p.slug, p.display_name as name
          from artists a join team_members tm on tm.account_sub=a.account_sub
          join publishers p on p.id=tm.team_id
          where a.publisher_id=? and p.kind='team' and p.status='active'
          order by p.display_name collate nocase, p.slug`)
          .bind(publisher.id)
          .all<Row<'publishers', 'slug'> & { name: Cell<'publishers', 'display_name'> }>()
      : undefined,
    libraryStatus(c, actor, { kind, id: publisher.id }),
    publicationsOf(c, publisher.id),
  ]);
  const releaseIds = published.map((entry) => entry.releaseId);
  const [archives, proxies, modified] = await Promise.all([
    releaseArchives(c, releaseIds),
    proxyUploadedReleases(c, releaseIds),
    sort === undefined ? undefined : modifiedTimes(c, releaseIds),
  ]);
  const entries = sortByModified(published, sort, (entry) => modified?.get(entry.releaseId)?.sort_key ?? 0);
  return publicPage(
    c,
    actor,
    {
      kind,
      id: publisher.id,
      name: publisher.name,
      slug,
      ...(isModerator(c.env, actor) ? { moderatedStudio: moderatedStudioPath(publisher.id) } : {}),
      publications,
      ...(teams === undefined ? {} : { teams: teams.results }),
      ...(artist === undefined ? {} : { description: artist.bio, links: artist.links }),
      ...(members === undefined ? {} : { members: members.get(publisher.id) ?? [] }),
      library,
      catalogURL: `${origin(c)}/v0/catalogs/${kind}/${publisher.id}`,
      bemuseURL: `${origin(c)}/bemuse/${kind}s/${publisher.id}/index.json`,
      sort,
      entries: entries.map((entry): PublicEntry => ({
        trackId: entry.trackId,
        title: entry.title,
        artist: entry.artist,
        publisherName: entry.publisher.name,
        href: trackPath({ kind, slug }, entry.trackId),
        addURL: libraryAddURL(c, 'track', entry.trackId),
        tryURL: playChartURL(c, { releaseId: entry.releaseId, from: `creator:${publisher.id}` }),
        filesModifiedAt: filesModifiedAtOf(modified?.get(entry.releaseId)?.files_modified_at ?? null),
        archives: archives.get(entry.releaseId),
        proxyUpload: proxies.has(entry.releaseId),
        charts: summarizeCharts(entry.charts ?? []),
      })),
    },
    {
      path: publisherPath({ kind, slug }),
      // Every Account has an Artist: one that publishes nothing is not listed (`browseArtists`), here either.
      listed:
        sort === undefined &&
        entries.length + publications.packages.length + publications.courses.length + publications.tables.length > 0,
      facts: (t) => [t.profileTracks(entries.length), t.profilePackages(publications.packageCount)],
      card: publisherCard({ kind, slug, ...publisher }, entries.length),
    },
  );
}

/** A track's page under its Publisher; another Publisher's path, or an older handle, redirects to it. */
async function publisherTrackPage(c: AppContext, kind: 'artist' | 'team') {
  const slug = slugParam(c);
  const track = await loadPublicTrack(c, idParam(c));
  // One page per track: another Publisher's path, or an older handle, leads to it.
  if (track.publisher.kind !== kind || track.publisher.slug !== slug) {
    return c.redirect(trackPath(track.publisher, track.id), 302);
  }
  const actor = await visitor(c);
  const viewed = await frameFor(c, actor);
  const frame = publicFrame(c, viewed, {
    path: trackPath(track.publisher, track.id),
    description: previewFacts([
      track.artist,
      track.genre,
      ...chartSummaryDetails(browseText(viewed.locale), track.releases[0]?.summary),
    ]),
    listed: true,
    card: trackCard(track)(viewed.locale),
  });
  const fingerprints = [
    ...new Set(track.releases.flatMap((release) => release.charts.map((chart) => chart.chartFingerprint))),
  ];
  const [baseRelease, canManage, chartSummaries, chartsets, proxies, intake] = await Promise.all([
    addOnBaseForTrack(c.env.DB, track.id),
    actor === null || actor.anonymous ? undefined : publisherAllows(c, actor, track.publisher.id, 'publish'),
    scoreboardChartSummaries(c.env, fingerprints),
    scoreboardChartsets(c.env, fingerprints),
    proxyUploadedReleases(
      c,
      track.releases.map((release) => release.id),
    ),
    readIntake(c.env.DB),
  ]);
  const chartset = agreedChartset(chartsets, fingerprints);
  const manage = canManage !== undefined;
  const pending = manage && baseRelease?.add_on_policy === 'approval' ? await pendingAddOns(c.env.DB, track.id) : [];
  return page(
    c,
    actor === null ? { ...frame, embedScript: `/assets/embed.js?v=${EMBED_JS_HASH}` } : frame,
    track.title,
    trackBody(frame.locale, {
      issuer: c.env.AUTH_ISSUER,
      track,
      scoreboardOrigin: scoreboardOrigin(c.env, c.req.url),
      chartSummaries,
      ...(chartset === undefined ? {} : { chartset }),
      library: await libraryStatus(c, actor, { kind: 'track', id: track.id }),
      proxyUploads: proxies,
      ...(baseRelease === null
        ? {}
        : {
            addOns: {
              policy: baseRelease.add_on_policy,
              intakePaused: intake.paused,
              manage,
              pending,
              termsVersion: termsVersionOf(c),
              publisherId: frame.context?.current.id,
            },
          }),
      playURL: (releaseId: string, chartId?: string) =>
        playChartURL(c, { releaseId, ...(chartId === undefined ? {} : { chartId }) }),
      ...(track.releases[0] === undefined ? {} : { embedURL: embedReleaseURL(c, track.releases[0].manifestURL) }),
    }),
  );
}

/** The `q` and `cursor` of a list whose cursor is an ID, as the API's search takes them. */
export function parseList(c: AppContext): { q?: string; cursor?: string } {
  const { q, cursor } = listQuery(c);
  if (cursor !== undefined && !UUID.test(cursor)) {
    throw new Problem(400, 'invalid-request', 'The search parameters are invalid.');
  }
  return {
    ...(q === undefined ? {} : { q: q.trim().slice(0, 64) }),
    ...(cursor === undefined ? {} : { cursor }),
  };
}
