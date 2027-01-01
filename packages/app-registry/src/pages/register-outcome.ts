import { html, type TemplateResult } from '@be-music/service-web-theme/server';
import { RELEASE_VISIBILITIES, type ReleaseVisibility } from '../db/schema.ts';
import type { DraftPageInput } from './draft-pages.ts';
import type { PageText } from './text.ts';

/** The dialog's class that lets its footer follow the visibility chosen in the form. */
export const OUTCOME_GROUP = 'group/settings';

/** Shows a text while its visibility is the chosen one, also after the client puts an input back or discards it. */
const SHOWN: Record<ReleaseVisibility, string> = {
  public: 'hidden group-has-[[name=releaseVisibility][value=public]:checked]/settings:inline',
  unlisted: 'hidden group-has-[[name=releaseVisibility][value=unlisted]:checked]/settings:inline',
  private: 'hidden group-has-[[name=releaseVisibility][value=private]:checked]/settings:inline',
};

/**
 * What sending the registration leads to. An add-on waits for the main BMS's creator when that asks to approve add-ons.
 * One that cannot be published as it is (declined, or its main BMS is held or closed) gets no promise.
 */
function outcomeOf(addOn: DraftPageInput['addOn']): 'visibility' | 'approval' | 'unknown' {
  if (addOn === undefined || addOn.allowed) return 'visibility';
  return addOn.base?.add_on_policy === 'approval' && !addOn.rejected ? 'approval' : 'unknown';
}

const byVisibility = (texts: Readonly<Record<ReleaseVisibility, string>>): TemplateResult =>
  html`${RELEASE_VISIBILITIES.map(
    (visibility) => html`<span class=${SHOWN[visibility]} data-outcome=${visibility}>${texts[visibility]}</span>`,
  )}`;

/** The label of the button that sends the registration of someone who may publish. */
export function registerLabel(t: PageText, addOn: DraftPageInput['addOn']): TemplateResult | string {
  const outcome = outcomeOf(addOn);
  if (outcome === 'unknown') return t.settings.start;
  return outcome === 'approval' ? t.settings.requestApproval : byVisibility(t.settings.register);
}

/** What happens after that button, above it. */
export function registerNote(t: PageText, addOn: DraftPageInput['addOn']): TemplateResult {
  const outcome = outcomeOf(addOn);
  if (outcome === 'unknown') return html`<p>${t.settings.background}</p>`;
  return html`<p>${outcome === 'approval' ? t.settings.afterApproval : byVisibility(t.settings.afterRegister)}</p>`;
}
