import { html, renderHTML } from '@be-music/service-web-theme/server';
import { eq } from 'drizzle-orm';
import { profile } from '../db/schema.ts';
import { HelpTip } from './components/help-tip.ts';
import { openDatabase } from '../db/client.ts';
import { RecentScoresList, RivalStatus } from './components/lists.ts';
import { CourseRunsList } from './components/course-lists.ts';
import { loadRecentCourseRuns } from '../courses/runs.ts';
import { Details, DistributionCard, JudgeTotalsCard, Stats } from './components/cards.ts';
import { Avatar, LocalTime, playerHref, SectionHeading, Tag } from './components/basics.ts';
import { loadPlayer, loadRecentScores } from './data.ts';
import { formatPercent, formatPlayTime, RULESET_LABELS } from './format.ts';
import { Layout, PageHeader } from './layout.ts';
import {
  day,
  displayRuleset,
  meta,
  notFound,
  PAGE_CACHE,
  pageMessages,
  RECENT_LIMIT,
  validOrigin,
  when,
  type PageContext,
} from './page.ts';
import { loadPlayerStats } from './stats.ts';
import { redirectFormerHandle } from './former-handle.ts';
import { loadRivalRelation } from '../rivals.ts';
import { listDifficultyTables } from '../tables/progress.ts';
import { PlayerTablesCard } from './tables.ts';

const MAX_BIO_LENGTH = 2000;

export async function savePlayerBio(c: PageContext<'/players/:handle/bio'>) {
  const viewer = c.get('viewer');
  if (!viewer || !validOrigin(c) || viewer.handle !== c.req.param('handle')) return c.body(null, 403);
  const body = await c.req.parseBody();
  if (typeof body.bio !== 'string') return c.body(null, 400);
  const bio = body.bio.replace(/\r\n?/g, '\n').trim();
  if (bio.length > MAX_BIO_LENGTH) return c.text(pageMessages(c).player.bioTooLong, 400);
  await openDatabase(c.env.DB).update(profile).set({ bio }).where(eq(profile.userId, viewer.userId));
  return c.redirect(playerHref(viewer.handle), 303);
}

/** A player's figures and newest plays. */
export async function playerPage(c: PageContext<'/players/:handle'>) {
  const messages = pageMessages(c);
  const db = openDatabase(c.env.DB);
  const player = await loadPlayer(db, c.req.param('handle'));
  if (player === undefined) return (await redirectFormerHandle(c, c.req.param('handle'))) ?? notFound(c, 'player');
  const ruleset = displayRuleset(c);
  const owner = c.get('viewer')?.handle === player.handle ? { ownerUserId: c.get('viewer')!.userId } : {};
  const viewer = c.get('viewer');
  const other = viewer !== null && viewer.userId !== player.userId;
  const [tables, relation, stats, scores, runs] = await Promise.all([
    c.env.SHOW_TABLE_PROGRESS === 'true' ? listDifficultyTables(db) : [],
    // How the viewer stands to this player, for the rival and block buttons on another player's page.
    other ? loadRivalRelation(db, viewer.userId, player.userId) : undefined,
    loadPlayerStats(db, player.userId, ruleset),
    loadRecentScores(db, {
      limit: RECENT_LIMIT,
      ruleset,
      includeAnonymous: true,
      ...owner,
      handle: player.handle,
    }),
    // Their course runs, the hidden ones only to them.
    c.env.SHOW_COURSE_RUNS === 'true'
      ? loadRecentCourseRuns(db, {
          limit: RECENT_LIMIT,
          ruleset,
          includeAnonymous: true,
          ...owner,
          handle: player.handle,
        })
      : [],
  ]);
  c.header('cache-control', PAGE_CACHE);
  const t = pageMessages(c);
  const label = (id: string) => t.rules.name(RULESET_LABELS[id] ?? id);
  const rules = label(ruleset);
  return c.html(
    renderHTML(
      Layout({
        meta: meta(c, player.displayName, t.player.description(player.displayName, player.handle), [
          { label: player.displayName, kind: 'player' },
        ]),
        children: html`${PageHeader({
            title: html`<span class="inline-flex items-center gap-3"
              >${Avatar({ src: player.avatarUrl, size: 40 })}${player.displayName}</span
            >`,
            children: html`@${player.handle}${player.anonymous ? Tag({ children: html`${t.lists.anonymous}` }) : null}`,
          })}
          ${player.bio ? html`<p class="max-w-prose whitespace-pre-wrap [overflow-wrap:anywhere] has-[+details[open]]:hidden" dir="auto">${player.bio}</p>` : null}
          ${
            viewer?.userId === player.userId
              ? html`<details class="max-w-prose">
                  <summary class="cursor-pointer text-sm font-medium">
                    ${player.bio ? t.player.editBio : t.player.addBio}
                  </summary>
                  <form
                    method="post"
                    action=${playerHref(player.handle) + '/bio'}
                    hx-boost="false"
                    class="mt-3 grid gap-3"
                  >
                    <label class="label" for="player-bio">${t.player.bio}</label>
                    <textarea
                      id="player-bio"
                      class="textarea w-full"
                      name="bio"
                      rows="4"
                      maxlength=${MAX_BIO_LENGTH}
                      aria-describedby="bio-hint"
                    >
${player.bio}</textarea>
                    <p id="bio-hint" class="text-muted-foreground text-sm">${t.player.bioHint}</p>
                    <button class="btn justify-self-start" data-size="sm" type="submit">${t.player.saveBio}</button>
                  </form>
                </details>`
              : null
          }
          ${
            relation === undefined
              ? null
              : html`<div data-rival-scope class="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    class="btn"
                    data-size="sm"
                    data-variant=${relation.rival ? 'outline' : 'primary'}
                    data-account-action=${relation.rival ? 'remove-rival' : 'add-rival'}
                    data-player-handle=${player.handle}
                    title=${t.player.rivalHelp}
                  >
                    ${relation.rival ? t.player.removeRival : t.player.addRival}</button
                  ><button
                    type="button"
                    class="btn"
                    data-size="sm"
                    data-variant="ghost"
                    data-account-action=${relation.blocked ? 'unblock-player' : 'block-player'}
                    data-player-handle=${player.handle}
                    data-block-name=${relation.blocked ? undefined : player.displayName}
                    title=${t.player.blockHelp}
                  >
                    ${relation.blocked ? t.player.unblock : t.player.block}
                  </button>
                  ${RivalStatus()}
                </div>`
          }${Stats({
            items: [
              [t.player.stats.plays, stats.plays],
              [t.player.stats.charts, stats.charts],
              [t.player.stats.playTime, formatPlayTime(stats.playTimeMs, t.duration)],
              [t.player.stats.notes, stats.notes.toLocaleString('en-US')],
              [t.player.stats.averageRate, formatPercent(stats.averageRate)],
              [t.player.stats.lastPlayed, day(stats.lastPlayedAt)],
            ],
          })}${JudgeTotalsCard({ judges: stats.judges, ruleset: rules }, messages)}
          <div class="grid gap-6 lg:grid-cols-2">
            ${DistributionCard(
              {
                title: t.player.clearLamps,
                description: t.player.clearLampsLead(rules),
                distribution: stats.lamps,
                kind: 'lamp',
                showEmpty: true,
              },
              messages,
            )}${DistributionCard(
              {
                title: t.player.djRanks,
                description: t.player.djRanksLead(rules),
                distribution: stats.djRanks,
                kind: 'dj-rank',
                showEmpty: true,
              },
              messages,
            )}
          </div>
          ${PlayerTablesCard({ handle: player.handle, tables }, messages)}${Details({
            title: t.player.details,
            rows: [
              [t.player.joined, LocalTime({ at: player.joinedAt })],
              [t.player.firstPlay, when(stats.firstPlayedAt)],
              [
                html`<span class="inline-flex items-center gap-0.5"
                  >${t.player.playedUnder}${HelpTip(
                    { topic: 'rules', label: t.player.playedUnder, children: html`${t.player.playedUnderHelp}` },
                    messages,
                  )}</span
                >`,
                stats.playsByRuleset.length === 0
                  ? '-'
                  : stats.playsByRuleset
                      .map((entry) => t.player.playsUnder(label(entry.ruleset), entry.count))
                      .join(' · '),
              ],
            ],
          })}
          <section class="space-y-3" aria-labelledby="latest-plays">
            ${SectionHeading({ id: 'latest-plays', children: html`${t.player.latestPlays}` })}${RecentScoresList(
              {
                scores: scores,
                infos: new Map(scores.map((entry) => [entry.scoreId, entry.info])),
                showPlayer: false,
                empty: t.player.empty,
              },
              messages,
            )}
          </section>
          ${
            runs.length > 0
              ? html`<section class="space-y-3" aria-labelledby="latest-runs">
                  ${SectionHeading({ id: 'latest-runs', children: html`${t.player.latestRuns}` })}${CourseRunsList(
                    { runs: runs, showPlayer: false, empty: '' },
                    messages,
                  )}
                </section>`
              : null
          }`,
      }),
    ),
  );
}
