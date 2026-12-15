import { html, type TemplateResult } from '@be-music/service-web-theme/server';
import { actionIcon } from './action-icon.ts';
import { STUDIO_PATH, STUDIO_TRACKS_PATH } from './layout.ts';
import type { PageText } from './text.ts';

/** The archived registrations of the Publisher the Account acts as. */
export const ARCHIVED_REGISTRATIONS_PATH = `${STUDIO_PATH}/archived`;

/** The pages an archive or restore form is sent from, which decide where a restore returns. */
export type ArchiveOrigin = 'list' | 'archived' | 'draft';

/** The page shown after a registration is restored: the one the form was on, and the list for anything else. */
export function restoredPath(from: string | undefined, draftId: string): string {
  if (from === 'draft') return `/drafts/${draftId}?notice=restored`;
  return `${from === 'archived' ? ARCHIVED_REGISTRATIONS_PATH : STUDIO_TRACKS_PATH}?notice=restored`;
}

/** The button that archives a registration; `title` names the registration where a page holds several. */
export function archiveButton(t: PageText, draftId: string, title?: string): TemplateResult {
  const label = t.archive.submit;
  return html`<form method="post" action=${`/drafts/${draftId}/archive`} data-archive>
    <button
      class="btn"
      data-size="sm"
      data-variant="outline"
      type="submit"
      aria-label=${title === undefined ? label : t.archive.submitNamed(title)}
    >
      ${actionIcon('Archive')} ${label}
    </button>
  </form>`;
}

/** The button that restores an archived registration. */
export function restoreButton(t: PageText, draftId: string, from: ArchiveOrigin, title?: string): TemplateResult {
  const label = t.archive.restore;
  return html`<form method="post" action=${`/drafts/${draftId}/restore`} data-restore>
    <input type="hidden" name="from" value=${from} />
    <button
      class="btn"
      data-size="sm"
      data-variant="outline"
      type="submit"
      aria-label=${title === undefined ? label : t.archive.restoreNamed(title)}
    >
      ${actionIcon('ArchiveRestore')} ${label}
    </button>
  </form>`;
}
