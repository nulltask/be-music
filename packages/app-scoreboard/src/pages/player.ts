import { html, renderHTML } from '@be-music/service-web-theme/server';
import type { Messages } from './i18n/index.ts';
import { ExternalLink, TriangleAlert } from 'lucide-static';
import { Icon } from './components/icon.ts';
import { parseProfileLinks } from './profile-links.ts';
import { socialServiceOf } from './social-links.ts';
import { and, eq, isNull } from 'drizzle-orm';
import { profile } from '../db/schema.ts';
import { HelpTip } from './components/help-tip.ts';
import { openDatabase } from '../db/client.ts';
import { RecentScoresList, RivalStatus } from './components/lists.ts';
import { CourseRunsList } from './components/course-lists.ts';
import { loadRecentCourseRuns } from '../courses/runs.ts';
import { Details, DistributionCard, JudgeTotalsCard, Stats } from './components/cards.ts';
import { hasReported } from '../moderation/reports.ts';
import { listHistory } from '../moderation/queue.ts';
import { isSuspended } from '../moderation/suspension.ts';
import { PlayerModerationCard, ReportForm } from './components/moderation.ts';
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
  // Older tabs post only the bio. An explicit blank links field clears all links.
  if (body.links !== undefined && typeof body.links !== 'string') return c.body(null, 400);
  const links = body.links === undefined ? undefined : parseProfileLinks(body.links);
  if (typeof links === 'string') {
    const t = pageMessages(c).player;
    return c.text(links === 'tooMany' ? t.tooManyLinks : t.invalidLink, 400);
  }
  const saved = await openDatabase(c.env.DB)
    .update(profile)
    .set({ bio, links })
    // A hidden profile waits for a moderator as its player left it.
    .where(and(eq(profile.userId, viewer.userId), isNull(profile.withheld)))
    .returning({ userId: profile.userId });
  if (saved.length === 0) return c.text(pageMessages(c).moderation.profileHidden, 403);
  return c.redirect(playerHref(viewer.handle), 303);
}

/** The links to known services as a row of logos, then the others spelled out; each group in the order entered. */
function profileLinks(links: readonly string[], t: Messages['player']) {
  const entries = links.map((link) => ({ link, text: link.slice('https://'.length), service: socialServiceOf(link) }));
  const social = entries.flatMap(({ service, ...entry }) => (service ? [{ ...entry, service }] : []));
  const others = entries.filter(({ service }) => service === undefined);
  return html`${
    social.length
      ? html`<ul class="-ml-2 flex flex-wrap gap-1" aria-label=${t.socialLinks}>
          ${social.map(
            ({ link, text, service }) =>
              html`<li>
                <a
                  class="btn"
                  data-variant="ghost"
                  data-size="icon"
                  href=${link}
                  target="_blank"
                  rel="nofollow ugc noopener noreferrer"
                  title=${`${service.name}: ${text}`}
                  aria-label=${`${service.name}: ${text}`}
                  >${Icon({ svg: service.svg, class: '[&>svg]:size-5' })}</a
                >
              </li>`,
          )}
        </ul>`
      : null
  }${
    others.length
      ? html`<ul class="grid min-w-0 gap-2 text-sm" aria-label=${t.links}>
          ${others.map(
            ({ link, text }) =>
              html`<li class="min-w-0">
                <a
                  class="inline-flex max-w-full items-start gap-2"
                  href=${link}
                  target="_blank"
                  rel="nofollow ugc noopener noreferrer"
                >
                  ${Icon({ svg: ExternalLink, class: 'mt-0.5' })}<span dir="ltr" class="break-all">${text}</span>
                </a>
              </li>`,
          )}
        </ul>`
      : null
  }`;
}

function playerProfile(
  player: { handle: string; bio: string; links: string[] },
  owner: boolean,
  t: Messages['player'],
) {
  const hasContent = player.bio !== '' || player.links.length > 0;
  return html`${
    hasContent
      ? html`<div class="grid min-w-0 max-w-prose gap-3 has-[+details[open]]:hidden">
          ${player.bio ? html`<p class="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">${player.bio}</p>` : null}
          ${profileLinks(player.links, t)}
        </div>`
      : null
  }
  ${
    owner
      ? html`<details class="min-w-0 max-w-prose">
          <summary class="cursor-pointer text-sm font-medium">${hasContent ? t.editBio : t.addBio}</summary>
          <form method="post" action=${playerHref(player.handle) + '/bio'} hx-boost="false" class="mt-3 grid gap-3">
            <label class="label" for="player-bio">${t.bio}</label>
            <textarea
              id="player-bio"
              class="textarea w-full"
              name="bio"
              rows="4"
              maxlength=${MAX_BIO_LENGTH}
              aria-describedby="bio-hint"
            >
${player.bio}</textarea>
            <p id="bio-hint" class="text-muted-foreground text-sm">${t.bioHint}</p>
            <label class="label" for="player-links">${t.links}</label>
            <textarea
              id="player-links"
              class="textarea w-full"
              name="links"
              rows="3"
              dir="ltr"
              inputmode="url"
              spellcheck="false"
              placeholder="https://example.com"
              aria-describedby="links-hint"
              data-invalid-link=${t.invalidLink}
              data-too-many-links=${t.tooManyLinks}
            >
${player.links.join('\n')}</textarea>
            <p id="links-hint" class="text-muted-foreground text-sm">${t.linksHint}</p>
            <button class="btn justify-self-start" data-size="sm" type="submit">${t.saveBio}</button>
          </form>
        </details>`
      : null
  }`;
}

/** Tells the player what moderation does to their account. */
const Notice = (props: { title: string; lead: string }) =>
  html`<div class="alert" role="note">
    <h2 class="flex items-center gap-2">${Icon({ svg: TriangleAlert, class: 'text-destructive' })}${props.title}</h2>
    <section>${props.lead}</section>
  </div>`;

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
  const self = viewer !== null && !other;
  const moderator = other && viewer.moderator === true;
  const [tables, relation, stats, scores, runs, suspended, reported, history] = await Promise.all([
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
    // Only the player and moderators are told.
    (self || moderator) && isSuspended(db, player.userId),
    other && hasReported(db, 'player', player.userId, viewer.userId),
    moderator ? listHistory(db, 1, player.userId) : undefined,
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
          ${self && suspended ? Notice({ title: t.moderation.suspended, lead: t.moderation.suspendedLead }) : null}${
            self && player.withheld !== null
              ? Notice({ title: t.moderation.profileHidden, lead: t.moderation.profileHiddenLead })
              : null
          }${playerProfile(player, self && player.withheld === null, t.player)}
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
          }${other ? ReportForm('player', playerHref(player.handle), t, reported) : null}${
            history === undefined ? null : PlayerModerationCard({ ...player, suspended, history: history.items }, t)
          }`,
      }),
    ),
  );
}
