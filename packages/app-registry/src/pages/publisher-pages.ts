import { actionIcon } from './action-icon.ts';
import { artistAvatar, teamAvatar } from './publisher-label.ts';
import { compactList, compactRow } from './compact-list.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { artistAvatarURL, publisherPath } from '../browse/browse.ts';
import { MAX_ARTIST_LINKS, MAX_BIO_LENGTH, type ArtistView } from '../publishers/artists.ts';
import type { MyPublishers } from '../publishers/teams.ts';
import { newTeamButton, teamManagePath } from './layout.ts';
import { publisherText } from './publisher-text.ts';

const status = (message: string | undefined) =>
  message === undefined ? nothing : html`<p class="text-sm" role="status">${message}</p>`;

export interface ProfileInput {
  issuer?: string | undefined;
  artist: ArtistView;
  /** Whether the Account acts as this Artist, so the link above the page already leads to its public page. */
  acting: boolean;
  notice?: 'saved';
}

/** The Account's Artist profile (docs/registry-spec.md section 3.4). */
export function profileBody(locale: Locale, input: ProfileInput): TemplateResult {
  const t = publisherText(locale);
  const { artist } = input;
  return html`<div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight" id="profile-heading">${t.settings}</h1>
      <p class="text-muted-foreground text-sm">${t.settingsLead}</p>
      ${status(input.notice === 'saved' ? t.saved : undefined)}
    </div>
    <section class="card" data-size="sm" aria-labelledby="profile-heading" id="profile">
      <section class="grid gap-5">
        <div class="flex min-w-0 items-center gap-3">
          ${artistAvatar({ name: artist.displayName, avatarURL: artistAvatarURL(input.issuer, artist.slug) }, 40)}
          <div class="grid min-w-0 gap-1 text-sm">
            <p class="flex min-w-0 flex-wrap gap-x-2">
              <strong class="max-w-full truncate">${artist.displayName}</strong>
              <span class="text-muted-foreground max-w-full truncate">@${artist.slug}</span>
              ${input.acting ? nothing : html`<a href=${publisherPath(artist)}>${t.viewPublicPage}</a>`}
            </p>
            <p class="text-muted-foreground">
              ${t.profileLead}
              <a
                class="inline-flex items-center gap-1 align-bottom"
                href="/api/auth/manage"
                target="_blank"
                rel="noopener"
                >${t.manageAccount} ${actionIcon('ExternalLink')}</a
              >
            </p>
          </div>
        </div>
        <form class="grid gap-5" method="post" action="/settings/artist">
          <label class="grid gap-1 text-sm"
            ><span class="font-medium">${t.bio}</span>
            <textarea class="textarea" name="bio" placeholder=${t.bioPlaceholder} rows="4" maxlength=${MAX_BIO_LENGTH}>
${artist.bio}</textarea
            ><span class="text-muted-foreground text-xs">${t.bioLimit(MAX_BIO_LENGTH)}</span></label
          >
          <div
            data-editor="links"
            data-lead=${t.linksLead}
            data-add=${t.addLink}
            data-max=${String(MAX_ARTIST_LINKS)}
            data-full=${t.linksFull(MAX_ARTIST_LINKS)}
          ></div>
          <label class="grid gap-1 text-sm"
            >${t.links}
            <textarea class="textarea font-mono text-xs" name="links" rows="3">${artist.links.join('\n')}</textarea
            ><span class="text-muted-foreground text-xs">${t.linksFull(MAX_ARTIST_LINKS)}</span></label
          >
          <div><button class="btn" type="submit">${actionIcon('Save')} ${t.save}</button></div>
        </form>
      </section>
    </section>`;
}

export interface TeamsInput {
  publishers: MyPublishers;
  notice?: 'joined' | 'left';
}

/** The Account's Teams, each row opening its settings, and the button that makes one (docs/registry-spec.md section 3.4). */
export function teamsBody(locale: Locale, input: TeamsInput): TemplateResult {
  const t = publisherText(locale);
  const { teams } = input.publishers;
  return html`<div class="grid gap-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h1 class="text-2xl font-semibold tracking-tight">${t.teamsTitle}</h1>
        ${teams.length === 0 ? nothing : newTeamButton(t)}
      </div>
      <p class="text-muted-foreground text-sm">${t.teamsLead}</p>
      ${status(input.notice === 'joined' ? t.joinedNotice : input.notice === 'left' ? t.left : undefined)}
    </div>
    ${
      teams.length === 0
        ? html`<div class="grid justify-items-center gap-1 py-8 text-center" data-empty-teams>
            <p class="font-semibold">${t.noTeams}</p>
            <p class="text-muted-foreground text-sm">${t.noTeamsLead}</p>
            <div class="mt-3">${newTeamButton(t)}</div>
          </div>`
        : html`<section class="grid gap-2" aria-labelledby="teams-heading" id="teams">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <h2 class="font-medium" id="teams-heading">${t.teams}</h2>
              <span class="text-muted-foreground text-sm tabular-nums">${t.teamTotal(teams.length)}</span>
            </div>
            ${compactList(
              t.teams,
              teams.map((team) =>
                compactRow({
                  title: html`<span class="flex min-w-0 items-center gap-2"
                    >${teamAvatar(team, 24)}<span class="truncate">${team.displayName}</span
                    ><span class="badge shrink-0" data-variant="secondary">${t.roles[team.role]}</span></span
                  >`,
                  href: teamManagePath(team.id),
                  titleHint: team.displayName,
                  end: html`<a class="text-sm underline underline-offset-4" href=${publisherPath(team)}
                    >${t.publicPage}</a
                  >`,
                }),
              ),
            )}
          </section>`
    }`;
}

/** The page an invitation link opens: one button to accept it as the signed-in Account. */
export function invitationBody(locale: Locale, input: { id: string; token: string }): TemplateResult {
  const t = publisherText(locale);
  return html`<div class="grid max-w-prose gap-4">
    <h1 class="text-2xl font-semibold tracking-tight">${t.acceptHeading}</h1>
    <p class="text-muted-foreground">${t.acceptLead}</p>
    <form method="post" action=${`/invitations/${input.id}/accept`}>
      <input type="hidden" name="token" value=${input.token} />
      <button class="btn" type="submit">${actionIcon('Check')} ${t.accept}</button>
    </form>
  </div>`;
}
