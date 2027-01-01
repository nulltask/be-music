import { html, nothing } from '@be-music/service-web-theme/server';
import { actionIcon } from './action-icon.ts';
import type { PageText } from './text.ts';

export const SETTINGS_DIALOG_ID = 'settings-dialog';

/**
 * A button that opens the registration dialog, with what the page says while the tab keeps an input that was not sent:
 * the button then goes on with it, and another discards it. The client shows those parts (client/registration-notice.ts).
 */
export function settingsOpener(t: PageText, label?: string) {
  return html`<div class="grid gap-2" data-settings-opener>
    <p class="flex items-start gap-2 text-sm" role="status" data-unsent-notice hidden>
      ${actionIcon('Pencil')} ${t.settings.unsent}
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <button
        class="btn w-fit"
        data-variant=${label ? nothing : 'outline'}
        data-size=${label ? nothing : 'sm'}
        type="button"
        aria-haspopup="dialog"
        command="show-modal"
        commandfor=${SETTINGS_DIALOG_ID}
        data-dialog-open=${SETTINGS_DIALOG_ID}
      >
        ${actionIcon(label ? 'Eye' : 'Settings')} <span data-opener-label>${label ?? t.settings.open}</span
        ><span data-resume-label hidden>${t.settings.resume}</span>
      </button>
      <button
        class="btn"
        data-variant="ghost"
        data-size=${label ? nothing : 'sm'}
        type="button"
        data-discard-registration
        hidden
      >
        ${t.settings.discard}
      </button>
    </div>
  </div>`;
}
