import type { Locale } from '@be-music/service-web-theme';
import { html, nothing } from '@be-music/service-web-theme/server';
import type { InvitationOffer } from '../publishers/invitations.ts';
import { actionIcon } from './action-icon.ts';
import { formatDate } from './format.ts';
import { TEAMS_PATH, teamManagePath, type PageContent } from './layout.ts';
import { teamAvatar } from './publisher-label.ts';
import { publisherText, type PublisherText } from './publisher-text.ts';
import { submitButton } from './team-pages.ts';

/** An invitation's page; its invitee's notification leads there without the token. */
export const invitationPath = (id: string, token: string | undefined) =>
  `/invitations/${id}${token === undefined ? '' : `?token=${token}`}`;

const crumbs = (t: PublisherText) => [{ label: t.teamsTitle, href: TEAMS_PATH }, { label: t.invitationCrumb }];

const heading = (text: string) => html`<h1 class="text-2xl font-semibold tracking-tight wrap-anywhere">${text}</h1>`;

const problem = (text: string) =>
  html`<p class="flex items-start gap-2 text-sm" data-invitation-problem>
    <span class="mt-0.5">${actionIcon('TriangleAlert')}</span><span>${text}</span>
  </p>`;

const teamsLink = (label: string) => html`<a class="btn" data-variant="outline" href=${TEAMS_PATH}>${label}</a>`;

/** What the invitee joins, as what and until when. */
function terms(t: PublisherText, locale: Locale, { team, role, expiresAt }: InvitationOffer) {
  return html`<section class="card" data-size="sm">
    <section class="grid gap-4">
      <div class="flex min-w-0 items-center gap-3">
        <span class="shrink-0">${teamAvatar(team, 40)}</span>
        <div class="grid min-w-0 text-sm">
          <strong class="wrap-anywhere">${team.displayName}</strong>
          ${team.slug === team.id ? nothing : html`<span class="text-muted-foreground truncate">@${team.slug}</span>`}
        </div>
      </div>
      <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        <dt class="text-muted-foreground">${t.role}</dt>
        <dd><span class="font-medium">${t.roles[role]}</span><br />${t.roleHints[role]}</dd>
        <dt class="text-muted-foreground">${t.invitationExpiry}</dt>
        <dd>${formatDate(expiresAt, locale, true)}</dd>
      </dl>
    </section>
  </section>`;
}

/**
 * The page an invitation link opens for its invitee (docs/registry-spec.md section 3.4): the Team, the role and who
 * invites, before joining. A link that no longer works says why instead of offering the button.
 */
export function invitationBody(locale: Locale, offer: InvitationOffer, token: string | undefined): PageContent {
  const t = publisherText(locale);
  const { state, team } = offer;
  const title = heading(t.invitationTo(team.displayName));
  const body =
    state === 'pending'
      ? html`<div class="grid gap-2">
            ${title}
            <p class="text-muted-foreground text-sm wrap-anywhere">
              ${offer.inviter === null ? t.invited : t.invitedBy(offer.inviter)}
            </p>
          </div>
          ${terms(t, locale, offer)}
          <div class="flex flex-wrap items-center gap-2">
            <form method="post" action=${`/invitations/${offer.id}/accept`} id="accept-form" data-update>
              ${token === undefined ? nothing : html`<input type="hidden" name="token" value=${token} />`}
              ${submitButton('accept-form', html`${actionIcon('Check')} ${t.join}`, t.joining)}
            </form>
            ${teamsLink(t.notNow)}
          </div>`
      : state === 'member'
        ? html`${title}
            <p class="text-sm">${t.alreadyMember}</p>
            <div><a class="btn" href=${teamManagePath(team.id)}>${t.openTeam}</a></div>`
        : html`${title} ${problem(t.invitationProblems[state])}
            <div>${teamsLink(t.backToTeams)}</div>`;
  return { crumbs: crumbs(t), body: html`<div class="grid max-w-prose gap-4">${body}</div>` };
}

/** For a wrong link and for another Account's: the same words, so the page never tells that an invitation exists. */
export function noInvitationBody(locale: Locale): PageContent {
  const t = publisherText(locale);
  return {
    crumbs: crumbs(t),
    body: html`<div class="grid max-w-prose gap-4">
      ${heading(t.noInvitation)} ${problem(t.noInvitationLead)}
      <div>${teamsLink(t.backToTeams)}</div>
    </div>`,
  };
}
