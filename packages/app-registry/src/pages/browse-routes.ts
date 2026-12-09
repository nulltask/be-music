import { serviceOrigins } from '@be-music/service-web-theme';
import type { TemplateResult } from '@be-music/service-web-theme/server';
import type { Hono } from 'hono';
import {
  browseArtists,
  browseTracks,
  isSubscribed,
  loadPublicTrack,
  loadPublisherLink,
  embedCatalogURL,
  embedReleaseURL,
  playReleaseURL,
  publisherPath,
  trackPath,
} from '../browse/browse.ts';
import { readNativeCatalog, type CatalogTarget } from '../catalogs/build.ts';
import { loadCompilationBySlug, loadPublisherBySlug } from '../compilations/listing.ts';
import { currentActor, type Actor, type AppContext, type AppEnv } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { loadPublicArtist } from '../publishers/artists.ts';
import { artistsBody, publicBody, trackBody, tracksBody, type ListState } from './browse-pages.ts';
import type { PublicEntry, PublicPageInput } from './browse-pages.ts';
import { browseText } from './browse-text.ts';
import { frameFor, idParam, page, seeOther } from './page-kit.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A slug from the path. Compilation and Organization slugs are narrower, but an Artist's is its Accounts handle: up
 * to 64 characters without spaces or slashes, kept lowercase.
 */
export function slugParam(c: AppContext): string {
  const slug = decodeURIComponent(c.req.param('slug') ?? '');
  if (slug.length === 0 || slug.length > 64 || /[\s/\p{Cc}]/u.test(slug)) {
    throw new Problem(404, 'not-found', 'No such page.');
  }
  return slug.toLowerCase();
}

/** Where Be-Music Play confirms a follow (docs/registry-spec.md section 3.5). */
export const followURL = (c: AppContext, kind: string, id: string) =>
  new URL(`/library/add?type=${kind}&id=${id}`, serviceOrigins(new URL(c.req.url).hostname).play).href;

const origin = (c: AppContext) => c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;

/** The visitor, if signed in. A page anyone may read still renders when the session cannot be read. */
export const visitor = (c: AppContext): Promise<Actor | null> => currentActor(c).catch(() => null);

/** The search and paging of a list page, as its query asked for them. */
export function listState(
  c: AppContext,
  nextCursor: string | null,
  manage?: TemplateResult,
): ListState & { nextCursor: string | null } {
  const q = c.req.query('q')?.trim();
  return {
    ...(q ? { q } : {}),
    paged: c.req.query('cursor') !== undefined,
    nextCursor,
    ...(manage === undefined ? {} : { manage }),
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

async function catalogEntries(c: AppContext, target: CatalogTarget) {
  const snapshot = await readNativeCatalog({ env: c.env, now: c.get('deps').now }, target);
  return snapshot?.entries ?? [];
}

/** The Publisher a path names by slug; a path that names it by ID, as the API and the catalogs do, leads there. */
async function publisherOfPath(c: AppContext, kind: 'artist' | 'organization', slug: string) {
  try {
    return await loadPublisherBySlug(c, kind, slug);
  } catch (error) {
    const byId = UUID.test(slug) ? await loadPublisherLink(c, kind, slug) : undefined;
    if (byId === undefined) throw error;
    return c.redirect(publisherPath(byId), 302);
  }
}

async function publicPage(c: AppContext, actor: Actor | null, input: PublicPageInput) {
  const frame = await frameFor(c, actor);
  return page(c, frame, input.name, publicBody(frame.locale, input));
}

/**
 * The public pages (docs/registry-spec.md section 3.5): the lists of Artists and tracks, and the pages of an Artist,
 * an Organization, a Compilation and a track. Anyone reads them; a signed-in Account also sees what it follows
 * already. The lists of Compilations, Courses and difficulty tables live with their author pages, which share them.
 */
export function mountBrowsePages(pages: Hono<AppEnv>): void {
  pages.get('/artists', async (c) => {
    const result = await browseArtists(c, listQuery(c));
    const frame = await frameFor(c, await visitor(c));
    return page(
      c,
      frame,
      browseText(frame.locale).artists,
      artistsBody(frame.locale, { ...listState(c, result.nextCursor), items: result.items }),
    );
  });

  pages.get('/tracks', async (c) => {
    const result = await browseTracks(c, listQuery(c));
    const frame = await frameFor(c, await visitor(c));
    const items = result.items.map((track) => ({ ...track, tryURL: playReleaseURL(c, track.manifestURL) }));
    return page(
      c,
      frame,
      browseText(frame.locale).tracks,
      tracksBody(frame.locale, { ...listState(c, result.nextCursor), items }),
    );
  });

  // A track's own link stays the same when its Publisher's handle changes; its page lives under the Publisher.
  pages.get('/tracks/:id', async (c) => {
    const track = await loadPublicTrack(c, idParam(c));
    return c.redirect(trackPath(track.publisher, track.id), 302);
  });

  pages.get('/compilations/:slug', async (c) => {
    const actor = await visitor(c);
    const { compilation } = await loadCompilationBySlug(c, actor, slugParam(c));
    if (compilation.state !== 'published' || compilation.currentEdition === null) {
      // An editor reaches an unpublished Compilation's page; send them to where it can be published.
      return seeOther(c, `/compilations/${compilation.id}/edit`);
    }
    const entries = await catalogEntries(c, { kind: 'compilation', id: compilation.id });
    return publicPage(c, actor, {
      kind: 'compilation',
      id: compilation.id,
      name: compilation.title,
      description: compilation.description,
      owner: compilation.owner,
      edition: compilation.currentEdition.revision,
      followURL: followURL(c, 'compilation', compilation.id),
      following: await isSubscribed(c, actor, 'compilation', compilation.id),
      catalogURL: compilation.catalogURL!,
      bemuseURL: compilation.bemuseURL!,
      ...(entries.length === 0 ? {} : { embedURL: embedCatalogURL(c, compilation.catalogURL!) }),
      entries: entries.map((entry): PublicEntry => ({
        trackId: entry.trackId,
        title: entry.title,
        artist: entry.artist,
        publisherName: entry.publisher.name,
        ...(entry.position === undefined ? {} : { position: entry.position }),
        href: `/tracks/${entry.trackId}`,
        tryURL: playReleaseURL(c, entry.manifestURL),
      })),
    });
  });

  for (const kind of ['artist', 'organization'] as const) {
    const base = `/${kind}s/:slug`;

    pages.get(base, async (c) => {
      const slug = slugParam(c);
      const publisher = await publisherOfPath(c, kind, slug);
      if (publisher instanceof Response) return publisher;
      const actor = await visitor(c);
      const [entries, artist, following] = await Promise.all([
        catalogEntries(c, { kind, id: publisher.id }),
        kind === 'artist' ? loadPublicArtist(c, publisher.id) : undefined,
        isSubscribed(c, actor, kind, publisher.id),
      ]);
      return publicPage(c, actor, {
        kind,
        id: publisher.id,
        name: publisher.name,
        ...(artist === undefined ? {} : { description: artist.bio, links: artist.links }),
        followURL: followURL(c, kind, publisher.id),
        following,
        catalogURL: `${origin(c)}/v1/catalogs/${kind}/${publisher.id}`,
        bemuseURL: `${origin(c)}/bemuse/${kind}s/${publisher.id}/index.json`,
        entries: entries.map((entry): PublicEntry => ({
          trackId: entry.trackId,
          title: entry.title,
          artist: entry.artist,
          publisherName: entry.publisher.name,
          href: trackPath({ kind, slug }, entry.trackId),
          tryURL: playReleaseURL(c, entry.manifestURL),
        })),
      });
    });

    // The Publisher's page lists its tracks.
    pages.get(`${base}/tracks`, (c) => c.redirect(`${publisherPath({ kind, slug: slugParam(c) })}#tracks`, 302));

    pages.get(`${base}/tracks/:id`, async (c) => {
      const slug = slugParam(c);
      const track = await loadPublicTrack(c, idParam(c));
      // One page per track: another Publisher's path, or an older handle, leads to it.
      if (track.publisher.kind !== kind || track.publisher.slug !== slug) {
        return c.redirect(trackPath(track.publisher, track.id), 302);
      }
      const actor = await visitor(c);
      const frame = await frameFor(c, actor);
      return page(
        c,
        frame,
        track.title,
        trackBody(frame.locale, {
          track,
          followURL: followURL(c, 'track', track.id),
          following: await isSubscribed(c, actor, 'track', track.id),
          catalogURL: `${origin(c)}/v1/catalogs/track/${track.id}`,
          tryURLs: new Map(track.releases.map((release) => [release.id, playReleaseURL(c, release.manifestURL)])),
          ...(track.releases[0] === undefined ? {} : { embedURL: embedReleaseURL(c, track.releases[0].manifestURL) }),
        }),
      );
    });
  }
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
