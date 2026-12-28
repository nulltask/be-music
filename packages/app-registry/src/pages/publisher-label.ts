import { avatarTemplate, html } from '@be-music/service-web-theme/server';
import { artistAvatarURL } from '../browse/browse.ts';
import { teamAvatarURL } from '../publishers/team-avatars.ts';

export function artistAvatar(artist: { name: string; avatarURL?: string | undefined }, size: number) {
  if (artist.avatarURL) return avatarTemplate({ src: artist.avatarURL, size });
  const initial = Array.from(artist.name.trim())[0]?.toUpperCase() ?? '?';
  return html`<span
    aria-hidden="true"
    style=${'inline-size:' + size + 'px;block-size:' + size + 'px'}
    class=${'avatar bg-muted text-muted-foreground inline-flex shrink-0 items-center justify-center rounded-full ' + (size > 32 ? 'text-xl' : 'text-xs')}
    >${initial}</span
  >`;
}

/**
 * A Team's avatar, clipped to a squircle so it reads apart from an Artist's circle. The Registry serves it for every
 * Team: the uploaded picture or one drawn from the Team's ID (src/publishers/team-avatars.ts).
 */
export function teamAvatar(team: { slug: string; avatarVersion?: string | undefined }, size: number) {
  return avatarTemplate({ src: teamAvatarURL(team.slug, team.avatarVersion), size, shape: 'squircle' });
}

export function publisherLabel(publisher: { kind: 'artist' | 'team'; slug: string; name: string }, issuer?: string) {
  const avatar =
    publisher.kind === 'team'
      ? teamAvatar(publisher, 20)
      : artistAvatar({ name: publisher.name, avatarURL: artistAvatarURL(issuer, publisher.slug) }, 20);
  return html`<span class="inline-flex max-w-full items-center gap-1.5 align-bottom" data-entity=${publisher.kind}>
    ${avatar}
    <span class="truncate">${publisher.name}</span></span
  >`;
}
