import { sql } from 'drizzle-orm';
import { avatarURL } from './avatars.ts';
import type { Database } from './db/client.ts';
import { storedRuleset } from './db/stored-ruleset.ts';
import type { RulesetId } from './rulesets.ts';

/** A player whose best on a chart can be raced as a ghost: the replay of `scoreId` is public. */
export interface Opponent {
  handle: string;
  displayName: string;
  anonymous: boolean;
  avatarUrl: string;
  /** Their best EX score, and the play that set it. */
  exScore: number;
  scoreId: string;
  clearLamp: number;
  /** Whether the caller has them as a rival. */
  rival: boolean;
  /** Whether they hold the place above the caller's. */
  above: boolean;
}

/**
 * The players a player can race on a chart (docs/scoreboard.md section 9): their rivals with a public replay of their
 * unassisted best under `ruleset`, and whoever is on the place above theirs. Best EX score first.
 *
 * Players who share the place above stand for it with the earliest of their public replays; where none of them has one,
 * the place has nobody to race, rather than someone further up. Guests count, as they do in `loadMyRank`. A provisional
 * chart tells only rivals, and only a player with a record on it, since nobody else may learn that it was played.
 */
export async function listOpponents(
  db: Database,
  userId: string,
  query: { chartFingerprint: string; ruleset: RulesetId },
): Promise<Opponent[]> {
  const { chartFingerprint, ruleset } = query;
  const rows = await db.all<{
    handle: string;
    display_name: string;
    is_anonymous: number | null;
    avatar_key: string | null;
    best_ex: number;
    best_ex_score_id: string;
    best_lamp: number;
    rival: number;
    above: number;
  }>(sql`
    with mine as (
      select best_ex from best_score where user_id = ${userId} and chart_fingerprint = ${chartFingerprint}
        and ruleset = ${storedRuleset(ruleset)} and assisted = 0
    ), next_place as (
      select min(o.best_ex) as best_ex from best_score o join mine on o.best_ex > mine.best_ex
        join chart c on c.chart_fingerprint = o.chart_fingerprint
      where o.chart_fingerprint = ${chartFingerprint} and o.ruleset = ${storedRuleset(ruleset)} and o.assisted = 0
        and c.status = 'listed'
    ), above_me as (
      select o.user_id from best_score o join score s on s.id = o.best_ex_score_id
      where o.chart_fingerprint = ${chartFingerprint} and o.ruleset = ${storedRuleset(ruleset)} and o.assisted = 0
        and o.best_ex = (select best_ex from next_place)
        and s.replay_visibility = 'public' and s.hidden = 0 and s.moderated = 0
      order by o.best_ex_at, o.user_id limit 1
    ), my_rivals as (
      select v.rival_user_id as user_id from rival v join chart c on c.chart_fingerprint = ${chartFingerprint}
      where v.user_id = ${userId} and (c.status = 'listed' or exists (select 1 from mine))
    )
    select p.handle, p.display_name, u.is_anonymous, p.avatar_key, o.best_ex, o.best_ex_score_id, o.best_lamp,
      o.user_id in (select user_id from my_rivals) as rival, o.user_id in (select user_id from above_me) as above
    from (select user_id from my_rivals union select user_id from above_me) t
      cross join best_score o on o.user_id = t.user_id and o.chart_fingerprint = ${chartFingerprint}
        and o.ruleset = ${storedRuleset(ruleset)} and o.assisted = 0
      join score s on s.id = o.best_ex_score_id
      join profile p on p.user_id = o.user_id
      join user u on u.id = o.user_id
    where s.replay_visibility = 'public' and s.hidden = 0 and s.moderated = 0
    order by o.best_ex desc, o.best_ex_at, p.handle`);
  return rows.map((row) => ({
    handle: row.handle,
    displayName: row.display_name,
    anonymous: row.is_anonymous === 1,
    avatarUrl: avatarURL(row.handle, row.avatar_key),
    exScore: row.best_ex,
    scoreId: row.best_ex_score_id,
    clearLamp: row.best_lamp,
    rival: row.rival === 1,
    above: row.above === 1,
  }));
}
