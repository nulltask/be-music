import { actionIcon } from './action-icon.ts';
import { html } from '@be-music/service-web-theme/server';

/** The words of one take-down control: the button that opens it, what taking down does, and the confirmation. */
export interface TakeDownText {
  open: string;
  warning: string;
  confirm: string;
  submit: string;
}

/** The form field a take-down must carry; {@link confirmTakeDown} refuses a form without it. */
export const TAKE_DOWN_CONFIRMATION = 'confirm';

/**
 * A take-down behind a second step: the button opens a warning and a required checkbox, and only then the destructive
 * button sends the form. It works without scripts, since the page's content security policy blocks inline ones.
 */
export function takeDownControl(action: string, text: TakeDownText, hidden: Readonly<Record<string, string>> = {}) {
  return html`<details class="grid gap-3" data-take-down>
    <summary class="btn w-fit list-none [&::-webkit-details-marker]:hidden" data-variant="outline">
      ${actionIcon('CircleOff')} ${text.open}
    </summary>
    <form class="mt-3 grid max-w-prose gap-3" method="post" action=${action}>
      ${Object.entries(hidden).map(([name, value]) => html`<input type="hidden" name=${name} value=${value} />`)}
      <div class="alert" data-variant="destructive" role="note"><section>${text.warning}</section></div>
      <label class="label gap-2 text-sm font-normal"
        ><input class="input" type="checkbox" name=${TAKE_DOWN_CONFIRMATION} value="yes" required />
        ${text.confirm}</label
      >
      <div>
        <button class="btn" data-variant="destructive" type="submit">${actionIcon('CircleOff')} ${text.submit}</button>
      </div>
    </form>
  </details>`;
}
