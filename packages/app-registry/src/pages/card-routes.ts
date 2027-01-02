import { linkCardResponse, workerCache, type LinkCard, type LinkCardPictures } from '@be-music/service-link-preview';
import type { Locale } from '@be-music/service-web-theme';
import type { Hono } from 'hono';
import { loadPublicTrack, loadPublisherLink, loadSharedRelease } from '../browse/browse.ts';
import type { AppContext, AppEnv } from '../context.ts';
import { loadPublishedCourse } from '../courses/courses.ts';
import { Problem } from '../http/problem.ts';
import { loadPackage } from '../packages/packages.ts';
import { publisherAvatar } from '../publishers/publisher-avatar.ts';
import { releasePictures } from '../releases/release-pictures.ts';
import { servedTablePage } from '../tables/serve.ts';
import { loadTable } from '../tables/tables.ts';
import { catalogEntries } from './browse-routes.ts';
import { LINK_PREVIEW_BASE64 } from './client.generated.ts';
import { courseCard, packageCard, publisherCard, tableCard, trackCard, trackFiguresCard } from './link-cards.ts';
import { idParam, localeOf } from './page-kit.ts';

/** The Registry's own picture, for the pages without one of their own. */
export const sitePicture = () => Uint8Array.from(atob(LINK_PREVIEW_BASE64), (character) => character.charCodeAt(0));

const notFound = () => new Problem(404, 'not-found', 'No such picture.');

interface DrawnCard {
  content: LinkCard;
  pictures: LinkCardPictures;
}

/**
 * What each kind of page's picture shows, read as a visitor without an Account reads the page: a work that is private,
 * taken down or not published yet has no picture.
 */
const CARDS: Readonly<Record<string, (c: AppContext, id: string, locale: Locale) => Promise<DrawnCard>>> = {
  tracks: async (c, id, locale) => {
    const track = await loadPublicTrack(c, id);
    const release = track.releases[0];
    return {
      content: trackCard(track)(locale).content,
      pictures: release === undefined ? {} : await releasePictures(c.env, release.id),
    };
  },
  releases: async (c, id, locale) => ({
    content: trackFiguresCard(locale, await loadSharedRelease(c, id), id),
    pictures: await releasePictures(c.env, id),
  }),
  artists: (c, id, locale) => publisherContent(c, 'artist', id, locale),
  teams: (c, id, locale) => publisherContent(c, 'team', id, locale),
  packages: async (c, id, locale) => {
    const pkg = await loadPackage(c, null, id);
    if (pkg.state !== 'published' || pkg.currentEdition === null) throw notFound();
    const entries = await catalogEntries(c, { kind: 'package', id });
    return { content: packageCard(pkg, entries.length)(locale).content, pictures: await ownerIcon(c, pkg.owner) };
  },
  courses: async (c, id, locale) => {
    const { course, revision } = await loadPublishedCourse(c, id);
    return {
      content: courseCard(course, revision.definition.stages.length)(locale).content,
      pictures: await ownerIcon(c, course.owner),
    };
  },
  'difficulty-tables': async (c, id, locale) => {
    const { table, entries } = await servedTablePage(c, (await loadTable(c, null, id)).slug);
    return { content: tableCard(table, entries.length)(locale).content, pictures: await ownerIcon(c, table.owner) };
  },
};

const avatarShape = (kind: 'artist' | 'team') => (kind === 'team' ? 'squircle' : 'circle');

/** The avatar of who published a work, for beside their name. */
const ownerIcon = async (
  c: AppContext,
  owner: { kind: 'artist' | 'team'; slug: string },
): Promise<LinkCardPictures> => ({ icon: await publisherAvatar(c, owner), avatarShape: avatarShape(owner.kind) });

async function publisherContent(
  c: AppContext,
  kind: 'artist' | 'team',
  id: string,
  locale: Locale,
): Promise<DrawnCard> {
  const publisher = await loadPublisherLink(c, kind, id);
  if (publisher === undefined) throw notFound();
  const entries = await catalogEntries(c, { kind, id });
  return {
    content: publisherCard({ ...publisher, kind }, entries.length)(locale).content,
    pictures: { avatar: await publisherAvatar(c, { kind, slug: publisher.slug }), avatarShape: avatarShape(kind) },
  };
}

/**
 * The pictures of the pages' link previews (docs/registry-spec.md section 3.1), at `/cards/<kind>/<ID>`. An ID stays
 * the same when a slug changes, and Be-Music Play knows a Release and a Course by it.
 */
export function mountCardRoutes(pages: Hono<AppEnv>): void {
  pages.get('/cards/:kind/:id', async (c) => {
    const kind = c.req.param('kind');
    const load = Object.hasOwn(CARDS, kind) ? CARDS[kind] : undefined;
    if (load === undefined) throw notFound();
    const { content, pictures } = await load(c, idParam(c), localeOf(c));
    const draw = c.get('deps').drawLinkCard ?? (async () => sitePicture());
    return linkCardResponse(content, draw, {
      pictures,
      origin: c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
      cache: workerCache(),
      keep: (work) => c.get('deps').runInBackground(c, () => work),
    });
  });
}
