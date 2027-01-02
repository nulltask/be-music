import { GENERATED_AVATAR_VERSION } from '@be-music/service-avatar';
import type { Locale } from '@be-music/service-web-theme';
import { dialogCloseTemplate, html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { publisherPath } from '../browse/browse.ts';
import { TEAM_ROLES, type TeamRole } from '../db/schema.ts';
import type { InvitationView } from '../publishers/invitations.ts';
import { searchableSlug, TEAM_PERMISSIONS, type MemberView, type TeamView } from '../publishers/teams.ts';
import { actionIcon } from './action-icon.ts';
import { browseText } from './browse-text.ts';
import { compactList, compactRow } from './compact-list.ts';
import { formatDate, withValue } from './format.ts';
import { TEAMS_PATH, type PageContent } from './layout.ts';
import { packageText } from './package-text.ts';
import { publisherLabel, teamAvatar } from './publisher-label.ts';
import { publisherText, type PublisherText } from './publisher-text.ts';
import { WAITING_RING_CLASS } from './waiting-status.ts';

/** Why an invitation was not made, with what was typed. */
export interface InviteError {
  reason: 'unknown' | 'member';
  artist: string;
  role: TeamRole;
}

/** An invitation's link and whom it is for: `null` for whoever gets it. */
interface Invited {
  name: string | null;
  link: string;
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
  invited?: Invited;
  inviteError?: InviteError;
  notice?: 'joined' | 'saved' | 'role' | 'removed' | 'revoked';
  /** The version of the Team's avatar (`teamAvatarVersion`), so the page shows a new upload at once. */
  avatarVersion?: string;
}

const INVITE_DIALOG = 'invite-dialog';
const LEAVE_DIALOG = 'leave-dialog';

const can = (role: TeamRole, action: keyof typeof TEAM_PERMISSIONS) =>
  (TEAM_PERMISSIONS[action] as readonly TeamRole[]).includes(role);

/** The attributes of a button that opens a dialog would repeat, so the button is made here. */
export function dialogButton(input: {
  dialog: string;
  label: TemplateResult;
  variant?: 'outline';
  small?: boolean;
  name?: string;
  /** Keeps the button off; the element with this ID says why. */
  offBecause?: string | undefined;
}) {
  return html`<button
    class="btn w-fit"
    type="button"
    data-variant=${input.variant ?? nothing}
    data-size=${input.small ? 'sm' : nothing}
    aria-label=${input.name ?? nothing}
    aria-haspopup="dialog"
    aria-describedby=${input.offBecause ?? nothing}
    command="show-modal"
    commandfor=${input.dialog}
    data-dialog-open=${input.dialog}
    ?disabled=${input.offBecause !== undefined}
  >
    ${input.label}
  </button>`;
}

/** A submit button that shows a ring while its form is on its way (client/forms.ts). */
export const submitButton = (form: string, label: TemplateResult, busy: string, destructive = false) =>
  html`<button
    class="btn group/submit"
    type="submit"
    form=${form}
    data-variant=${destructive ? 'destructive' : nothing}
  >
    <span class="inline-flex items-center gap-2 group-aria-busy/submit:hidden">${label}</span>
    <span class="hidden items-center gap-2 group-aria-busy/submit:inline-flex"
      ><span class=${WAITING_RING_CLASS} aria-hidden="true"></span>${busy}</span
    >
  </button>`;

/** Asks before a member is removed or leaves, or an invitation is revoked. */
function confirmDialog(
  t: PublisherText,
  input: {
    id: string;
    action: string;
    title: string;
    name: string;
    warning: string;
    submit: string;
    busy: string;
    icon?: 'X';
  },
) {
  const form = `${input.id}-form`;
  return html`<dialog class="dialog" id=${input.id} aria-labelledby=${`${input.id}-title`}>
    <div class="max-w-md">
      <header><h2 id=${`${input.id}-title`}>${input.title}</h2></header>
      <section class="grid gap-2 text-sm">
        <p class="font-medium wrap-anywhere">${input.name}</p>
        <p class="text-muted-foreground">${input.warning}</p>
        <form method="post" action=${input.action} id=${form} data-update></form>
      </section>
      <footer>
        <form method="dialog"><button class="btn max-sm:w-full" data-variant="outline">${t.cancel}</button></form>
        ${submitButton(form, html`${actionIcon(input.icon ?? 'UserRoundMinus')} ${input.submit}`, input.busy, true)}
      </footer>
      ${dialogCloseTemplate(t.cancel)}
    </div>
  </dialog>`;
}

const memberName = (t: PublisherText, member: MemberView) => member.artist?.displayName ?? t.noArtist;

/** Whether `member` is the Team's only owner, who can neither leave nor take another role. */
const onlyOwner = (input: TeamManageInput, member: MemberView) =>
  member.role === 'owner' && input.members.filter((other) => other.role === 'owner').length === 1;

/** The button shows only once another role is chosen, which the stylesheet tells without a script. */
function roleForm(t: PublisherText, member: MemberView, action: string, offBecause: string | undefined) {
  return html`<form class="group/role flex items-center gap-2" method="post" action=${action} data-update>
    <select
      class="select w-auto!"
      name="role"
      aria-label=${t.roleOf(memberName(t, member))}
      aria-describedby=${offBecause ?? nothing}
      ?disabled=${offBecause !== undefined}
      autocomplete="off"
    >
      ${TEAM_ROLES.map(
        (value) =>
          html`<option
            value=${value}
            ?selected=${value === member.role}
            data-current=${value === member.role ? '' : nothing}
          >
            ${t.roles[value]}
          </option>`,
      )}
    </select>
    <button
      class="btn hidden! group-has-[option:checked:not([data-current])]/role:inline-flex!"
      data-size="sm"
      type="submit"
      data-change-role
    >
      ${t.changeRole}
    </button>
  </form>`;
}

const removeDialogId = (index: number) => `remove-member-${index + 1}`;

/** An owner removes anyone, an admin only editors; leaving has a section of its own. */
const removable = (input: TeamManageInput, member: MemberView) =>
  member.accountId !== input.actorSub &&
  can(input.role, 'inviteMembers') &&
  (input.role === 'owner' || member.role === 'editor');

const memberPath = (input: TeamManageInput, accountId: string) =>
  `/teams/${input.team.id}/members/${encodeURIComponent(accountId)}`;

function memberRow(t: PublisherText, locale: Locale, input: TeamManageInput, member: MemberView, index: number) {
  const editable = can(input.role, 'changeRoles');
  const kept = editable && onlyOwner(input, member) ? 'only-owner-role' : undefined;
  return compactRow({
    title:
      member.artist === null
        ? t.noArtist
        : publisherLabel({ kind: 'artist', slug: member.artist.slug, name: member.artist.displayName }, input.issuer),
    ...(member.artist === null ? {} : { href: publisherPath(member.artist), titleHint: member.artist.displayName }),
    details: [
      member.accountId === input.actorSub ? t.you : nothing,
      editable ? nothing : t.roles[member.role],
      withValue(t.joined, formatDate(member.joinedAt, locale, true)),
    ],
    wrapEnd: true,
    end:
      editable || removable(input, member)
        ? html`${editable ? roleForm(t, member, `${memberPath(input, member.accountId)}/role`, kept) : nothing}
          ${
            removable(input, member)
              ? dialogButton({
                  dialog: removeDialogId(index),
                  label: html`${t.remove}`,
                  name: t.removeName(memberName(t, member)),
                  variant: 'outline',
                  small: true,
                })
              : nothing
          }`
        : nothing,
    extra: kept === undefined ? nothing : html`<p class="text-muted-foreground" id=${kept}>${t.onlyOwner}</p>`,
  });
}

const listHeading = (id: string, title: string, end: TemplateResult) =>
  html`<div class="flex flex-wrap items-center justify-between gap-2">
    <h2 class="font-medium" id=${id}>${title}</h2>
    <div class="flex items-center gap-3">${end}</div>
  </div>`;

const total = (label: string) => html`<span class="text-muted-foreground text-sm tabular-nums">${label}</span>`;

function membersSection(t: PublisherText, locale: Locale, input: TeamManageInput) {
  return html`<section class="grid gap-2" aria-labelledby="members-heading" id="members">
    ${listHeading(
      'members-heading',
      t.members,
      html`${total(t.memberTotal(input.members.length))}
      ${
        input.invitations === null
          ? nothing
          : dialogButton({ dialog: INVITE_DIALOG, label: html`${actionIcon('UserRoundPlus')} ${t.invite}` })
      }`,
    )}
    ${compactList(
      t.members,
      input.members.map((member, index) => memberRow(t, locale, input, member, index)),
    )}
    ${input.members.map((member, index) =>
      removable(input, member)
        ? confirmDialog(t, {
            id: removeDialogId(index),
            action: `${memberPath(input, member.accountId)}/remove`,
            title: t.removeTitle,
            name: memberName(t, member),
            warning: t.removeWarning,
            submit: t.remove,
            busy: t.removing,
          })
        : nothing,
    )}
  </section>`;
}

const revokeDialogId = (index: number) => `revoke-invitation-${index + 1}`;

/** Whom an invitation is for, as its row and its dialog name it. */
const inviteeName = (t: PublisherText, { invitee }: InvitationView) => invitee?.displayName ?? t.anyoneWithLink;

/** An owner revokes any invitation, an admin only an editor's, as they make them. */
const revocable = (input: TeamManageInput, invitation: InvitationView) =>
  input.role === 'owner' || invitation.role === 'editor';

function invitationRow(
  t: PublisherText,
  locale: Locale,
  input: TeamManageInput,
  invitation: InvitationView,
  index: number,
) {
  const { invitee, role, expiresAt } = invitation;
  return compactRow({
    title:
      invitee === null
        ? t.anyoneWithLink
        : publisherLabel({ kind: 'artist', slug: invitee.slug, name: invitee.displayName }, input.issuer),
    ...(invitee === null ? {} : { href: publisherPath(invitee), titleHint: invitee.displayName }),
    details: [t.roles[role], withValue(t.expires, formatDate(expiresAt, locale, true))],
    end: revocable(input, invitation)
      ? dialogButton({
          dialog: revokeDialogId(index),
          label: html`${t.revoke}`,
          name: t.revokeName(inviteeName(t, invitation)),
          variant: 'outline',
          small: true,
        })
      : nothing,
  });
}

function invitationsSection(t: PublisherText, locale: Locale, input: TeamManageInput) {
  const { invitations } = input;
  if (invitations === null || invitations.length === 0) return nothing;
  return html`<section class="grid gap-2" aria-labelledby="invitations-heading" id="invitations">
    ${listHeading('invitations-heading', t.invitations, total(t.invitationTotal(invitations.length)))}
    ${compactList(
      t.invitations,
      invitations.map((invitation, index) => invitationRow(t, locale, input, invitation, index)),
    )}
    ${invitations.map((invitation, index) =>
      revocable(input, invitation)
        ? confirmDialog(t, {
            id: revokeDialogId(index),
            action: `/teams/${input.team.id}/invitations/${invitation.id}/revoke`,
            title: t.revokeTitle,
            name: inviteeName(t, invitation),
            warning: t.revokeWarning,
            submit: t.revoke,
            busy: t.revoking,
            icon: 'X',
          })
        : nothing,
    )}
  </section>`;
}

/** The link of an invitation just made, to copy; the Registry keeps only its hash, so it is never shown again. */
function invitedDialog(t: PublisherText, locale: Locale, teamId: string, invited: Invited) {
  const send = invited.name === null ? t.openInvitationSent : t.invitationSent(invited.name);
  return html`<dialog class="dialog" id=${INVITE_DIALOG} aria-labelledby="invite-title" data-open-on-load>
      <div class="max-w-md">
        <header>
          <h2 id="invite-title">${t.invitationLink}</h2>
          <p>${send}</p>
        </header>
        <section class="grid gap-2" data-invitation-link>
          <div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2" data-share-row>
            <input
              class="input min-w-0 font-mono text-xs"
              aria-label=${t.invitationLink}
              readonly
              value=${invited.link}
            />
            <registry-embed-copy
              class="contents"
              data-label=${t.copyInvitation}
              data-copied=${browseText(locale).copied}
              data-failed=${packageText(locale).manualURL}
            ></registry-embed-copy>
          </div>
          <p class="text-muted-foreground text-sm">${t.invitationOnce}</p>
        </section>
        <footer>
          <a class="btn" data-variant="outline" href=${`/teams/${teamId}/manage#${INVITE_DIALOG}`}
            >${actionIcon('UserRoundPlus')} ${t.inviteAnother}</a
          >
          <form method="dialog"><button class="btn max-sm:w-full">${t.close}</button></form>
        </footer>
        ${dialogCloseTemplate(t.close)}
      </div>
    </dialog>
    <p class="hidden text-sm wrap-anywhere noscript:block" data-invitation-fallback>
      ${send} ${t.invitationOnce}<br />${invited.link}
    </p>`;
}

/** Whom to invite and as what. An admin invites editors only. */
function inviteDialog(t: PublisherText, locale: Locale, input: TeamManageInput) {
  if (input.invitations === null) return nothing;
  const { team, inviteError: error } = input;
  if (input.invited !== undefined) return invitedDialog(t, locale, team.id, input.invited);
  const roles = input.role === 'owner' ? TEAM_ROLES : (['editor'] as const);
  const chosen = error?.role ?? 'editor';
  return html`<dialog
    class="dialog"
    id=${INVITE_DIALOG}
    aria-labelledby="invite-title"
    ?data-open-on-load=${error !== undefined}
  >
    <div class="max-w-md">
      <header>
        <h2 id="invite-title">${t.invite}</h2>
        <p>${t.inviteLead}</p>
      </header>
      <section>
        <form class="grid gap-4" method="post" action=${`/teams/${team.id}/invitations`} id="invite-form" data-update>
          <div class="group/role grid gap-1 text-sm">
            <label class="grid gap-1"
              >${t.role}
              <select class="select" name="role" aria-describedby="invite-role-hint">
                ${roles.map(
                  (value) => html`<option value=${value} ?selected=${value === chosen}>${t.roles[value]}</option>`,
                )}
              </select></label
            >
            <div class="text-muted-foreground grid text-xs" id="invite-role-hint">
              ${
                // All of them take the same place, so the dialog keeps its height as the role changes.
                roles.map((value) => html`<p class=${ROLE_HINT_CLASS[value]}>${t.roleHints[value]}</p>`)
              }
            </div>
          </div>
          <div class="grid gap-1 text-sm">
            <label class="grid gap-1"
              >${t.invitee}
              <input
                class="input"
                name="artist"
                value=${error?.artist ?? ''}
                placeholder=${t.inviteePlaceholder}
                data-suggest-url=${`/teams/${team.id}/artist-suggestions`}
                data-suggest-list="artist-suggestions"
                data-suggest-empty=${t.noInvitee}
                maxlength="64"
                autocomplete="off"
                aria-invalid=${error === undefined ? nothing : 'true'}
                aria-describedby=${error === undefined ? 'invitee-hint' : 'invite-error invitee-hint'}
            /></label>
            <p class="text-muted-foreground text-xs" id="invitee-hint">${t.inviteeHint}</p>
            ${
              error === undefined
                ? nothing
                : html`<p class="text-destructive" role="alert" id="invite-error" data-form-error>
                    ${t.inviteErrors[error.reason]}
                  </p>`
            }
            <div class="h-32 overflow-y-auto">
              <div class="not-data-open:sr-only rounded-md border p-1" id="artist-suggestions"></div>
            </div>
          </div>
        </form>
      </section>
      <footer>
        <form method="dialog"><button class="btn max-sm:w-full" data-variant="outline">${t.cancel}</button></form>
        ${submitButton('invite-form', html`${actionIcon('Link')} ${t.createInvitation}`, t.creating)}
      </footer>
      ${dialogCloseTemplate(t.cancel)}
    </div>
  </dialog>`;
}

/** Whole class names, as the stylesheet's build reads them from the source. */
const ROLE_HINT_CLASS: Record<TeamRole, string> = {
  owner: '[grid-area:1/1] invisible group-has-[option[value=owner]:checked]/role:visible',
  admin: '[grid-area:1/1] invisible group-has-[option[value=admin]:checked]/role:visible',
  editor: '[grid-area:1/1] invisible group-has-[option[value=editor]:checked]/role:visible',
};

/** The Team's avatar and the forms that upload a new one or go back to the drawn one. */
function avatarForms(t: PublisherText, input: TeamManageInput) {
  const action = `/teams/${input.team.id}/avatar`;
  return html`<div class="grid gap-2" data-team-avatar>
    <h3 class="text-sm font-medium">${t.avatar}</h3>
    <div class="flex flex-wrap items-center gap-3">
      ${teamAvatar({ slug: input.team.slug, avatarVersion: input.avatarVersion }, 64)}
      <form
        class="flex min-w-0 flex-wrap items-center gap-2"
        method="post"
        action=${action}
        enctype="multipart/form-data"
      >
        <input
          class="input w-64! max-w-full"
          type="file"
          name="avatar"
          accept="image/png,image/jpeg,image/webp"
          aria-label=${t.avatarFile}
          aria-describedby="team-avatar-hint"
          required
          data-avatar-shrink
        />
        <button class="btn" data-variant="outline" type="submit">${actionIcon('Upload')} ${t.avatarUpload}</button>
      </form>
      ${
        input.avatarVersion === undefined || input.avatarVersion === GENERATED_AVATAR_VERSION
          ? nothing
          : html`<form method="post" action=${`${action}/remove`}>
              <button class="btn" data-variant="outline" type="submit">${actionIcon('X')} ${t.avatarRemove}</button>
            </form>`
      }
    </div>
    <p class="text-muted-foreground text-xs" id="team-avatar-hint">${t.avatarHint}</p>
  </div>`;
}

function settingsSection(t: PublisherText, input: TeamManageInput) {
  const { team } = input;
  return html`<section class="card" data-size="sm" aria-labelledby="settings-heading" id="settings">
    <header><h2 id="settings-heading">${t.teamSettings}</h2></header>
    <section class="grid gap-5">
      ${avatarForms(t, input)}
      <form class="grid gap-4" method="post" action=${`/teams/${team.id}/settings`}>
        <label class="grid gap-1 text-sm"
          ><span class="font-medium">${t.displayName}</span>
          <input class="input" name="displayName" required maxlength="64" value=${team.displayName}
        /></label>
        <label class="grid gap-1 text-sm"
          ><span class="font-medium">${t.slug}</span>
          <input
            class="input"
            name="slug"
            minlength="3"
            maxlength="40"
            pattern="[a-z0-9](?:-?[a-z0-9]){2,39}"
            value=${searchableSlug(team.id, team.slug)}
            aria-describedby="team-slug-hint"
          />
          <span class="text-muted-foreground text-xs" id="team-slug-hint">${t.slugHint}</span></label
        >
        <div><button class="btn" type="submit">${actionIcon('Save')} ${t.save}</button></div>
      </form>
    </section>
  </section>`;
}

function leaveSection(t: PublisherText, input: TeamManageInput) {
  const self = input.members.find((member) => member.accountId === input.actorSub);
  if (self === undefined) return nothing;
  const kept = onlyOwner(input, self);
  return html`<section class="card" data-size="sm" aria-labelledby="leave-heading" id="leave">
    <header><h2 id="leave-heading">${t.leaveTeam}</h2></header>
    <section class="grid gap-3">
      <p class="text-muted-foreground text-sm" id="leave-hint">${kept ? t.onlyOwner : t.leaveWarning}</p>
      ${dialogButton({
        dialog: LEAVE_DIALOG,
        label: html`${actionIcon('UserRoundMinus')} ${t.leave}`,
        variant: 'outline',
        offBecause: kept ? 'leave-hint' : undefined,
      })}
      ${
        kept
          ? nothing
          : confirmDialog(t, {
              id: LEAVE_DIALOG,
              action: `${memberPath(input, input.actorSub)}/remove`,
              title: t.leaveTitle,
              name: input.team.displayName,
              warning: t.leaveWarning,
              submit: t.leave,
              busy: t.leaving,
            })
      }
    </section>
  </section>`;
}

/** A Team's members, invitations and settings, for its members (docs/registry-spec.md section 3.4). */
export function teamManageBody(locale: Locale, input: TeamManageInput): PageContent {
  const t = publisherText(locale);
  const { team, role } = input;
  const notices = {
    joined: t.joinedNotice(team.displayName),
    saved: t.saved,
    role: t.roleChanged,
    removed: t.removed,
    revoked: t.revoked,
  };
  const notice = input.notice && notices[input.notice];
  const body = html`<div class="grid gap-2">
      <div class="flex min-w-0 items-center gap-3">
        <span class="shrink-0">${teamAvatar({ slug: team.slug, avatarVersion: input.avatarVersion }, 40)}</span>
        <h1 class="min-w-0 text-2xl font-semibold tracking-tight wrap-anywhere">${team.displayName}</h1>
      </div>
      <p class="text-muted-foreground text-sm">
        ${team.slug === team.id ? nothing : `@${team.slug} · `}${t.yourRole(t.roles[role])} ·
        <a href=${publisherPath(team)}>${t.publicPage}</a>
      </p>
      ${notice === undefined ? nothing : html`<p class="text-sm" role="status">${notice}</p>`}
    </div>
    ${membersSection(t, locale, input)} ${invitationsSection(t, locale, input)}
    ${can(role, 'editSettings') ? settingsSection(t, input) : nothing} ${leaveSection(t, input)}
    ${inviteDialog(t, locale, input)}`;
  return {
    crumbs: [
      { label: t.teamsTitle, href: TEAMS_PATH },
      { label: team.displayName, kind: 'team' },
    ],
    body,
  };
}
