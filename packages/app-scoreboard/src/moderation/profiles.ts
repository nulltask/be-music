import { and, eq, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { profile } from '../db/schema.ts';
import { recordAction, type Moderation } from './history.ts';
import { resolveReports } from './reports.ts';

/** The name a hidden profile shows, as a new account's. */
export const HIDDEN_DISPLAY_NAME = 'Player';

/**
 * Hides what a player's profile says: their name, icon, bio and links. The columns take the defaults of a new account
 * and the profile keeps the rest in `withheld`, so nothing that reads a profile has to ask whether it is hidden. Also
 * resolves the reports of the profile.
 */
export async function hideProfile(db: Database, userId: string, moderation: Moderation): Promise<void> {
  const shown = and(eq(profile.userId, userId), isNull(profile.withheld));
  await db.batch([
    recordAction(
      db,
      moderation,
      'hide-profile',
      { kind: 'player', id: userId },
      sql`user_id`,
      sql`from ${profile} where ${shown}`,
    ),
    db
      .update(profile)
      .set({
        withheld: sql`json_object('displayName', display_name, 'avatarKey', avatar_key, 'bio', bio, 'links', json(links))`,
        displayName: HIDDEN_DISPLAY_NAME,
        avatarKey: null,
        bio: '',
        links: [],
      })
      .where(shown),
    resolveReports(db, 'player', userId, moderation),
  ]);
}

/** Shows a hidden profile again, as its player last left it. */
export async function showProfile(db: Database, userId: string, moderation: Moderation): Promise<void> {
  const hidden = and(eq(profile.userId, userId), isNotNull(profile.withheld));
  await db.batch([
    recordAction(
      db,
      moderation,
      'show-profile',
      { kind: 'player', id: userId },
      sql`user_id`,
      sql`from ${profile} where ${hidden}`,
    ),
    db
      .update(profile)
      .set({
        displayName: sql`json_extract(withheld, '$.displayName')`,
        avatarKey: sql`json_extract(withheld, '$.avatarKey')`,
        bio: sql`json_extract(withheld, '$.bio')`,
        links: sql`json_extract(withheld, '$.links')`,
        withheld: null,
      })
      .where(hidden),
  ]);
}

/**
 * The change of a profile's name or icon, for an update of `profile`: a hidden profile keeps the new value in
 * `withheld` and goes on showing none. Every writer of these columns goes through here.
 */
export function profileChange(change: { displayName?: string; avatarKey?: string | null }): {
  displayName?: SQL;
  avatarKey?: SQL;
  withheld?: SQL;
} {
  const entries = Object.entries(change).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return {};
  const columns = { displayName: profile.displayName, avatarKey: profile.avatarKey };
  const kept = sql.join(
    entries.map(([field, value]) => sql`, ${`$.${field}`}, ${value}`),
    sql``,
  );
  return {
    ...Object.fromEntries(
      entries.map(([field, value]) => [
        field,
        sql`case when ${profile.withheld} is null then ${value} else ${columns[field as keyof typeof columns]} end`,
      ]),
    ),
    withheld: sql`case when ${profile.withheld} is null then null else json_set(${profile.withheld}${kept}) end`,
  };
}
