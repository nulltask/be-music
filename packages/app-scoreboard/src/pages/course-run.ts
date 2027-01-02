import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import { avatarURL } from '../avatars.ts';
import { hasReported } from '../moderation/reports.ts';
import { canSeeScore } from '../scores/visibility.ts';
import { courseCardURL } from '../cards.ts';
import { openDatabase, type Database } from '../db/client.ts';
import type { Viewer } from './viewer.ts';
import { loadCourseDetail } from '../courses/detail.ts';
import { listUnscoredRulesets } from '../unscored.ts';
import { toPlayInfo } from '../play-info.ts';
import { CourseStagesList } from './components/course-lists.ts';
import { Details } from './components/cards.ts';
import { EntityIcon } from './components/entity-icon.ts';
import {
  CalculatedScoreNote,
  courseHref,
  courseRunHref,
  LocalTime,
  playerAppHref,
  playerHref,
  SectionHeading,
  Tag,
  watchCourseReplayHref,
} from './components/basics.ts';
import { HelpTip } from './components/help-tip.ts';
import { PlayModerationCard, ReportForm, restrictionOf } from './components/moderation.ts';
import { ResultCards } from './components/lists.ts';
import { pickPlayInfoRows } from './components/play-info.ts';
import { ShareCard } from './components/share-card.ts';
import { courseShareText } from './course-card-data.ts';
import { courseCardData } from './course-run-card.ts';
import { loadCourseRun } from './data.ts';
import { RULESET_LABELS, rulesetName } from './format.ts';
import { helpHref } from './help-topics.ts';
import { type Messages } from './i18n/index.ts';
import { Layout, PageHeader } from './layout.ts';
import { displayRuleset, meta, notFound, PAGE_CACHE, pageMessages, type PageContext } from './page.ts';

function WatchReplayButton(href: string, messages: Messages) {
  return html`<p><a class="btn no-underline" href=${href}>${messages.score.watchReplay}</a></p>`;
}

/** The run's own player hides it, or shows it again (wired by the client script's `hide-score` / `show-score`). */
function RunVisibilityCard(props: { courseScoreId: string; hidden: boolean }, messages: Messages) {
  const t = messages.courseRun;
  return html`<section class="card gap-4" data-size="sm">
    <header>
      <h2>${t.visibility}</h2>
      <p>${props.hidden ? t.visibilityHiddenLead : t.visibilityShownLead}</p>
    </header>
    <div class="space-y-3 px-4">
      <button
        type="button"
        class="btn"
        data-variant="outline"
        data-account-action=${props.hidden ? 'show-score' : 'hide-score'}
        data-course-score-id=${props.courseScoreId ?? nothing}
      >
        ${props.hidden ? t.show : t.hide}
      </button>
      <be-music-status class="text-destructive text-sm" data-visibility-status role="status" hidden></be-music-status>
    </div>
  </section>`;
}

/** What the viewer can do about the run: its player shows or hides it, others report it, and moderators hide it. */
async function RunControls(
  db: Database,
  run: { id: string; userId: string; hidden: boolean; moderated: boolean; withheld: boolean },
  viewer: Viewer | null,
  messages: Messages,
) {
  if (viewer === null) return null;
  if (viewer.userId === run.userId) {
    const restricted = run.moderated || run.withheld;
    return restricted ? null : RunVisibilityCard({ courseScoreId: run.id, hidden: run.hidden }, messages);
  }
  const report = run.hidden
    ? null
    : ReportForm(
        'course-score',
        courseRunHref(run.id),
        messages,
        await hasReported(db, 'course-score', run.id, viewer.userId),
      );
  return html`${report}${viewer.moderator ? PlayModerationCard('course-score', run, messages) : null}`;
}

/** How the run was played, for the page's play details. */
function runPlayInfo(run: NonNullable<Awaited<ReturnType<typeof loadCourseRun>>>['run']) {
  return toPlayInfo({
    scoreId: run.id,
    createdAt: run.createdAt,
    playedRuleset: run.playedRuleset,
    gauge: run.gauge,
    assistFlags: run.assistFlags,
    laneOption: null,
    bmd: false,
    durationMs: null,
    verification: run.verification,
    recordedBy: run.recordedBy,
    submittedBy: run.submittedBy,
    serverEngine: run.serverEngine,
  });
}

/** One course run under every ruleset, broken down by stage under the display ruleset, with how it was played. */
export async function courseRunPage(c: PageContext<'/course-scores/:id'>) {
  const messages = pageMessages(c);
  const db = openDatabase(c.env.DB);
  const found = await loadCourseRun(db, c.req.param('id'));
  const viewer = c.get('viewer');
  const isOwner = viewer !== null && viewer.userId === found?.run.userId;
  // As on a score page: a hidden run is its player's alone, and a moderator's when moderation hid it.
  if (
    found === undefined ||
    found.player === null ||
    !canSeeScore(found.run, viewer?.userId, viewer?.moderator === true)
  ) {
    return notFound(c, 'score');
  }
  const course = await loadCourseDetail(db, found.run.courseFingerprint);
  if (course === undefined) return notFound(c, 'score');
  const { run, player } = found;
  const ruleset = displayRuleset(c);
  const restriction = restrictionOf(run, isOwner, messages);
  const t = pageMessages(c);
  const rules = t.rules.name(RULESET_LABELS[ruleset] ?? ruleset);
  const shown = found.results.find((result) => result.ruleset === ruleset);
  // As on a score page: a run under a ruleset the Scoreboard does not rank goes by its first ranked result.
  const played = found.results.find((result) => result.ruleset === run.playedRuleset) ?? found.results[0];
  const description =
    played !== undefined
      ? `${player.displayName} · ${course.name} · EX ${played.exScore} (${rulesetName(played.ruleset)})`
      : `${player.displayName} · ${course.name}`;
  const info = runPlayInfo(run);
  const card =
    played === undefined
      ? undefined
      : courseCardData({
          course,
          played,
          player: {
            displayName: player.displayName,
            handle: player.handle,
            avatarUrl: avatarURL(player.handle, player.avatarKey),
          },
          playedAt: run.createdAt.getTime(),
        });
  const image = courseCardURL(run.id, run.cardKey);
  const pageMeta = {
    ...meta(c, `${course.name} — ${player.displayName}`, description, [
      { label: course.name, href: courseHref(course.courseFingerprint), kind: 'course' as const },
      { label: t.courseRun.crumb(player.displayName), kind: 'score' as const },
    ]),
    image: { path: image, alt: card !== undefined ? courseShareText(card) : description },
    // A hidden run stays out of search engines, and so does an anonymous one.
    noindex: run.hidden || player.anonymous,
  };
  c.header('cache-control', PAGE_CACHE);
  return c.html(
    renderHTML(
      Layout({
        meta: pageMeta,
        children: html`${PageHeader({
            kind: 'score',
            title: html`<a
              class="underline-offset-4 hover:underline"
              href=${courseHref(course.courseFingerprint) ?? nothing}
              >${course.name}</a
            >`,
            children: html`${t.course.kinds[course.kind] ?? course.kind} · ${t.courseRun.runBy}${' '}<a
                class="text-foreground font-medium underline-offset-4 hover:underline"
                href=${playerHref(player.handle) ?? nothing}
                >${player.displayName}</a
              >${player.anonymous ? Tag({ children: html`${t.lists.anonymous}` }) : null}`,
          })}${
            run.hidden
              ? null
              : WatchReplayButton(
                  watchCourseReplayHref(pageMeta.services?.play ?? playerAppHref(c.req.url), run.id),
                  messages,
                )
          }${
            run.unranked !== null
              ? html`<div class="alert" role="note">
                  <h2>${t.courseRun.unrankedTitle}</h2>
                  <section>${t.courseRun.unrankedReasons[run.unranked]}</section>
                </div>`
              : null
          }${
            run.hidden
              ? html`<div class="alert" role="note">
                  <h2>${restriction?.title ?? t.courseRun.hiddenTitle}</h2>
                  <section>${restriction?.lead ?? t.courseRun.hiddenLead}</section>
                </div>`
              : player.anonymous
                ? html`<div class="alert" role="note">
                    <h2>${t.courseRun.notPublicTitle}</h2>
                    <section>
                      <p>${t.visibility.lead}</p>
                      <ul class="mt-1 list-disc space-y-0.5 ps-5">
                        <li>
                          ${
                            isOwner
                              ? t.visibility.sentences([t.visibility.reasonAnonymous, t.visibility.passkeyHint])
                              : t.visibility.reasonAnonymous
                          }
                        </li>
                      </ul>
                      <a
                        class="mt-1 inline-block underline underline-offset-4"
                        href=${helpHref('visibility') ?? nothing}
                        >${t.help.more}</a
                      >
                    </section>
                  </div>`
                : null
          }${CalculatedScoreNote(messages)}${ResultCards(
            {
              results: found.results,
              unscored: listUnscoredRulesets({ ...run, course: true }, found.results),
              stageCount: course.stages.length,
              playedRuleset: run.playedRuleset,
              displayRuleset: ruleset,
            },
            messages,
          )}
          <section class="space-y-3" aria-labelledby="stages">
            ${SectionHeading({
              id: 'stages',
              note: t.course.stages(course.stages.length),
              children: html`${t.courseRun.stages}`,
            })}
            <p class="text-muted-foreground text-sm">
              ${
                shown?.stages === null || shown?.stages === undefined
                  ? t.courseRun.noBreakdown
                  : t.courseRun.stagesLead(rules)
              }
            </p>
            ${CourseStagesList({ stages: course.stages, figures: shown?.stages ?? undefined }, messages)}
          </section>
          ${Details({
            title: t.courseRun.details,
            rows: [
              [t.score.played, LocalTime({ at: run.createdAt.getTime() })],
              ...pickPlayInfoRows(info, t, ['playedUnder']),
              [
                html`<span class="inline-flex items-center gap-0.5"
                  >${t.score.gauge}${HelpTip(
                    { topic: 'gauges', label: t.score.gauge, children: html`${t.score.gaugeHelp}` },
                    messages,
                  )}</span
                >`,
                run.gauge,
              ],
              [t.score.assists, run.assisted ? run.assistFlags.join(', ') : t.score.none],
              [
                html`<span class="inline-flex items-center gap-0.5"
                  >${t.score.verification}${HelpTip(
                    { topic: 'verification', label: t.score.verification, children: html`${t.score.verificationHelp}` },
                    messages,
                  )}</span
                >`,
                t.playInfo.verification[run.verification] ?? run.verification,
              ],
              ...pickPlayInfoRows(info, t, ['app', 'sentFrom', 'scoredBy']),
              [
                t.courseRun.course,
                html`<a
                  class="inline-flex items-center gap-1 underline-offset-4 hover:underline"
                  href=${courseHref(course.courseFingerprint) ?? nothing}
                  >${EntityIcon({ kind: 'course', size: 'sm' })}${course.name}</a
                >`,
              ],
              [
                t.course.rows.fingerprint,
                html`<span class="font-mono text-xs break-all">${course.courseFingerprint}</span>`,
              ],
              [
                t.courseRun.replay,
                html`<a
                  class="underline-offset-4 hover:underline"
                  href=${`/api/v0/course-scores/${encodeURIComponent(run.id)}/replay`}
                  download
                  >${t.courseRun.downloadReplay}</a
                >`,
              ],
            ],
          })}${
            card !== undefined && !run.hidden
              ? ShareCard(
                  {
                    data: card,
                    text: courseShareText(card),
                    kind: 'course',
                    pageURL: c.req.url,
                    image: image,
                    upload: isOwner ? `/api/v0/course-scores/${encodeURIComponent(run.id)}/card` : undefined,
                    hasCard: run.cardKey !== null,
                  },
                  messages,
                )
              : null
          }${await RunControls(db, run, viewer, messages)}`,
      }),
    ),
  );
}
