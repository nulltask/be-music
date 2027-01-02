import { percentDecoded } from '@be-music/service-web-theme';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { avatarURL } from './avatars.ts';
import { countedResult } from './counted-plays.ts';
import type { Database } from './db/client.ts';
import type { Cell, Row } from './db/rows.ts';
import { chart, event, eventChart, eventEntry, profile, user } from './db/schema.ts';
import { chartJudgmentCount } from './judgment-count.ts';
import { isRuleset, type RulesetId } from './rulesets.ts';

/** The limits of an event (docs/scoreboard.md section 9.1). */
export const EVENT_LIMITS = {
  titleLength: 80,
  descriptionLength: 500,
  charts: 10,
  /** The longest period, start to end. */
  durationMs: 92 * 24 * 60 * 60 * 1000,
  /** Events one player may own at a time. */
  owned: 20,
  /** Players one event takes. */
  entries: 500,
} as const;

export interface EventInput {
  title: string;
  description?: string;
  ruleset: string;
  startsAt: number;
  endsAt: number;
  /** Chart fingerprints, or links to chart pages. */
  charts: readonly string[];
}

export interface EventSummary {
  id: string;
  title: string;
  description: string;
  ruleset: RulesetId;
  startsAt: number;
  endsAt: number;
  owner: { handle: string; displayName: string };
  entryCount: number;
}

export interface EventChartInfo {
  chartFingerprint: string;
  title: string | null;
  artist: string | null;
  noteCount: number;
  /** The judgments the event's ruleset gives the chart: half of its maximum EX score. */
  judgmentCount: number;
}

export interface EventRankingRow {
  rank: number;
  handle: string;
  displayName: string;
  anonymous: boolean;
  avatarUrl: string;
  /** The sum of the best EX scores over the event's charts. */
  totalEX: number;
  /** One per chart, in the event's order: the best play in the period, or null without one. */
  charts: Array<{ exScore: number; scoreId: string } | null>;
}

export interface EventDetail extends EventSummary {
  charts: EventChartInfo[];
  /** The most EX score a player can total: two per judgment of the charts. */
  maxEX: number;
  ranking: EventRankingRow[];
}

export type EventPhase = 'upcoming' | 'open' | 'closed';

/** Where an event is in its period at `now`. */
export function eventPhase(period: { startsAt: number; endsAt: number }, now: number): EventPhase {
  if (now < period.startsAt) return 'upcoming';
  return now < period.endsAt ? 'open' : 'closed';
}

/**
 * The chart fingerprint a line of the event form names: a fingerprint as it is, or the last path segment of a link to
 * a chart page (`…/charts/<fingerprint>`, query and fragment dropped). Empty for a blank line.
 */
export function parseEventChartReference(reference: string): string {
  const text = reference.trim();
  if (text.length === 0) return '';
  const path = text.replace(/[?#].*$/u, '').replace(/\/+$/u, '');
  const segment = path.slice(path.lastIndexOf('/') + 1);
  return percentDecoded(segment) ?? segment;
}

export type EventInputError =
  | 'invalid-event-title'
  | 'invalid-event-description'
  | 'invalid-event-ruleset'
  | 'invalid-event-period'
  | 'invalid-event-charts';

export interface NormalizedEventInput {
  title: string;
  description: string;
  ruleset: RulesetId;
  startsAt: number;
  endsAt: number;
  chartFingerprints: string[];
}

/**
 * Checks an event before it is stored: a title, a ruleset the Scoreboard ranks, a period that ends after it starts,
 * after `now` and within {@link EVENT_LIMITS}, and one to ten different charts. Whether the charts exist is the
 * database's to say.
 */
export function normalizeEventInput(
  input: EventInput,
  now: number,
): { ok: true; event: NormalizedEventInput } | { ok: false; error: EventInputError } {
  const title = input.title.trim();
  if (title.length === 0 || title.length > EVENT_LIMITS.titleLength) return { ok: false, error: 'invalid-event-title' };
  const description = (input.description ?? '').trim();
  if (description.length > EVENT_LIMITS.descriptionLength) return { ok: false, error: 'invalid-event-description' };
  if (!isRuleset(input.ruleset)) return { ok: false, error: 'invalid-event-ruleset' };
  const { startsAt, endsAt } = input;
  if (
    !Number.isSafeInteger(startsAt) ||
    !Number.isSafeInteger(endsAt) ||
    startsAt < 0 ||
    !Number.isFinite(new Date(endsAt).getTime()) ||
    endsAt <= startsAt ||
    endsAt <= now ||
    endsAt - startsAt > EVENT_LIMITS.durationMs
  ) {
    return { ok: false, error: 'invalid-event-period' };
  }
  const chartFingerprints = [...new Set(input.charts.map(parseEventChartReference).filter((fp) => fp.length > 0))];
  if (chartFingerprints.length === 0 || chartFingerprints.length > EVENT_LIMITS.charts) {
    return { ok: false, error: 'invalid-event-charts' };
  }
  return { ok: true, event: { title, description, ruleset: input.ruleset, startsAt, endsAt, chartFingerprints } };
}

export type EventCreation =
  | { ok: true; id: string }
  | { ok: false; status: 400; error: EventInputError; detail?: string }
  | { ok: false; status: 403; error: 'account-required' }
  | { ok: false; status: 409; error: 'event-limit' };

/**
 * Creates an event and enters its owner. Guest accounts cannot own one (they cost nothing to make); they can join.
 * A chart the Scoreboard has no play of cannot be in an event: `detail` names the first one.
 */
export async function createEvent(
  db: Database,
  ownerUserId: string,
  input: EventInput,
  options: { now: number; newId: () => string },
): Promise<EventCreation> {
  const normalized = normalizeEventInput(input, options.now);
  if (!normalized.ok) return { ok: false, status: 400, error: normalized.error };
  const [owner] = await db.select({ anonymous: user.isAnonymous }).from(user).where(eq(user.id, ownerUserId));
  if (owner === undefined || owner.anonymous === true) return { ok: false, status: 403, error: 'account-required' };
  const { chartFingerprints, ...fields } = normalized.event;
  const known = await db
    .select({ chartFingerprint: chart.chartFingerprint })
    .from(chart)
    .where(
      and(
        inArray(chart.chartFingerprint, chartFingerprints),
        sql`exists (select 1 from score s where s.chart_fingerprint = ${chart.chartFingerprint})`,
      ),
    );
  const knownSet = new Set(known.map((row) => row.chartFingerprint));
  const unknown = chartFingerprints.find((fp) => !knownSet.has(fp));
  if (unknown !== undefined) return { ok: false, status: 400, error: 'invalid-event-charts', detail: unknown };
  const id = options.newId();
  // The batch serializes competing creations. When the owner has no room, the child inserts also select no rows.
  const d1 = db.$client;
  const [created] = await d1.batch([
    d1
      .prepare(`insert into event (id, owner_user_id, title, description, ruleset, starts_at, ends_at, created_at)
      select ?, ?, ?, ?, ?, ?, ?, ? where (select count(*) from event where owner_user_id = ?) < ?`)
      .bind(
        id,
        ownerUserId,
        fields.title,
        fields.description,
        fields.ruleset,
        fields.startsAt,
        fields.endsAt,
        options.now,
        ownerUserId,
        EVENT_LIMITS.owned,
      ),
    d1
      .prepare(`insert into event_chart (event_id, position, chart_fingerprint)
      select e.id, j.key, j.value from event e, json_each(?) j where e.id = ?`)
      .bind(JSON.stringify(chartFingerprints), id),
    d1
      .prepare(`insert into event_entry (event_id, user_id, created_at)
      select id, owner_user_id, created_at from event where id = ?`)
      .bind(id),
  ]);
  if (created!.meta.changes === 0) return { ok: false, status: 409, error: 'event-limit' };
  return { ok: true, id };
}

/** Deletes an event its owner asks to delete. `not-found` also answers for someone else's event. */
export async function deleteEvent(db: Database, eventId: string, userId: string): Promise<boolean> {
  const deleted = await db
    .delete(event)
    .where(and(eq(event.id, eventId), eq(event.ownerUserId, userId)))
    .returning({ id: event.id });
  return deleted.length > 0;
}

export type EventEntryChange =
  | { ok: true; created: boolean }
  | { ok: false; status: 404; error: 'not-found' }
  | { ok: false; status: 409; error: 'event-closed' | 'event-full' };

/** Enters a player in an event that has not ended. Plays made in the period before joining count too. */
export async function joinEvent(db: Database, eventId: string, userId: string, now: number): Promise<EventEntryChange> {
  const added = await db.all(sql`
    insert into event_entry (event_id, user_id, created_at)
    select id, ${userId}, ${now} from event
    where id = ${eventId} and ends_at > ${now}
      and (select count(*) from event_entry where event_id = ${eventId}) < ${EVENT_LIMITS.entries}
    on conflict do nothing returning event_id`);
  if (added.length > 0) return { ok: true, created: true };
  const [found] = await db.all<Row<'event', 'ends_at'> & { joined: number }>(sql`
    select ends_at, exists (select 1 from event_entry where event_id = ${eventId} and user_id = ${userId}) as joined
    from event where id = ${eventId}`);
  if (!found) return { ok: false, status: 404, error: 'not-found' };
  if (found.joined) return { ok: true, created: false };
  if (now >= found.ends_at) return { ok: false, status: 409, error: 'event-closed' };
  return { ok: false, status: 409, error: 'event-full' };
}

/** Takes a player out of an event. Their plays stay; only the event stops ranking them. */
export async function leaveEvent(db: Database, eventId: string, userId: string): Promise<void> {
  await db.delete(eventEntry).where(and(eq(eventEntry.eventId, eventId), eq(eventEntry.userId, userId)));
}

const SUMMARY_COLUMNS = {
  id: event.id,
  title: event.title,
  description: event.description,
  ruleset: event.ruleset,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  ownerHandle: profile.handle,
  ownerName: profile.displayName,
  entryCount: sql<number>`(select count(*) from event_entry e where e.event_id = ${event.id})`,
};

function toSummary(row: {
  id: string;
  title: string;
  description: string;
  ruleset: string;
  startsAt: Date;
  endsAt: Date;
  ownerHandle: string;
  ownerName: string;
  entryCount: number;
}): EventSummary {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    ruleset: row.ruleset as RulesetId,
    startsAt: row.startsAt.getTime(),
    endsAt: row.endsAt.getTime(),
    owner: { handle: row.ownerHandle, displayName: row.ownerName },
    entryCount: row.entryCount,
  };
}

/** The events a player owns or has joined, the latest to end first. */
export async function listEventsOf(db: Database, userId: string): Promise<EventSummary[]> {
  const rows = await db
    .select(SUMMARY_COLUMNS)
    .from(event)
    .innerJoin(profile, eq(profile.userId, event.ownerUserId))
    .where(
      // Names the player's few events, so the list does not ask of every event whether the player joined it.
      sql`${event.id} in (select id from event where owner_user_id = ${userId}
        union all select event_id from event_entry where user_id = ${userId})`,
    )
    .orderBy(desc(event.endsAt), asc(event.id));
  return rows.map(toSummary);
}

/** Whether a player owns an event, and whether they have joined it. */
export async function loadEventRelation(
  db: Database,
  eventId: string,
  userId: string,
): Promise<{ owner: boolean; joined: boolean }> {
  const [[owned], [entry]] = await Promise.all([
    db
      .select({ id: event.id })
      .from(event)
      .where(and(eq(event.id, eventId), eq(event.ownerUserId, userId))),
    db
      .select({ userId: eventEntry.userId })
      .from(eventEntry)
      .where(and(eq(eventEntry.eventId, eventId), eq(eventEntry.userId, userId))),
  ]);
  return { owner: owned !== undefined, joined: entry !== undefined };
}

/**
 * An event with its charts and its ranking: for each player who joined, their best EX score on each chart among the
 * plays accepted in the period (unassisted, ranked, not hidden) under the event's ruleset, and the sum. Players are
 * ordered by the sum, then by who joined first; equal sums share a rank. `undefined` when there is no such event.
 */
export async function loadEvent(db: Database, eventId: string): Promise<EventDetail | undefined> {
  const [found] = await db
    .select(SUMMARY_COLUMNS)
    .from(event)
    .innerJoin(profile, eq(profile.userId, event.ownerUserId))
    .where(eq(event.id, eventId));
  if (found === undefined) return undefined;
  const summary = toSummary(found);
  const [charts, players, bests] = await Promise.all([
    db
      .select({
        chartFingerprint: eventChart.chartFingerprint,
        title: chart.title,
        artist: chart.artist,
        noteCount: chart.noteCount,
        judgmentCount: chartJudgmentCount(chart, summary.ruleset),
      })
      .from(eventChart)
      .innerJoin(chart, eq(chart.chartFingerprint, eventChart.chartFingerprint))
      .where(eq(eventChart.eventId, eventId))
      .orderBy(asc(eventChart.position)),
    db
      .select({
        userId: eventEntry.userId,
        handle: profile.handle,
        displayName: profile.displayName,
        anonymous: user.isAnonymous,
        avatarKey: profile.avatarKey,
      })
      .from(eventEntry)
      .innerJoin(profile, eq(profile.userId, eventEntry.userId))
      .innerJoin(user, eq(user.id, eventEntry.userId))
      .where(eq(eventEntry.eventId, eventId))
      .orderBy(asc(eventEntry.createdAt), asc(eventEntry.userId)),
    // SQLite takes the bare `s.id` from the row that holds the maximum.
    db.all<
      Row<'event_entry', 'user_id'> &
        Row<'event_chart', 'position'> &
        Row<'score_result', 'ex_score'> & { score_id: Cell<'score', 'id'> }
    >(sql`
      select en.user_id, ec.position, max(r.ex_score) as ex_score, s.id as score_id
      from event_entry en
      join event_chart ec on ec.event_id = en.event_id
      join score s on s.user_id = en.user_id and s.chart_fingerprint = ec.chart_fingerprint
        and s.assisted = 0
        and s.created_at >= ${summary.startsAt} and s.created_at < ${summary.endsAt}
      join score_result r on r.score_id = s.id and r.ruleset = ${summary.ruleset}
      where en.event_id = ${eventId} and ${countedResult('s', 'r')}
      group by en.user_id, ec.position`),
  ]);
  const byPlayer = new Map<string, EventRankingRow['charts']>();
  for (const player of players)
    byPlayer.set(
      player.userId,
      charts.map(() => null),
    );
  for (const best of bests) {
    const cells = byPlayer.get(best.user_id);
    if (cells !== undefined && best.position < cells.length) {
      cells[best.position] = { exScore: best.ex_score, scoreId: best.score_id };
    }
  }
  const rows = players.map((player) => {
    const cells = byPlayer.get(player.userId)!;
    return {
      rank: 0,
      handle: player.handle,
      displayName: player.displayName,
      anonymous: player.anonymous === true,
      avatarUrl: avatarURL(player.handle, player.avatarKey),
      totalEX: cells.reduce((sum, cell) => sum + (cell?.exScore ?? 0), 0),
      charts: cells,
    };
  });
  return {
    ...summary,
    charts,
    maxEX: charts.reduce((sum, entry) => sum + entry.judgmentCount * 2, 0),
    ranking: rankEventRows(rows),
  };
}

/** Orders rows by total EX score, keeping the given order among equals, and numbers them; equal totals share a rank. */
export function rankEventRows<T extends { totalEX: number; rank: number }>(rows: readonly T[]): T[] {
  const sorted = rows.map((row, index) => ({ row, index }));
  sorted.sort((left, right) => right.row.totalEX - left.row.totalEX || left.index - right.index);
  let rank = 0;
  return sorted.map(({ row }, index) => {
    if (index === 0 || row.totalEX !== sorted[index - 1]!.row.totalEX) rank = index + 1;
    return { ...row, rank };
  });
}
