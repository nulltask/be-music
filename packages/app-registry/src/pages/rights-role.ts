import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { PreviousRole } from '../drafts/rights-model.ts';
import { pageText } from './text.ts';

/** The roles a track's uploader chooses from; an add-on's author has no choice. */
const CHOICES = ['author', 'licensed-distributor'] as const;

/**
 * The uploader's role toward the track. Nothing is chosen until they choose or have declared one, so a declaration
 * never says something its author passed over. client/rights-role.ts asks for a missing choice at `data-role-error`.
 */
export function roleChoice(
  locale: Locale,
  input: {
    /** The role chosen before, or what a refused form was sent with. */
    chosen: string | undefined;
    invalid: boolean;
    /** For an update whose rights are not declared yet: what the published revision was declared as. */
    previous?: PreviousRole | undefined;
    /** Whether the browser asks for a choice itself; a bulk form takes one per track instead. */
    required: boolean;
  },
): TemplateResult {
  const t = pageText(locale);
  const { chosen, invalid, previous, required } = input;
  const previousLabel = CHOICES.find((role) => role === previous?.role);
  return html`<fieldset
    class="grid min-w-0 gap-2 text-sm sm:grid-cols-2"
    data-role-choice
    aria-describedby="role-error"
  >
    <legend class="mb-1 font-medium">
      ${t.role} <span class="badge" data-variant="secondary">${t.required}</span>
    </legend>
    ${
      previous === undefined || previousLabel === undefined
        ? nothing
        : html`<p class="text-muted-foreground sm:col-span-2" data-previous-role>
            ${t.previousRole(previous.revision, t.roleChoices[previousLabel])}
          </p>`
    }
    ${CHOICES.map(
      (role) =>
        html`<label
          class="flex cursor-pointer items-start gap-2 rounded-md border p-3 has-checked:border-primary has-checked:bg-muted/50"
        >
          <input
            class="input mt-0.5 shrink-0"
            type="radio"
            name="role"
            value=${role}
            ?checked=${role === chosen}
            ?required=${required}
            aria-invalid=${invalid ? 'true' : nothing}
            aria-describedby=${`role-hint-${role}`}
          />
          <span class="grid gap-0.5">
            <span>${t.roleChoices[role]}</span>
            <span id=${`role-hint-${role}`} class="text-muted-foreground text-xs">${t.roleHints[role]}</span>
          </span>
        </label>`,
    )}
    <p id="role-error" class="text-destructive sm:col-span-2" role="alert" data-role-error ?hidden=${!invalid}>
      ${t.chooseRole}
    </p>
  </fieldset>`;
}
