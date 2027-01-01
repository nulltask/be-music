import type { DraftState } from '../db/schema.ts';
import type { PageText } from './text.ts';

/** The states before the charts were read, when a draft has no title to show yet. */
export const REGISTERING_STATES: ReadonlySet<DraftState> = new Set(['DRAFT', 'UPLOADING', 'UPLOADED', 'SCANNING']);

/**
 * What a registration is called: its title, or whether one is still to come from the charts or is missing. A track may
 * be titled “Untitled”, so the words for a missing title say that it is missing.
 */
export function draftName(t: PageText, draft: { state: DraftState; title?: string | null | undefined }): string {
  return draft.title || (REGISTERING_STATES.has(draft.state) ? t.newTrackName : t.titleNotSet);
}
