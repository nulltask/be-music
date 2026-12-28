import { actionIcon } from './action-icon.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import { html } from '@be-music/service-web-theme/server';

/** The words of a visibility control: the select's label and choices, what private does, and the button. */
export interface VisibilityText {
  label: string;
  choices: Readonly<Record<'public' | 'unlisted' | 'private', string>>;
  note: string;
  submit: string;
}

/**
 * The control that changes who reaches something already published (docs/registry-spec.md section 3.3): public,
 * unlisted, or private, and back. It takes effect at once, unlike a draft's visibility, which waits for publication.
 */
export function visibilityControl(
  action: string,
  text: VisibilityText,
  selected: string,
  hidden: Readonly<Record<string, string>> = {},
) {
  return html`<form
    class="grid gap-2"
    method="post"
    action=${action}
    hx-post=${action}
    hx-target=${IN_PLACE_TARGET}
    hx-select=${IN_PLACE_TARGET}
    hx-swap=${IN_PLACE_SWAP}
    data-visibility-control
  >
    ${Object.entries(hidden).map(([name, value]) => html`<input type="hidden" name=${name} value=${value} />`)}
    <label class="grid w-fit gap-1 text-sm"
      >${text.label}
      <select class="select" name="visibility">
        ${(['public', 'unlisted', 'private'] as const).map(
          (visibility) =>
            html`<option value=${visibility} ?selected=${visibility === selected}>${text.choices[visibility]}</option>`,
        )}
      </select>
    </label>
    <p class="text-muted-foreground text-xs">${text.note}</p>
    <div>
      <button class="btn" data-variant="outline" type="submit">${actionIcon('Eye')} ${text.submit}</button>
    </div>
  </form>`;
}
