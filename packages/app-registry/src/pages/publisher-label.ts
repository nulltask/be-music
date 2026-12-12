import { avatarTemplate, html } from '@be-music/service-web-theme/server';
import { artistAvatarURL } from '../browse/browse.ts';
import { entityLabel } from './entity-icon.ts';

export function artistAvatar(artist: { name: string; avatarURL?: string | undefined }, size: number) {
  if (artist.avatarURL) return avatarTemplate({ src: artist.avatarURL, size });
  const initial = Array.from(artist.name.trim())[0]?.toUpperCase() ?? '?';
  return html`<span
    aria-hidden="true"
    style=${'inline-size:' + size + 'px;block-size:' + size + 'px'}
    class="avatar bg-muted text-muted-foreground inline-flex shrink-0 items-center justify-center rounded-full text-xs"
    >${initial}</span
  >`;
}

export function publisherLabel(
  publisher: { kind: 'artist' | 'team'; slug: string; name: string },
  issuer?: string,
  large = false,
) {
  if (publisher.kind === 'team') return entityLabel('team', publisher.name);
  const src = artistAvatarURL(issuer, publisher.slug);
  return html`<span class="inline-flex max-w-full items-center gap-1.5 align-bottom" data-entity="artist">
    ${artistAvatar({ name: publisher.name, avatarURL: src }, large ? 48 : 20)}
    <span class="truncate">${publisher.name}</span></span
  >`;
}
