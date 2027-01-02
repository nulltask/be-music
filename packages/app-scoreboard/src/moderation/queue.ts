import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import type { Cell, Row } from '../db/rows.ts';
import type { ModerationAction, ModerationSubject } from './actions.ts';

/** Rows of a page of the moderators' lists. */
export const QUEUE_PAGE = 50;

/** One page of a list, and whether another follows. */
export interface QueuePage<Item> {
  items: Item[];
  more: boolean;
}

/** What a list tells of a play, a course run or a player. */
export interface ModeratedSubject {
  kind: ModerationSubject;
  id: string;
  /** The chart's title or the course's name; null for a player, and for a chart without one. */
  title: string | null;
  /** The chart of a play. */
  fingerprint: string | null;
  handle: Cell<'profile', 'handle'>;
  display_name: Cell<'profile', 'display_name'>;
  /** Hidden by its player alone, so moderators cannot open it. */
  closed: number;
  played_at: number | null;
  played_ruleset: Cell<'score', 'played_ruleset'> | null;
  /** The figures under the ruleset it was played with, when the Scoreboard stores them. */
  ex_score: Cell<'score_result', 'ex_score'> | null;
  note_count: Cell<'score_result', 'note_count'> | null;
}

export interface OpenReport extends ModeratedSubject {
  reason: Cell<'score_report', 'reason'>;
  reporter_id: Cell<'score_report', 'reporter_id'>;
  reporter_handle: Cell<'profile', 'handle'> | null;
  reported_at: number;
}

/** The columns of {@link ModeratedSubject} a play (`s`) or run has, from its chart (`c`) or course and result (`x`). */
const PLAY = sql.raw(`'score' as kind, s.id, c.title, s.chart_fingerprint as fingerprint, s.user_id as player_id,
  s.hidden = 1 and s.moderated = 0 and s.withheld = 0 as closed, s.created_at as played_at, s.played_ruleset,
  x.ex_score, x.note_count`);
const PLAY_JOINS = sql.raw(`join chart c on c.chart_fingerprint = s.chart_fingerprint
  left join score_result x on x.score_id = s.id and x.ruleset = s.played_ruleset`);
const RUN = sql.raw(`'course-score' as kind, s.id, c.name as title, null as fingerprint, s.user_id as player_id,
  s.hidden = 1 and s.moderated = 0 and s.withheld = 0 as closed, s.created_at as played_at, s.played_ruleset,
  x.ex_score, x.note_count`);
const RUN_JOINS = sql.raw(`join course c on c.course_fingerprint = s.course_fingerprint
  left join course_score_result x on x.course_score_id = s.id and x.ruleset = s.played_ruleset`);
const PLAYER = (column: string) =>
  sql.raw(`'player' as kind, ${column} as id, null as title, null as fingerprint, ${column} as player_id, 0 as closed,
  null as played_at, null as played_ruleset, null as ex_score, null as note_count`);

/** A page of `query`, which is asked for one row more than it shows. */
async function readPage<Item>(db: Database, page: number, query: SQL): Promise<QueuePage<Item>> {
  const rows = await db.all<Item>(sql`${query} limit ${QUEUE_PAGE + 1} offset ${(page - 1) * QUEUE_PAGE}`);
  return { items: rows.slice(0, QUEUE_PAGE), more: rows.length > QUEUE_PAGE };
}

/** The reports no moderator has decided, of plays, course runs and players, oldest first. */
export const listOpenReports = (db: Database, page: number): Promise<QueuePage<OpenReport>> =>
  readPage(
    db,
    page,
    sql`select item.*, p.handle, p.display_name, q.handle as reporter_handle from (
      select ${PLAY}, r.reason, r.reporter_id, r.created_at as reported_at
        from score_report r join score s on s.id = r.score_id ${PLAY_JOINS} where r.resolved_at is null
      union all
      select ${RUN}, r.reason, r.reporter_id, r.created_at
        from course_score_report r join course_score s on s.id = r.course_score_id ${RUN_JOINS}
        where r.resolved_at is null
      union all
      select ${PLAYER('r.player_id')}, r.reason, r.reporter_id, r.created_at
        from player_report r where r.resolved_at is null
    ) item join profile p on p.user_id = item.player_id left join profile q on q.user_id = item.reporter_id
    order by reported_at, item.id, reporter_id`,
  );

/** The plays, course runs and profiles moderators keep hidden, the last hidden first. */
export const listHeld = (db: Database, page: number): Promise<QueuePage<ModeratedSubject>> =>
  readPage(
    db,
    page,
    sql`select item.*, p.handle, p.display_name from (
      select ${PLAY}, s.updated_at as held_at from score s ${PLAY_JOINS} where s.moderated = 1
      union all
      select ${RUN}, s.updated_at from course_score s ${RUN_JOINS} where s.moderated = 1
      union all
      select ${PLAYER('h.user_id')}, h.updated_at from profile h where h.withheld is not null
    ) item join profile p on p.user_id = item.player_id
    order by held_at desc, item.id`,
  );

export interface SuspendedPlayer extends Row<'profile', 'handle' | 'display_name'> {
  id: Cell<'player_suspension', 'user_id'>;
  suspended_at: number;
}

/** The suspended players, the last suspended first. */
export const listSuspended = (db: Database, page: number): Promise<QueuePage<SuspendedPlayer>> =>
  readPage(
    db,
    page,
    sql`select p.user_id as id, p.handle, p.display_name, b.created_at as suspended_at
      from player_suspension b join profile p on p.user_id = b.user_id order by b.created_at desc, p.user_id`,
  );

export interface HistoryEntry extends Pick<ModeratedSubject, 'kind' | 'id' | 'title' | 'fingerprint' | 'handle'> {
  action: ModerationAction;
  note: string;
  moderator_handle: string | null;
  acted_at: number;
}

/** What moderators did, newest first: everything, or what was about one player. */
export const listHistory = (db: Database, page: number, playerId?: string): Promise<QueuePage<HistoryEntry>> =>
  readPage(
    db,
    page,
    sql`select a.action, a.subject_kind as kind, a.subject_id as id, coalesce(c.title, o.name) as title,
        s.chart_fingerprint as fingerprint, p.handle, a.note, m.handle as moderator_handle, a.created_at as acted_at
      from moderation_action a join profile p on p.user_id = a.player_id
        left join profile m on m.user_id = a.moderator_id
        left join score s on a.subject_kind = 'score' and s.id = a.subject_id
        left join chart c on c.chart_fingerprint = s.chart_fingerprint
        left join course_score cs on a.subject_kind = 'course-score' and cs.id = a.subject_id
        left join course o on o.course_fingerprint = cs.course_fingerprint
      ${playerId === undefined ? sql`` : sql`where a.player_id = ${playerId}`}
      order by a.id desc`,
  );
