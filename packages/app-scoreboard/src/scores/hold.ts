import { CLEAR_LAMPS, clearLampRank } from '@be-music/player-engine/ruleset';
import { countedResultText } from '../counted-plays.ts';
import type { Database } from '../db/client.ts';

// The array maps order to stored rank. An unknown rank sorts with NO_PLAY.
const lampOrder = JSON.stringify(CLEAR_LAMPS.map(clearLampRank));

/**
 * Keep the hold, replacement bests and report resolution in one D1 transaction. A failure leaves the report
 * open and the play unchanged. Match mergeBestScores: each metric has its own winning play, earliest on ties.
 */
export async function holdReportedScore(db: Database, id: string, moderatorId: string, now: number) {
  const d1 = db.$client;
  const target = `select user_id, chart_fingerprint, assisted from score
    where id = ? and moderated = 1 and exists (
      select 1 from score_report where score_id = score.id and resolved_at is null
    )`;
  await d1.batch([
    d1
      .prepare(`update score set hidden = 1, moderated = 1, updated_at = ?
      where id = ? and exists (select 1 from score_report where score_id = score.id and resolved_at is null)`)
      .bind(now, id),
    d1.prepare(`delete from best_score where (user_id, chart_fingerprint, assisted) in (${target})`).bind(id),
    d1
      .prepare(`with eligible as (
      select s.user_id, s.chart_fingerprint, s.assisted, s.id, s.created_at, s.played_ruleset,
        r.ruleset, r.ex_score, r.clear_lamp, r.miss_count, coalesce(l.key, 0) as lamp_order
      from score s join score_result r on r.score_id = s.id
      left join json_each(?) l on l.value = r.clear_lamp
      where (s.user_id, s.chart_fingerprint, s.assisted) in (${target})
        and ${countedResultText('s', 'r')}
    ), ranked as (
      select *,
        row_number() over (partition by ruleset order by ex_score desc, created_at, id) as ex_pos,
        row_number() over (partition by ruleset order by lamp_order desc, created_at, id) as lamp_pos,
        row_number() over (partition by ruleset order by miss_count, created_at, id) as miss_pos
      from eligible
    )
    insert into best_score (user_id, chart_fingerprint, assisted, ruleset, best_ex, best_ex_score_id, best_ex_at,
      best_lamp, best_lamp_score_id, min_miss, min_miss_score_id, play_count, played_here, updated_at)
    select user_id, chart_fingerprint, assisted, ruleset, max(ex_score), max(id) filter (where ex_pos=1),
      max(created_at) filter (where ex_pos=1), max(clear_lamp) filter (where lamp_pos=1),
      max(id) filter (where lamp_pos=1), min(miss_count), max(id) filter (where miss_pos=1),
      count(*), max(played_ruleset = ruleset), ?
    from ranked group by user_id, chart_fingerprint, assisted, ruleset`)
      .bind(lampOrder, id, now),
    d1
      .prepare('update score_report set resolved_by = ?, resolved_at = ? where score_id = ? and resolved_at is null')
      .bind(moderatorId, now, id),
  ]);
}
