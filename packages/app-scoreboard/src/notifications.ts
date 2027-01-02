import { errorReason } from '@be-music/service-auth-client/error-log';
import { noticeStatement, type NotificationItem, type NotificationText } from '@be-music/service-notifications';
import type { KindLabel } from '@be-music/service-notifications/page';
import type { Locale } from '@be-music/service-web-theme';
import { countedResultText } from './counted-plays.ts';
import type { Row } from './db/rows.ts';
import { chartHref, playerHref } from './pages/components/basics.ts';

/** What the Scoreboard tells players of (docs/scoreboard.md section 9.2). */
export const NOTIFICATION_KINDS = ['overtaken', 'rival-added'] as const;
type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** A rival who passes a player on several charts in a row is told of once. */
const OVERTAKEN_DELAY_MS = 10 * 60 * 1000;
/** Adding, removing and adding a rival again tells them no more than once in this time. */
const RIVAL_ADDED_QUIET_MS = 30 * 24 * 60 * 60 * 1000;

/** Stores notifications for a change that is made already: failing to tell of it must not fail the request. */
async function tell(what: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error(`Nobody was told of ${what}: ${errorReason(error)}`);
  }
}

/**
 * Tells the players who have a play's player as a rival that it passed their own best, under the ruleset it was played
 * with. It means the same as in the Overtaken folder (src/overtaken.ts): unassisted bests are compared, and a play tells
 * of the passing only if it is the rival's first above the player's present best. A player with a best on the chart may
 * learn of a rival's play there, listed or not (src/told-plays.ts).
 */
export const tellOvertaken = (DB: D1Database, scoreId: string, now: number): Promise<void> =>
  tell('a passed best', async () => {
    const play = await DB.prepare(
      `select s.chart_fingerprint, s.played_ruleset, s.user_id, c.title, p.handle, p.display_name
       from score s join chart c on c.chart_fingerprint = s.chart_fingerprint join profile p on p.user_id = s.user_id
       where s.id = ? and s.assisted = 0 and exists (select 1 from rival v where v.rival_user_id = s.user_id)`,
    )
      .bind(scoreId)
      .first<
        Row<'score', 'chart_fingerprint' | 'played_ruleset' | 'user_id'> &
          Row<'chart', 'title'> &
          Row<'profile', 'handle' | 'display_name'>
      >();
    if (play === null) return;
    await noticeStatement(DB, {
      kind: 'overtaken',
      groupKey: `overtaken:${play.user_id}`,
      item: {
        key: `${play.chart_fingerprint}:${play.played_ruleset}`,
        chart: play.chart_fingerprint,
        title: play.title,
        handle: play.handle,
        player: play.display_name,
      },
      recipients: {
        sql: `select v.user_id as account_id from score s
            join score_result r on r.score_id = s.id and r.ruleset = s.played_ruleset
            join rival v on v.rival_user_id = s.user_id
            join best_score m on m.user_id = v.user_id and m.chart_fingerprint = s.chart_fingerprint
              and m.ruleset = r.ruleset and m.assisted = 0
          where s.id = ? and s.assisted = 0 and ${countedResultText('s', 'r')} and r.ex_score > m.best_ex
            and not exists (select 1 from score e
              join score_result er on er.score_id = e.id and er.ruleset = r.ruleset
              where e.user_id = s.user_id and e.chart_fingerprint = s.chart_fingerprint and e.id <> s.id
                and e.assisted = 0 and ${countedResultText('e', 'er')} and er.ex_score > m.best_ex)`,
        params: [scoreId],
      },
      now,
      delayMs: OVERTAKEN_DELAY_MS,
    }).run();
  });

/** Tells the player `handle` names that `userId` added them as a rival. */
export const tellRivalAdded = (DB: D1Database, userId: string, handle: string, now: number): Promise<void> =>
  tell('a new rival', async () => {
    const follower = await DB.prepare('select handle, display_name from profile where user_id = ?')
      .bind(userId)
      .first<Row<'profile', 'handle' | 'display_name'>>();
    if (follower === null) return;
    await noticeStatement(DB, {
      kind: 'rival-added',
      groupKey: `rival-added:${userId}`,
      item: { key: userId, handle: follower.handle, player: follower.display_name },
      recipients: { sql: 'select user_id as account_id from profile where handle = ?', params: [handle.toLowerCase()] },
      now,
      quietMs: RIVAL_ADDED_QUIET_MS,
    }).run();
  });

const TEXT = {
  en: {
    kinds: { overtaken: 'A rival passes your score', 'rival-added': 'Someone adds you as a rival' },
    untitled: 'Untitled chart',
    overtaken: (player: string, title: string) => `${player} passed your score on “${title}”`,
    overtakenMany: (player: string, count: number) => `${player} passed your scores on ${count} charts`,
    rivalAdded: (player: string) => `${player} added you as a rival`,
    list: ', ',
  },
  ja: {
    kinds: { overtaken: 'ライバルにスコアを抜かれたとき', 'rival-added': 'ライバルに追加されたとき' },
    untitled: '無題の譜面',
    overtaken: (player: string, title: string) => `${player} さんに「${title}」のスコアを抜かれました`,
    overtakenMany: (player: string, count: number) => `${player} さんに ${count} 譜面のスコアを抜かれました`,
    rivalAdded: (player: string) => `${player} さんがあなたをライバルに追加しました`,
    list: '、',
  },
} as const;

export const kindLabels = (locale: Locale): KindLabel[] =>
  NOTIFICATION_KINDS.map((kind) => ({ kind, label: TEXT[locale].kinds[kind] }));

/** A stored notification in words. */
export function describeNotification(
  kind: string,
  items: readonly NotificationItem[],
  locale: Locale,
): NotificationText {
  const t = TEXT[locale];
  const latest = items.at(-1)!;
  const player = String(latest.player);
  const playerPage = playerHref(String(latest.handle));
  switch (kind as NotificationKind) {
    case 'rival-added':
      return { title: t.rivalAdded(player), href: playerPage };
    case 'overtaken': {
      // A chart passed under two rulesets is one chart.
      const titles = new Map(items.map(({ chart, title }) => [String(chart), String(title || t.untitled)]));
      return titles.size === 1
        ? { title: t.overtaken(player, [...titles.values()][0]!), href: chartHref(String(latest.chart)) }
        : {
            title: t.overtakenMany(player, titles.size),
            body: [...titles.values()].join(t.list),
            href: playerPage,
          };
    }
  }
}
