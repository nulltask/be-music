import { html } from '@be-music/service-web-theme/server';
import type { PageContent } from '../template.ts';
import { rankedResults, type ResultOutcome } from '../../rulesets.ts';
import { RULESET_LABELS } from '../format.ts';

/**
 * Why a play from before a ruleset stopped changing long notes has no rank under some rulesets (ADR 0063); nothing for
 * any other play.
 */
export function LegacyLongNotesNote(
  results: ReadonlyArray<{ ruleset: string; outcome: ResultOutcome | null }>,
  copy: { legacyLongNotesTitle: string; legacyLongNotes: (rulesets: readonly string[]) => string },
): PageContent {
  const legacy = rankedResults(results).filter(({ outcome }) => outcome === 'legacy-long-notes');
  if (legacy.length === 0) return null;
  return html`<div class="alert" role="note">
    <h2>${copy.legacyLongNotesTitle}</h2>
    <section>${copy.legacyLongNotes(legacy.map(({ ruleset }) => RULESET_LABELS[ruleset] ?? ruleset))}</section>
  </div>`;
}
