import { and, eq, ne } from 'drizzle-orm';
import * as v from 'valibot';
import { auditStatement } from '../audit.ts';
import { newId, type AccountProfile, type Actor, type AppContext } from '../context.ts';
import { artists, publishers } from '../db/schema.ts';
import { hasControlCharacter } from '../http/body.ts';
import { notFound, Problem } from '../http/problem.ts';
import {
  isUniqueViolation,
  page,
  publisherColumns,
  searchConditions,
  searchOrder,
  type PublisherView,
  type SearchQuery,
} from './publishers.ts';

/** An Artist: the Accounts profile's projection (slug = handle, display name) and the Registry's own fields. */
export interface ArtistView extends PublisherView {
  kind: 'artist';
  bio: string;
  links: string[];
}

export const MAX_BIO_LENGTH = 2000;
export const MAX_ARTIST_LINKS = 8;

const linkSchema = v.pipe(
  v.string(),
  v.maxLength(2048),
  v.url(),
  v.check((value) => value.startsWith('https://'), 'A link is an https: URL.'),
);

/** `PATCH /v0/me/artist`: only the Registry's own fields; the name and handle belong to Accounts. */
export const artistPatchSchema = v.strictObject({
  bio: v.optional(
    v.pipe(
      v.string(),
      v.maxLength(MAX_BIO_LENGTH),
      v.check((value) => !hasControlCharacter(value.replace(/[\t\n\r]/g, ' ')), 'A bio holds no control characters.'),
    ),
  ),
  links: v.optional(v.pipe(v.array(linkSchema), v.maxLength(MAX_ARTIST_LINKS))),
});

const artistColumns = { ...publisherColumns, bio: artists.bio, linksJSON: artists.linksJSON };

type ArtistRow = { id: string; slug: string; displayName: string; bio: string; linksJSON: string };

function artistView(row: ArtistRow): ArtistView {
  return {
    id: row.id,
    kind: 'artist',
    slug: row.slug,
    displayName: row.displayName,
    bio: row.bio,
    links: JSON.parse(row.linksJSON) as string[],
  };
}

async function loadArtistOfAccount(c: AppContext, sub: string): Promise<ArtistRow | undefined> {
  const [row] = await c
    .get('db')
    .select(artistColumns)
    .from(artists)
    .innerJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(eq(artists.accountSub, sub));
  return row;
}

/** A handle Accounts gave that still makes a sound slug; anything else is refused rather than stored. */
function checkProfile(profile: AccountProfile): AccountProfile {
  const handle = profile.handle.trim().toLowerCase();
  const displayName = profile.displayName.trim();
  if (handle.length === 0 || handle.length > 64 || hasControlCharacter(handle) || /[\s/]/.test(handle)) {
    throw new Problem(503, 'accounts-unavailable', 'Accounts returned an unusable handle.');
  }
  if (displayName.length === 0 || hasControlCharacter(displayName)) {
    throw new Problem(503, 'accounts-unavailable', 'Accounts returned an unusable display name.');
  }
  return {
    handle,
    displayName: displayName.slice(0, 64),
    ...(profile.avatarURL === undefined ? {} : { avatarURL: profile.avatarURL }),
  };
}

/**
 * Moves another Account's Artist off the slug `handle`, which Accounts now gives to `sub`. A handle belongs to one
 * account at a time, so that Artist shows one its Account has left: the Account changed its handle, or is gone, and has
 * not opened the Registry since (docs/adr/0071-handle-changes.md). The Artist takes the handle Accounts names for it
 * now, or its own ID when there is none to take. Returns whether the slug is free.
 */
async function moveStaleArtist(c: AppContext, handle: string, sub: string): Promise<boolean> {
  const db = c.get('db');
  const [stale] = await db
    .select({ id: publishers.id, accountSub: artists.accountSub })
    .from(artists)
    .innerJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(and(eq(publishers.kind, 'artist'), eq(publishers.slug, handle), ne(artists.accountSub, sub)));
  if (stale === undefined) return true;
  let profile: AccountProfile | undefined;
  try {
    profile = checkProfile(await c.get('deps').fetchProfile(c.env, stale.accountSub));
  } catch {
    // Accounts has just answered for `sub`, so the other account no longer exists.
  }
  if (profile?.handle === handle) return false;
  const move = (slug: string) =>
    db
      .update(publishers)
      .set({
        slug,
        ...(profile === undefined ? {} : { displayName: profile.displayName }),
        updatedAt: c.get('deps').now(),
      })
      .where(and(eq(publishers.id, stale.id), eq(publishers.slug, handle)));
  try {
    await move(profile?.handle ?? stale.id);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // A third Artist still shows the handle this one moved to; the ID stands in until its Account comes back.
    await move(stale.id);
  }
  return true;
}

/**
 * The Account's one Artist, created on first use (docs/registry-spec.md section 3.4, AC-19). Concurrent first requests
 * race on `artists.account_sub`; the loser's batch rolls back and it reads the winner's Artist. An existing Artist's
 * slug and display name follow the Accounts profile; if Accounts cannot be reached, the last projection stands.
 */
export async function ensureArtist(c: AppContext, actor: Actor): Promise<ArtistView> {
  return (await ensureArtistWithAvatar(c, actor)).artist;
}

/**
 * {@link ensureArtist}, with the avatar Accounts serves for the Account. The avatar is never stored: it is absent when
 * Accounts did not answer and the last projection stands.
 */
export async function ensureArtistWithAvatar(
  c: AppContext,
  actor: Actor,
): Promise<{ artist: ArtistView; avatarURL?: string }> {
  const { avatarURL, artist } = await ensureArtistOf(c, actor);
  return { artist, ...(avatarURL === undefined ? {} : { avatarURL }) };
}

async function ensureArtistOf(
  c: AppContext,
  actor: Actor,
): Promise<{ artist: ArtistView; avatarURL?: string | undefined }> {
  const existing = await loadArtistOfAccount(c, actor.sub);
  let profile: AccountProfile;
  try {
    profile = checkProfile(await c.get('deps').fetchProfile(c.env, actor.sub));
  } catch (error) {
    if (existing !== undefined) return { artist: artistView(existing) };
    throw error;
  }
  const avatar = profile.avatarURL;
  const db = c.get('db');
  const now = c.get('deps').now();
  if (existing !== undefined) {
    if (existing.slug === profile.handle && existing.displayName === profile.displayName)
      return { artist: artistView(existing), avatarURL: avatar };
    const follow = () =>
      db
        .update(publishers)
        .set({ slug: profile.handle, displayName: profile.displayName, updatedAt: now })
        .where(eq(publishers.id, existing.id));
    try {
      await follow();
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      if (!(await moveStaleArtist(c, profile.handle, actor.sub)))
        return { artist: artistView(existing), avatarURL: avatar };
      await follow();
    }
    return {
      artist: artistView({ ...existing, slug: profile.handle, displayName: profile.displayName }),
      avatarURL: avatar,
    };
  }
  const id = newId(c);
  const create = () =>
    db.batch([
      db.insert(publishers).values({
        id,
        kind: 'artist',
        slug: profile.handle,
        displayName: profile.displayName,
        createdAt: now,
        updatedAt: now,
      }),
      db.insert(artists).values({ publisherId: id, accountSub: actor.sub }),
      auditStatement(c, { actorSub: actor.sub, publisherId: id, action: 'artist.create', targetId: id }),
    ]);
  try {
    await create();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const winner = await loadArtistOfAccount(c, actor.sub);
    if (winner !== undefined) return { artist: artistView(winner), avatarURL: avatar };
    if (!(await moveStaleArtist(c, profile.handle, actor.sub)))
      throw new Problem(409, 'conflict', 'Another Artist still holds this handle; try again later.');
    await create();
  }
  return {
    artist: artistView({ id, slug: profile.handle, displayName: profile.displayName, bio: '', linksJSON: '[]' }),
    avatarURL: avatar,
  };
}

export async function updateMyArtist(
  c: AppContext,
  actor: Actor,
  patch: v.InferOutput<typeof artistPatchSchema>,
): Promise<ArtistView> {
  const artist = await ensureArtist(c, actor);
  const next = { bio: patch.bio ?? artist.bio, links: patch.links ?? artist.links };
  const db = c.get('db');
  await db.batch([
    db
      .update(artists)
      .set({ bio: next.bio, linksJSON: JSON.stringify(next.links) })
      .where(eq(artists.publisherId, artist.id)),
    db
      .update(publishers)
      .set({ updatedAt: c.get('deps').now() })
      .where(eq(publishers.id, artist.id)),
    auditStatement(c, {
      actorSub: actor.sub,
      publisherId: artist.id,
      action: 'artist.update',
      targetId: artist.id,
      detail: { fields: Object.keys(patch) },
    }),
  ]);
  return { ...artist, ...next };
}

export async function loadPublicArtist(c: AppContext, id: string): Promise<ArtistView> {
  const [row] = await c
    .get('db')
    .select(artistColumns)
    .from(artists)
    .innerJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(and(eq(publishers.id, id), eq(publishers.status, 'active')));
  if (row === undefined) throw notFound('The Artist');
  return artistView(row);
}

export async function searchArtists(c: AppContext, query: SearchQuery, limit: number) {
  const rows = await c
    .get('db')
    .select(artistColumns)
    .from(artists)
    .innerJoin(publishers, eq(publishers.id, artists.publisherId))
    .where(searchConditions('artist', query))
    .orderBy(searchOrder)
    .limit(limit + 1);
  const result = page(rows, limit);
  return { items: result.items.map(artistView), nextCursor: result.nextCursor };
}
