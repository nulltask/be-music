import { html, nothing } from 'lit';
import { TriangleAlert } from 'lucide-static';
import { messages } from './messages.ts';
import type { PickedBMS, RestChoice } from './upload-align.ts';
import { uploadIcon } from './upload-icon.ts';

/** How many names show before the rest are folded. */
const REST_SHOWN = 5;

/**
 * Asks what happens to the draft's files that a whole BMS leaves out, before anything is sent. `done` runs once the
 * author chose; the pick is empty then if they choose again.
 */
export function restView(pick: PickedBMS<{ path: string }>, done: () => void) {
  const t = messages();
  const rest = pick.rest ?? [];
  const decide = (choice: RestChoice) => {
    pick.decide(choice);
    done();
  };
  const names = (paths: readonly string[]) =>
    html`<ul class="grid gap-1 [overflow-wrap:anywhere]">
      ${paths.map((path) => html`<li><code>${path}</code></li>`)}
    </ul>`;
  const more = rest.slice(REST_SHOWN);
  return html`<div class="grid gap-3 text-sm" data-upload-rest>
    <div class="flex items-start gap-2" role="alert">
      <span class="text-amber-700 dark:text-amber-400">${uploadIcon(TriangleAlert)}</span>
      <div class="grid gap-1">
        <strong>${t.restHeading(rest.length)}</strong>
        <p class="text-muted-foreground">${t.restLead}</p>
      </div>
    </div>
    <div class="grid max-h-48 gap-1 overflow-y-auto rounded-md border p-3">
      ${names(rest.slice(0, REST_SHOWN))}
      ${
        more.length === 0
          ? nothing
          : html`<details>
              <summary class="cursor-pointer">${t.restMore(more.length)}</summary>
              <div class="mt-1">${names(more)}</div>
            </details>`
      }
    </div>
    <div class="grid gap-2 sm:grid-cols-2">
      ${(
        [
          ['keep', t.restKeep, t.restKeepHint],
          ['replace', t.restReplace, t.restReplaceHint(pick.files.length)],
        ] as const
      ).map(
        ([action, label, hint]) =>
          html`<div class="grid content-start gap-1">
            <button
              class="btn w-full"
              data-variant="outline"
              type="button"
              data-rest-action=${action}
              @click=${() => decide(action)}
            >
              ${label}
            </button>
            <p class="text-muted-foreground text-xs">${hint}</p>
          </div>`,
      )}
    </div>
    <button class="w-fit text-sm underline underline-offset-4" type="button" @click=${() => decide('cancel')}>
      ${t.chooseAgain}
    </button>
  </div>`;
}
