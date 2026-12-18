import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { formatRecent } from './format.ts';
import { packageText } from './package-text.ts';
import { publisherLabel } from './publisher-label.ts';

/** A Package, Course or difficulty table as the author's own lists know it. */
export interface OwnWork {
  owner: { id: string; kind: 'artist' | 'team'; slug: string; name: string };
  visibility: 'public' | 'unlisted' | 'private';
  state: 'draft' | 'published' | 'yanked';
  updatedAt: string;
}

/**
 * The details of a work in the author's own list: its owner, unless the list is the owner's own (`publisherId`), its
 * visibility and when it last changed.
 */
export function ownWorkDetails(
  locale: Locale,
  work: OwnWork,
  issuer: string | undefined,
  publisherId: string | undefined,
): (string | TemplateResult | null)[] {
  return [
    work.owner.id === publisherId ? null : publisherLabel(work.owner, issuer),
    packageText(locale).visibilityShort[work.visibility],
    formatRecent(work.updatedAt, locale),
  ];
}

/** A work's state where it needs the author: a draft or a taken-down work. A published one says nothing. */
export function ownWorkState(locale: Locale, work: Pick<OwnWork, 'state'>): TemplateResult | typeof nothing {
  return work.state === 'published'
    ? nothing
    : html`<span class="badge" data-variant="secondary">${packageText(locale).states[work.state]}</span>`;
}
