import { actionIcon } from './action-icon.ts';
import { artistAvatar, publisherLabel, teamAvatar } from './publisher-label.ts';
import { compactList, compactRow } from './compact-list.ts';
import { GENERATED_AVATAR_VERSION } from '@be-music/service-avatar';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { artistAvatarURL, publisherPath } from '../browse/browse.ts';
import { TEAM_ROLES, type TeamRole } from '../db/schema.ts';
import { MAX_ARTIST_LINKS, MAX_BIO_LENGTH, type ArtistView } from '../publishers/artists.ts';
import type { InvitationView } from '../publishers/invitations.ts';
import {
  searchableSlug,
  TEAM_PERMISSIONS,
  type MemberView,
  type MyPublishers,
  type TeamView,
} from '../publishers/teams.ts';
import { newTeamButton, TEAMS_PATH, teamManagePath, type PageContent } from './layout.ts';
import { publisherText, type PublisherText } from './publisher-text.ts';
import { formatDate } from './format.ts';

const card = (id: string, title: string, body: TemplateResult) =>
  html`<section class="card" data-size="sm" aria-labelledby=${`${id}-heading`} id=${id}>
    <header><h2 id=${`${id}-heading`}>${title}</h2></header>
    <section class="grid gap-4">${body}</section>
  </section>`;

const status = (message: string | undefined) =>
  message === undefined ? nothing : html`<p class="text-sm" role="status">${message}</p>`;

const can = (role: TeamRole, action: keyof typeof TEAM_PERMISSIONS) =>
  (TEAM_PERMISSIONS[action] as readonly TeamRole[]).includes(role);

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

export interface TeamManageInput {
  issuer?: string | undefined;
  team: TeamView;
  role: TeamRole;
  actorSub: string;
  members: MemberView[];
  /** The pending invitations; only for those who may invite. */
  invitations: InvitationView[] | null;
  /** An invitation just made, whose link is shown this once. */
  invited?: { name: string; link: string };
  notice?: 'saved';
  /** The version of the Team's avatar (`teamAvatarVersion`), so the page shows a new upload at once. */
  avatarVersion?: string;
}

function memberRow(t: PublisherText, locale: Locale, input: TeamManageInput, member: MemberView) {
  const { team, role } = input;
  const self = member.accountId === input.actorSub;
  const base = `/teams/${team.id}/members/${encodeURIComponent(member.accountId)}`;
  // An owner removes anyone, an admin only editors; anyone may leave.
  const removable = self || (can(role, 'inviteMembers') && (role === 'owner' || member.role === 'editor'));
  const editable = can(role, 'changeRoles');
  return compactRow({
    title:
      member.artist === null
        ? t.noArtist
        : publisherLabel({ kind: 'artist', slug: member.artist.slug, name: member.artist.displayName }, input.issuer),
    href: member.artist === null ? undefined : publisherPath(member.artist),
    titleHint: member.artist?.displayName,
    details: [self ? t.you : nothing, t.roles[member.role], formatDate(member.joinedAt, locale, true)],
    extra:
      !editable && !removable
        ? nothing
        : html`<div class="flex flex-wrap items-center gap-2">
            ${
              editable
                ? html`<form class="flex items-center gap-2" method="post" action=${`${base}/role`}>
                    <select class="select" name="role" aria-label=${t.role}>
                      ${TEAM_ROLES.map(
                        (value) =>
                          html`<option value=${value} ?selected=${value === member.role}>${t.roles[value]}</option>`,
                      )}
                    </select>
                    <button class="btn" data-size="sm" data-variant="outline" type="submit">
                      ${actionIcon('UserRoundCog')} ${t.changeRole}
                    </button>
                  </form>`
                : nothing
            }
            ${
              removable
                ? html`<form method="post" action=${`${base}/remove`}>
                    <button class="btn" data-size="sm" data-variant="outline" type="submit">
                      ${actionIcon('UserRoundMinus')} ${self ? t.leave : t.remove}
                    </button>
                  </form>`
                : nothing
            }
          </div>`,
  });
}

/** A Team's settings, members and invitations, for its members (docs/registry-spec.md section 3.4). */
export function teamManageBody(locale: Locale, input: TeamManageInput): PageContent {
  const t = publisherText(locale);
  const { team, role } = input;
  const action = `/teams/${team.id}`;
  const crumbs: PageContent['crumbs'] = [
    { label: t.teamsTitle, href: TEAMS_PATH },
    { label: team.displayName, kind: 'team' },
  ];
  const body = html`<div class="grid gap-2">
      <div class="flex min-w-0 items-center gap-3">
        <span class="shrink-0">${teamAvatar({ slug: team.slug, avatarVersion: input.avatarVersion }, 40)}</span>
        <h1 class="text-2xl font-semibold tracking-tight">${team.displayName}</h1>
      </div>
      <p class="text-muted-foreground text-sm">
        ${team.slug === team.id ? nothing : `@${team.slug} · `}${t.role}: ${t.roles[role]} ·
        <a href=${publisherPath(team)}>${t.publicPage}</a>
      </p>
      ${status(input.notice === 'saved' ? t.saved : undefined)}
    </div>
    ${
      can(role, 'editSettings')
        ? card(
            'settings',
            t.teamSettings,
            html`<form class="flex flex-wrap items-end gap-2" method="post" action=${`${action}/settings`}>
                <label class="grid gap-1 text-sm"
                  >${t.slug}
                  <input
                    class="input"
                    name="slug"
                    minlength="3"
                    maxlength="40"
                    pattern="[a-z0-9](?:-?[a-z0-9]){2,39}"
                    value=${searchableSlug(team.id, team.slug)}
                    aria-describedby="team-slug-hint"
                /></label>
                <label class="grid gap-1 text-sm"
                  >${t.displayName}
                  <input class="input" name="displayName" required maxlength="64" value=${team.displayName}
                /></label>
                <button class="btn" type="submit">${actionIcon('Save')} ${t.save}</button>
              </form>
              <p class="text-muted-foreground text-xs" id="team-slug-hint">${t.slugHint}</p>
              ${avatarForm(t, input)}`,
          )
        : nothing
    }
    ${card(
      'members',
      t.members,
      html`<p class="text-muted-foreground text-sm">${t.roleLead}</p>
        ${compactList(
          t.members,
          input.members.map((member) => memberRow(t, locale, input, member)),
        )}`,
    )}
    ${input.invitations === null ? nothing : invitationsCard(t, locale, input, input.invitations)}`;
  return { crumbs, body };
}

/** The Team's avatar and the forms that upload a new one or go back to the drawn one. */
function avatarForm(t: PublisherText, input: TeamManageInput) {
  const action = `/teams/${input.team.id}/avatar`;
  return html`<div class="grid gap-3 border-t pt-4" data-team-avatar>
    <h3 class="font-medium">${t.avatar}</h3>
    <div class="flex flex-wrap items-center gap-4">
      ${teamAvatar({ slug: input.team.slug, avatarVersion: input.avatarVersion }, 64)}
      <form class="flex flex-wrap items-end gap-2" method="post" action=${action} enctype="multipart/form-data">
        <label class="grid gap-1 text-sm"
          >${t.avatarFile}
          <input
            class="input"
            type="file"
            name="avatar"
            accept="image/png,image/jpeg,image/webp"
            required
            data-avatar-shrink
        /></label>
        <button class="btn" type="submit">${actionIcon('Upload')} ${t.avatarUpload}</button>
      </form>
      ${
        input.avatarVersion === undefined || input.avatarVersion === GENERATED_AVATAR_VERSION
          ? nothing
          : html`<form method="post" action=${`${action}/remove`}>
              <button class="btn" data-variant="outline" type="submit">${actionIcon('X')} ${t.avatarRemove}</button>
            </form>`
      }
    </div>
    <p class="text-muted-foreground text-xs">${t.avatarHint}</p>
  </div>`;
}

function invitationsCard(t: PublisherText, locale: Locale, input: TeamManageInput, invitations: InvitationView[]) {
  // An admin invites editors only.
  const roles = input.role === 'owner' ? TEAM_ROLES : (['editor'] as const);
  return card(
    'invitations',
    t.invitations,
    html`${
        input.invited === undefined
          ? nothing
          : html`<div class="alert" role="status" data-invitation-link>
              <section class="grid gap-2">
                <p>${t.invitationSent(input.invited.name)}</p>
                <label class="grid gap-1 text-sm"
                  >${t.invitationLink} <input class="input font-mono text-xs" readonly value=${input.invited.link}
                /></label>
              </section>
            </div>`
      }
      ${
        invitations.length === 0
          ? html`<p class="text-muted-foreground text-sm">${t.noInvitations}</p>`
          : html`<ul class="grid gap-1 text-sm">
              ${invitations.map(
                (invitation) =>
                  html`<li>
                    ${publisherLabel({ kind: 'artist', slug: invitation.invitee.slug, name: invitation.invitee.displayName }, input.issuer)}
                    <span class="text-muted-foreground"
                      >@${invitation.invitee.slug} · ${t.roles[invitation.role]} · ${t.expires}
                      ${formatDate(invitation.expiresAt, locale, true)}</span
                    >
                  </li>`,
              )}
            </ul>`
      }
      <p class="text-muted-foreground text-sm">${t.inviteLead}</p>
      <form class="flex flex-wrap items-end gap-2" method="post" action=${`/teams/${input.team.id}/invitations`}>
        <label class="grid gap-1 text-sm"
          >${t.artistHandle}
          <input
            class="input"
            name="artist"
            data-suggest-url=${`/teams/${input.team.id}/artist-suggestions`}
            data-suggest-list="artist-suggestions"
            data-suggest-empty=${locale === 'ja' ? '該当するユーザーがいません。' : 'No matching users.'}
            required
            maxlength="64"
            autocomplete="off"
        /></label>
        <label class="grid gap-1 text-sm"
          >${t.role}
          <select class="select" name="role">
            ${roles.map((value) => html`<option value=${value}>${t.roles[value]}</option>`)}
          </select></label
        >
        <button class="btn" type="submit">${actionIcon('UserRoundPlus')} ${t.invite}</button>
      </form>
      <div class="not-data-open:sr-only rounded-md border p-1 text-sm" id="artist-suggestions"></div>`,
  );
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
