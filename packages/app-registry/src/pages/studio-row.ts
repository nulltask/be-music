import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { actionIcon } from './action-icon.ts';
import { entityIcon, type EntityKind } from './entity-icon.ts';
import { formatRecent } from './format.ts';
import { CREATE_ITEMS, moderatedStudioPath } from './layout.ts';
import { packageText } from './package-text.ts';
import { publisherLabel } from './publisher-label.ts';

/** A Package, Course or difficulty table as the author's own lists know it. */
export interface OwnWork {
  owner: { id: string; kind: 'artist' | 'team'; slug: string; name: string };
  visibility: 'public' | 'unlisted' | 'private';
  state: 'draft' | 'published' | 'yanked';
  updatedAt: string;
}

/** Where Studio's rows and lists lead: none for a work with no page the reader may open. */
export interface StudioLinks {
  list: (kind: (typeof CREATE_ITEMS)[number][0]) => string;
  draft: (id: string) => string;
  package: (id: string) => string;
  course: (course: LinkedWork) => string | undefined;
  table: (table: LinkedWork) => string | undefined;
}

type LinkedWork = Pick<OwnWork, 'visibility' | 'state'> & { id: string; slug: string };

/** The author's own pages. */
export const AUTHOR_LINKS: StudioLinks = {
  list: (kind) => CREATE_ITEMS.find(([name]) => name === kind)![1],
  draft: (id) => `/drafts/${id}`,
  package: (id) => `/packages/${id}/edit`,
  course: ({ id }) => `/courses/${id}/edit`,
  table: ({ id }) => `/tables/${id}/edit`,
};

/** A moderator's read-only pages of Publisher `publisherId`; a Course or a table opens its public page, if any. */
export function moderatorLinks(publisherId: string): StudioLinks {
  const base = moderatedStudioPath(publisherId);
  const publicPage = (path: string, work: LinkedWork) =>
    work.state === 'published' && work.visibility !== 'private' ? `${path}/${work.slug}` : undefined;
  return {
    list: (kind) => `${base}/${kind}`,
    draft: (id) => `${base}/drafts/${id}`,
    package: (id) => `${base}/packages/${id}`,
    course: (course) => publicPage('/courses', course),
    table: (table) => publicPage('/difficulty-tables', table),
  };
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

export const visibilityIcons = { public: 'Globe', unlisted: 'Link', private: 'Lock' } as const;

/** Who can reach a published work, with the icon of that visibility. */
export const visibilityBadge = (locale: Locale, visibility: OwnWork['visibility']): TemplateResult =>
  html`<span class="badge gap-1 [&_svg]:size-3!" data-variant="secondary"
    >${actionIcon(visibilityIcons[visibility])}${packageText(locale).visibilityShort[visibility]}</span
  >`;

/** A row's title with its kind's icon, on up to two lines on a phone; the row takes it with `wrapTitle`. */
export const wrappedTitle = (kind: EntityKind, title: string): TemplateResult =>
  html`<span class="flex items-start gap-1.5"
    ><span class="inline-flex h-5 items-center">${entityIcon(kind)}</span
    ><span class="line-clamp-2 min-w-0 wrap-anywhere sm:line-clamp-1">${title}</span></span
  >`;

/** When a work last changed. On a phone, English leaves the word to screen readers, so the time itself is not cut. */
export const updatedDetail = (locale: Locale, at: string): TemplateResult =>
  locale === 'ja'
    ? html`${formatRecent(at, locale)} 更新`
    : html`<span class="max-sm:sr-only">Updated </span>${formatRecent(at, locale)}`;
