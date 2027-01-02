import { loggableError } from '@be-music/service-auth-client/error-log';
import type { PageContent } from './template.ts';
import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import { hasReported } from '../moderation/reports.ts';
import { canSeeScore } from '../scores/visibility.ts';
import { PlayModerationCard, ReportForm, restrictionOf } from './components/moderation.ts';
import { HelpTip } from './components/help-tip.ts';
import { openDatabase } from '../db/client.ts';
import { loadScoreDetail } from '../scores/detail.ts';
import { listUnscoredRulesets } from '../unscored.ts';
import { readStoredJSON } from '../scores/stored-json.ts';
import { ResultCards } from './components/lists.ts';
import { Details } from './components/cards.ts';
import { EyeOff, TriangleAlert } from 'lucide-static';
import { Icon } from './components/icon.ts';
import { EntityIcon } from './components/entity-icon.ts';
import {
  CalculatedScoreNote,
  chartHref,
  LocalTime,
  playerAppHref,
  playerHref,
  scoreHref,
  Tag,
  watchReplayHref,
} from './components/basics.ts';
import { loadChartsetOf } from './data.ts';
import { pickPlayInfoRows } from './components/play-info.ts';
import { toPlayInfo } from '../play-info.ts';
import { avatarURL } from '../avatars.ts';
import { cardURL } from '../cards.ts';
import type { ScoreDetail } from '../scores/detail.ts';
import { chartTitle, djLevel, formatGauge, formatScoreRate, lampStyle, rulesetName } from './format.ts';
import { shareText, type ScoreCardData } from './score-card-data.ts';
import { ShareCard } from './components/share-card.ts';
import { scoreCardExcerpt } from './score-card-excerpt.ts';
import { Layout, PageHeader } from './layout.ts';
import { helpHref } from './help-topics.ts';
import { type Messages } from './i18n/index.ts';
import {
  displayRuleset,
  meta,
  notFound,
  PAGE_CACHE,
  pageMessages,
  withArtist,
  type PageContext,
  chartsetCrumbs,
} from './page.ts';

/** The share card's content: the play under the ruleset it was played with. */
function scoreCardData(detail: ScoreDetail, played: ScoreDetail['results'][number], title: string): ScoreCardData {
  const lamp = lampStyle(played.clearLamp);
  return {
    genre: detail.chart.genre,
    title,
    subtitle: detail.chart.subtitle,
    artist: detail.chart.artist,
    playerName: detail.player?.displayName ?? '',
    handle: detail.player?.handle ?? '',
    avatarUrl: detail.player !== null ? avatarURL(detail.player.handle, detail.player.avatarKey) : '',
    rulesetLabel: rulesetName(played.ruleset),
    lamp: { label: lamp.label, color: lamp.color },
    exScore: played.exScore,
    maxExScore: played.noteCount * 2,
    rate: formatScoreRate(played.exScore, played.noteCount),
    djRank: djLevel(played.exScore, played.noteCount),
    bp: played.missCount,
    maxCombo: played.maxCombo,
    judges: {
      pgreat: played.judges.pgreat ?? 0,
      great: played.judges.great ?? 0,
      good: played.judges.good ?? 0,
      bad: played.judges.bad ?? 0,
      poor: (played.judges.poor ?? 0) + (played.judges.emptyPoor ?? 0),
    },
    gauge: formatGauge(played.gaugeType, played.gaugeFinal),
    playedAt: detail.score.createdAt.getTime(),
  };
}

function VisibilityControls(props: { scoreId: string; hidden: boolean }, messages: Messages) {
  const t = messages.score;
  return html`<button
      type="button"
      class="btn"
      data-variant="outline"
      data-account-action=${props.hidden ? 'show-score' : 'hide-score'}
      data-score-id=${props.scoreId}
    >
      ${props.hidden ? t.show : t.hide}
    </button>
    <be-music-status class="text-destructive text-sm" data-visibility-status role="status" hidden></be-music-status>`;
}

/** The play's own player hides it, or shows it again (wired by the client script's `hide-score` / `show-score`). */
function VisibilityCard(props: { scoreId: string; hidden: boolean }, messages: Messages) {
  const t = messages.score;
  return html`<section class="card gap-4" data-size="sm">
    <header>
      <h2>${t.visibility}</h2>
      <p>${props.hidden ? t.visibilityHiddenLead : t.visibilityShownLead}</p>
    </header>
    <div class="space-y-3 px-4" data-visibility-controls>${VisibilityControls(props, messages)}</div>
  </section>`;
}

/** The excerpt for a play's card, from the chart's fingerprint document in R2; null when it cannot be read. */
async function loadCardExcerpt(c: PageContext, documentKey: string, laneMode: string | null) {
  if (laneMode === null) return null;
  try {
    const object = await c.env.BLOBS.get(documentKey);
    return object === null ? null : scoreCardExcerpt(await readStoredJSON(object), laneMode);
  } catch (error) {
    console.error('The chart document for a score card is unreadable', loggableError(error));
    return null;
  }
}

/** The play's result under each ruleset, or why one has none. */
function PlayResults({ score, results }: ScoreDetail, displayRuleset: string, messages: Messages) {
  return ResultCards(
    {
      results,
      unscored: listUnscoredRulesets({ ...score, course: false }, results),
      playedRuleset: score.playedRuleset,
      displayRuleset,
    },
    messages,
  );
}

/** One play under every ruleset, with how it was played. */
export async function scorePage(c: PageContext<'/scores/:id'>) {
  const messages = pageMessages(c);
  const db = openDatabase(c.env.DB);
  const detail = await loadScoreDetail(db, c.req.param('id'));
  const viewer = c.get('viewer');
  const isOwner = viewer !== null && viewer.userId === detail?.score.userId;
  // A hidden play is its player's alone, and a moderator's when moderation hid it: to anyone else it does not exist.
  if (
    detail === undefined ||
    detail.player === null ||
    !canSeeScore(detail.score, viewer?.userId, viewer?.moderator === true)
  ) {
    return notFound(c, 'score');
  }
  const { player } = detail;
  const filed = await loadChartsetOf(db, detail.chart.chartsetId);
  const title = chartTitle(detail.chart.title, detail.chart.chartFingerprint);
  // A play under a ruleset the Scoreboard does not rank is described and shared by its first ranked result.
  const played = detail.results.find((result) => result.ruleset === detail.score.playedRuleset) ?? detail.results[0];
  const description =
    played !== undefined
      ? `${player.displayName} · ${title} · EX ${played.exScore} (${rulesetName(played.ruleset)})`
      : `${player.displayName} · ${title}`;
  const card = played === undefined ? undefined : scoreCardData(detail, played, title);
  // The play's own player draws the card when it has none yet: hand them the chart's notes for its playfield.
  if (card !== undefined && isOwner && detail.score.cardKey === null) {
    const excerpt = await loadCardExcerpt(c, detail.chart.documentKey, detail.chart.laneMode);
    if (excerpt !== null) card.excerpt = excerpt;
  }
  const image = cardURL(detail.score.id, detail.score.cardKey);
  const { hidden } = detail.score;
  const restriction = restrictionOf(detail.score, isOwner, messages);
  const info = toPlayInfo({
    scoreId: detail.score.id,
    createdAt: detail.score.createdAt,
    playedRuleset: detail.score.playedRuleset,
    gauge: detail.score.gauge,
    assistFlags: detail.score.assistFlags,
    laneOption: detail.score.laneOption,
    bmd: detail.score.bmd,
    durationMs: detail.score.durationMs,
    verification: detail.score.verification,
    recordedBy: detail.score.recordedBy,
    submittedBy: detail.score.submittedBy,
    serverEngine: detail.score.serverEngine,
  });
  const reported =
    viewer !== null && !isOwner && !hidden && (await hasReported(db, 'score', detail.score.id, viewer.userId));
  c.header('cache-control', PAGE_CACHE);
  const t = pageMessages(c);
  // Why the rankings and lists leave a shown play out; the play's own player also reads how to change it.
  const notPublic = [
    detail.chart.status === 'listed' ? undefined : t.visibility.reasonNotListed,
    player.anonymous
      ? isOwner
        ? t.visibility.sentences([t.visibility.reasonAnonymous, t.visibility.passkeyHint])
        : t.visibility.reasonAnonymous
      : undefined,
  ].filter((reason) => reason !== undefined);
  const pageMeta = {
    ...meta(c, `${title} — ${player.displayName}`, description, [
      ...chartsetCrumbs(filed),
      { label: title, href: chartHref(detail.chart.chartFingerprint), kind: 'chart' as const },
      { label: t.score.crumb(player.displayName), kind: 'score' as const },
    ]),
    image: { path: image, alt: card !== undefined ? shareText(card) : description },
    // A play of a chart not listed yet stays out of search engines too, and so does a hidden one.
    noindex: hidden || detail.chart.status !== 'listed',
  };
  return c.html(
    renderHTML(
      Layout({
        meta: pageMeta,
        children: html`${PageHeader({
          kind: 'score',
          title: html`<a
            class="underline-offset-4 hover:underline"
            href=${chartHref(detail.chart.chartFingerprint) ?? nothing}
            >${title}</a
          >`,
          children: html`${withArtist(detail.chart.artist)}${t.score.playedBy}<a
              class="text-foreground font-medium underline-offset-4 hover:underline"
              href=${playerHref(player.handle) ?? nothing}
              >${player.displayName}</a
            >${player.anonymous ? Tag({ children: html`${t.lists.anonymous}` }) : null}`,
        })}${
          detail.score.replayVisibility === 'public'
            ? html`<p>
                <a
                  class="btn no-underline"
                  href=${watchReplayHref(pageMeta.services?.play ?? playerAppHref(c.req.url), detail.score.id)}
                  >${t.score.watchReplay}</a
                >
              </p>`
            : null
        }${CalculatedScoreNote(messages)}${
          detail.score.unranked !== null
            ? html`<div class="alert" role="note">
                <h2>${t.score.unrankedTitle}</h2>
                <section>${t.score.unrankedReasons[detail.score.unranked]}</section>
              </div>`
            : null
        }${
          hidden
            ? html`<div class="alert" role="note">
                <h2 class="flex items-center gap-2">
                  ${restriction ? html`${Icon({ svg: TriangleAlert, class: 'text-destructive' })}${restriction.title}` : html`${Icon({ svg: EyeOff })}${t.score.hiddenTitle}`}
                </h2>
                <section>
                  <p>${restriction ? restriction.lead : t.score.hiddenLead}</p>
                  ${restriction ? nothing : html`<div class="mt-3 space-y-2" data-visibility-controls>${VisibilityControls({ scoreId: detail.score.id, hidden: true }, messages)}</div>`}
                </section>
              </div>`
            : notPublic.length > 0
              ? html`<div class="alert" role="note">
                  <h2>${t.visibility.title}</h2>
                  <section>
                    <p>${t.visibility.lead}</p>
                    <ul class="mt-1 list-disc space-y-0.5 ps-5">
                      ${notPublic.map((reason) => html`<li>${reason}</li>`)}
                    </ul>
                    <a class="mt-1 inline-block underline underline-offset-4" href=${helpHref('visibility') ?? nothing}
                      >${t.help.more}</a
                    >
                  </section>
                </div>`
              : null
        }${PlayResults(detail, displayRuleset(c), messages)}${Details({
          title: t.score.details,
          extra: {
            title: t.score.technical,
            rows: [
              ...pickPlayInfoRows(info, t, ['app', 'sentFrom', 'scoredBy']),
              [
                t.score.fingerprint,
                html`<span class="font-mono text-xs break-all">${detail.chart.chartFingerprint}</span>`,
              ],
            ],
          },
          rows: [
            [t.score.played, LocalTime({ at: detail.score.createdAt.getTime() })],
            // What the lists' info popover shows of a play, here on every screen width, around the rows this page
            // writes with help tips of its own.
            ...pickPlayInfoRows(info, t, ['playedUnder']),
            [
              html`<span class="inline-flex items-center gap-0.5"
                >${t.score.gauge}${HelpTip(
                  { topic: 'gauges', label: t.score.gauge, children: html`${t.score.gaugeHelp}` },
                  messages,
                )}</span
              >`,
              detail.score.gauge,
            ],
            ...pickPlayInfoRows(info, t, ['lanes']),
            [t.score.assists, detail.score.assisted ? detail.score.assistFlags.join(', ') : t.score.none],
            ...pickPlayInfoRows(info, t, ['length']),
            [
              html`<span class="inline-flex items-center gap-0.5"
                >${t.score.verification}${HelpTip(
                  { topic: 'verification', label: t.score.verification, children: html`${t.score.verificationHelp}` },
                  messages,
                )}</span
              >`,
              t.playInfo.verification[detail.score.verification] ?? detail.score.verification,
            ],
            [
              t.score.chart,
              html`<a
                class="inline-flex items-center gap-1 underline-offset-4 hover:underline"
                href=${chartHref(detail.chart.chartFingerprint) ?? nothing}
                >${EntityIcon({ kind: 'chart', size: 'sm' })}${title}</a
              >`,
            ],
            ...(detail.score.replayVisibility === 'public'
              ? ([
                  [
                    t.score.replay,
                    html`<a
                      class="underline-offset-4 hover:underline"
                      href=${`/api/v0/scores/${encodeURIComponent(detail.score.id)}/replay`}
                      download
                      >${t.score.downloadReplay}</a
                    >`,
                  ],
                ] as Array<[PageContent, PageContent]>)
              : []),
          ],
        })}${
          card !== undefined && !hidden
            ? ShareCard(
                {
                  data: card,
                  text: shareText(card),
                  pageURL: c.req.url,
                  image: image,
                  upload: isOwner ? `/api/v0/scores/${encodeURIComponent(detail.score.id)}/card` : undefined,
                  hasCard: detail.score.cardKey !== null,
                },
                messages,
              )
            : null
        }${isOwner ? (restriction ? null : VisibilityCard({ scoreId: detail.score.id, hidden: hidden }, messages)) : viewer !== null && !hidden ? ReportForm('score', scoreHref(detail.score.id), t, reported) : null}${viewer?.moderator && !isOwner ? PlayModerationCard('score', detail.score, t) : null}`,
      }),
    ),
  );
}
