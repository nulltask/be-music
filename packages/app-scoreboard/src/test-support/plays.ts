import { clearLampRank, RULESET_REVISIONS, type RulesetId } from '@be-music/player-engine/ruleset';
import type { Env } from '../env.ts';
import { ORIGIN, signInAnonymously } from './support.ts';

export interface Player {
  cookie: string;
  handle: string;
  userId: string;
}

export interface Play {
  ex: number;
  lamp?: Parameters<typeof clearLampRank>[0];
  at?: number;
  ruleset?: RulesetId;
  assisted?: boolean;
  hidden?: boolean;
  unranked?: string;
  /** Why the result is unranked under its ruleset (`truncated`). */
  outcome?: string;
  /** The revision of the ruleset its result is of; the current one unless given. */
  revision?: string;
  /** The SHA-256 of the chart file it was played from. */
  fileSha256?: string;
  /** The gauge picked, the one the play ended on, and its value then. */
  gaugePick?: string;
  gaugeType?: string;
  gaugeFinal?: number;
  /** Whether the play was given up before its last note. */
  givenUp?: boolean;
  /** The judgments the ruleset gave the play; the chart's note count unless its charge notes add some. */
  judgments?: number;
  /** Who may read its replay. */
  replay?: 'public' | 'private';
}

/** Players, charts and plays put straight into the test database, past the submission's checks. */
export function playFixtures(env: () => Env, fetchApp: (path: string, init?: RequestInit) => Promise<Response>) {
  async function signIn(): Promise<Player> {
    const cookie = await signInAnonymously(fetchApp);
    const { handle } = (await (await fetchApp('/api/v0/me', { headers: { cookie } })).json()) as { handle: string };
    const row = await env()
      .DB.prepare('select user_id from profile where handle = ?')
      .bind(handle)
      .first<{ user_id: string }>();
    return { cookie, handle, userId: row!.user_id };
  }

  const follow = (me: Player, rival: Player) =>
    fetchApp(`/api/v0/me/rivals/${rival.handle}`, {
      method: 'PUT',
      headers: { cookie: me.cookie, origin: ORIGIN },
    });

  async function addChart(name: string, noteCount: number, status: 'listed' | 'provisional' = 'listed') {
    const fingerprint = `bmfp0:${name}`;
    await env()
      .DB.prepare(
        `insert into chart (chart_fingerprint, title, note_count, play_fingerprints, document_key, status, created_at, updated_at)
     values (?, ?, ?, '[]', 'k', ?, 0, 0)`,
      )
      .bind(fingerprint, name, noteCount, status)
      .run();
    return fingerprint;
  }

  let scores = 0;

  /** Stores a play, and the personal best it makes unless it is one that moves none; the id of the play. */
  async function addPlay(player: Player, fingerprint: string, play: Play) {
    const { ex, lamp = 'FAILED', at = 1, ruleset = 'lr2', assisted = false, hidden = false, unranked = null } = play;
    const { gaugePick = 'GROOVE', gaugeType = 'GROOVE', gaugeFinal = null, givenUp = false, replay = 'public' } = play;
    const { outcome = null, revision = RULESET_REVISIONS[ruleset], fileSha256 = null } = play;
    const id = `score-${(scores += 1)}`;
    const rank = clearLampRank(lamp);
    const chart = await env()
      .DB.prepare('select note_count from chart where chart_fingerprint = ?')
      .bind(fingerprint)
      .first<{ note_count: number }>();
    const judgments = play.judgments ?? chart!.note_count;
    await env()
      .DB.prepare(
        `insert into score (id, submission_id, user_id, chart_fingerprint, play_fingerprint, played_ruleset, gauge, assisted,
       assist_flags, verification, server_engine, replay_key, hidden, unranked, replay_visibility, file_sha256, created_at, updated_at)
     values (?1, ?1, ?2, ?3, 'p', ?4, ?9, ?5, '[]', 'L4', 'e', 'r', ?6, ?7, ?10, ?11, ?8, ?8)`,
      )
      .bind(
        id,
        player.userId,
        fingerprint,
        ruleset,
        assisted ? 1 : 0,
        hidden ? 1 : 0,
        unranked,
        at,
        gaugePick,
        replay,
        fileSha256,
      )
      .run();
    await env()
      .DB.prepare(
        `insert into score_result (score_id, ruleset, ruleset_revision, ex_score, note_count, clear_lamp, miss_count,
       max_combo, gauge_type, gauge_final, judges, outcome)
     values (?, ?, ?, ?, ?, ?, 5, 0, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        ruleset,
        revision,
        ex,
        judgments,
        rank,
        gaugeType,
        gaugeFinal,
        JSON.stringify({ pgreat: 1, great: 0, good: 0, bad: 0, poor: givenUp ? 0 : judgments - 1, emptyPoor: 3 }),
        outcome,
      )
      .run();
    if (hidden || unranked !== null || outcome !== null || revision !== RULESET_REVISIONS[ruleset]) return id;
    await env()
      .DB.prepare(
        `insert or replace into best_score (user_id, chart_fingerprint, ruleset, assisted, best_ex, best_ex_score_id,
       best_ex_at, best_lamp, best_lamp_score_id, min_miss, min_miss_score_id, play_count, played_here, updated_at)
     values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?6, 5, ?6, 1, 1, ?7)`,
      )
      .bind(player.userId, fingerprint, ruleset, assisted ? 1 : 0, ex, id, at, rank)
      .run();
    return id;
  }

  return { signIn, follow, addChart, addPlay };
}
