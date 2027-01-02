import { Check } from 'lucide-static';
import { html, nothing } from '@be-music/service-web-theme/server';
import { MAX_REASON_LENGTH, type ModerationAction, type ModerationSubject } from '../../moderation/actions.ts';
import type { PlaySubject } from '../../moderation/actions.ts';
import type { HistoryEntry, ModeratedSubject } from '../../moderation/queue.ts';
import type { WithheldProfile } from '../../db/schema.ts';
import type { score } from '../../db/schema.ts';
import { chartTitle } from '../format.ts';
import type { Messages } from '../i18n/index.ts';
import type { PageContent } from '../template.ts';
import { ADMIN_PATH, courseRunHref, LINK, LocalTime, playerHref, scoreHref } from './basics.ts';
import { Icon } from './icon.ts';

/** A viewer's report of what the page at `href` shows, or that it was sent. */
export function ReportForm(kind: ModerationSubject, href: string, messages: Messages, sent: boolean) {
  const t = messages.moderation;
  const receipt = html`<p role="status" class="flex items-center gap-2 text-sm">${Icon({ svg: Check })}${t.sent}</p>`;
  if (sent) return receipt;
  return html`<div data-report>
    <details class="card p-4">
      <summary class="cursor-pointer">${t.report[kind]}</summary>
      <form
        method="post"
        action=${href + '/report'}
        class="space-y-3"
        data-report-form
        data-required=${t.reasonRequired}
        data-long=${t.reasonLong}
        data-failed=${t.failed}
        novalidate
      >
        <p class="text-muted-foreground text-sm leading-relaxed" id="report-help">${t.reportLead[kind]}</p>
        <div class="space-y-2">
          <label class="block text-sm font-medium" for="report-reason">${t.reason}</label>
          <textarea
            class="textarea w-full"
            rows="4"
            id="report-reason"
            name="reason"
            placeholder=${t.reasonExample[kind]}
            aria-describedby="report-help report-error report-count"
            required
          ></textarea>
          <div class="flex items-start justify-between gap-3 text-sm">
            <be-music-status id="report-error" role="alert" hidden></be-music-status>
            <span class="text-muted-foreground ms-auto shrink-0 tabular-nums" id="report-count"
              ><span data-report-count></span> / ${MAX_REASON_LENGTH}</span
            >
          </div>
        </div>
        <button class="btn" type="submit">${t.send}</button>
      </form>
    </details>
    <div hidden data-report-receipt>${receipt}</div>
  </div>`;
}

type PlayState = Pick<typeof score.$inferSelect, 'id' | 'moderated' | 'withheld'>;

/** Why moderation hides a play, in words for whoever may open it; undefined when it does not. */
export function restrictionOf(
  play: PlayState,
  isOwner: boolean,
  messages: Messages,
): { title: string; lead: string } | undefined {
  const t = messages.moderation;
  if (play.moderated) return { title: t.held, lead: isOwner ? t.heldLead : t.heldNow };
  if (!play.withheld) return undefined;
  return isOwner ? { title: t.withheld, lead: t.withheldLead } : { title: t.views.suspended, lead: t.withheldNow };
}

/** The paths moderators' forms post to, by what they act on. */
export const MODERATION_PATHS = {
  score: 'scores',
  'course-score': 'course-scores',
  player: 'players',
} as const satisfies Record<ModerationSubject, string>;

/** A button that acts on a subject. `fields` go along with it. */
export function ActionForm(props: {
  subject: { kind: ModerationSubject; id: string };
  children: PageContent;
  fields?: Record<string, string>;
  class?: string;
}) {
  const { kind, id } = props.subject;
  return html`<form
    method="post"
    action=${`${ADMIN_PATH}/${MODERATION_PATHS[kind]}/${encodeURIComponent(id)}`}
    hx-boost="false"
    class=${props.class ?? 'flex flex-wrap gap-2'}
  >
    ${Object.entries(props.fields ?? {}).map(
      ([name, value]) => html`<input type="hidden" name=${name} value=${value} />`,
    )}${props.children}
  </form>`;
}

/** The button of an action, as a form of {@link ActionForm} sends it. */
export const ActionButton = (action: ModerationAction, label: string, variant: 'outline' | 'destructive' = 'outline') =>
  html`<button class="btn" data-size="sm" data-variant=${variant} type="submit" name="action" value=${action}>
    ${label}
  </button>`;

/** An action taken from the subject's own page, folded away until asked for: it needs the moderator's reason. */
function ReasonedAction(
  subject: { kind: ModerationSubject; id: string },
  action: ModerationAction,
  text: { label: string; lead: string },
  t: Messages['moderation'],
) {
  const id = `moderate-${action}`;
  return html`<details>
    <summary class="cursor-pointer text-sm font-medium">${text.label}</summary>
    ${ActionForm({
      subject,
      fields: { from: 'page' },
      class: 'mt-3 grid max-w-prose gap-3',
      children: html`<p class="text-muted-foreground text-sm leading-relaxed">${text.lead}</p>
        <label class="label" for=${id}>${t.note}</label>
        <textarea
          class="textarea w-full"
          id=${id}
          name="note"
          rows="2"
          maxlength=${MAX_REASON_LENGTH}
          aria-describedby=${id + '-hint'}
          required
        ></textarea>
        <p class="text-muted-foreground text-sm" id=${id + '-hint'}>${t.noteHint}</p>
        <div>${ActionButton(action, text.label, 'destructive')}</div>`,
    })}
  </details>`;
}

const ToolsCard = (title: string, children: PageContent) =>
  html`<section class="card gap-4" data-size="sm" data-moderator-tools>
    <header><h2>${title}</h2></header>
    <div class="space-y-4 px-4">${children}</div>
  </section>`;

/** What a moderator can do about a play or a course run, on its own page. */
export function PlayModerationCard(kind: PlaySubject, play: PlayState, messages: Messages) {
  const t = messages.moderation;
  const subject = { kind, id: play.id };
  return ToolsCard(
    t.tools,
    play.moderated
      ? ActionForm({ subject, children: ActionButton('release', t.release) })
      : ReasonedAction(subject, 'hold', { label: t.hold, lead: t.holdLead }, t),
  );
}

/** What a moderator can do about a player, and what was done before, on the player's page. */
export function PlayerModerationCard(
  player: { userId: string; withheld: WithheldProfile | null; suspended: boolean; history: readonly HistoryEntry[] },
  messages: Messages,
) {
  const t = messages.moderation;
  const subject = { kind: 'player', id: player.userId } as const;
  const { withheld } = player;
  return ToolsCard(
    t.tools,
    html`${
      withheld === null
        ? ReasonedAction(subject, 'hide-profile', { label: t.hideProfile, lead: t.hideProfileLead }, t)
        : html`<div class="space-y-2 text-sm">
            <p>${t.showProfileLead}</p>
            <div class="bg-muted space-y-1 rounded-md p-3 [overflow-wrap:anywhere]">
              <p class="font-medium">${withheld.displayName}</p>
              ${withheld.bio === '' ? null : html`<p class="whitespace-pre-wrap" dir="auto">${withheld.bio}</p>`}
              ${withheld.links.map((link) => html`<p dir="ltr">${link}</p>`)}
            </div>
            ${ActionForm({
              subject,
              fields: { from: 'page' },
              children: ActionButton('show-profile', t.showProfile),
            })}
          </div>`
    }${
      player.suspended
        ? html`<div class="space-y-2 text-sm">
            <p>${t.suspendedNow}</p>
            ${ActionForm({
              subject,
              fields: { from: 'page' },
              children: ActionButton('lift-suspension', t.liftSuspension),
            })}
          </div>`
        : ReasonedAction(subject, 'suspend', { label: t.suspend, lead: t.suspendLead }, t)
    }${
      player.history.length === 0
        ? null
        : html`<div class="space-y-2">
            <h3 class="text-sm font-medium">${t.history}</h3>
            ${HistoryList(player.history, messages)}
          </div>`
    }`,
  );
}

/** What a list entry is called: the chart or course, or the player's handle. */
export const subjectName = (subject: Pick<ModeratedSubject, 'kind' | 'title' | 'fingerprint' | 'handle'>): string =>
  subject.kind === 'player' ? `@${subject.handle}` : chartTitle(subject.title, subject.fingerprint ?? '');

/** The page of what a list entry is about. */
export function subjectHref(subject: Pick<ModeratedSubject, 'kind' | 'id' | 'handle'>): string {
  if (subject.kind === 'player') return playerHref(subject.handle);
  return subject.kind === 'score' ? scoreHref(subject.id) : courseRunHref(subject.id);
}

/** What moderators did, newest first. */
export function HistoryList(entries: readonly HistoryEntry[], messages: Messages) {
  const t = messages.moderation;
  return html`<ul class="divide-y text-sm">
    ${entries.map(
      (entry) =>
        html`<li class="space-y-1 py-2">
          <p class="flex flex-wrap items-baseline gap-x-2">
            <span class="font-medium">${t.actions[entry.action]}</span>
            <a class=${LINK} href=${subjectHref(entry)}>${subjectName(entry)}</a>
            ${entry.kind === 'player' ? nothing : html`<a class=${LINK} href=${playerHref(entry.handle)}>@${entry.handle}</a>`}
          </p>
          ${entry.note === '' ? nothing : html`<p class="break-words whitespace-pre-wrap">${entry.note}</p>`}
          <p class="text-muted-foreground">
            ${entry.moderator_handle === null ? nothing : `@${entry.moderator_handle} · `}${LocalTime({ at: entry.acted_at })}
          </p>
        </li>`,
    )}
  </ul>`;
}
