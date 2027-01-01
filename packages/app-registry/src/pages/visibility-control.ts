import type { Locale } from '@be-music/service-web-theme';
import { ADD_ON_POLICIES } from '../db/schema.ts';
import { browseText } from './browse-text.ts';
import { actionIcon } from './action-icon.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import type { PageText } from './text.ts';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';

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
  fields?: TemplateResult,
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
    <label class="grid w-fit max-w-full min-w-0 gap-1 text-sm"
      >${text.label}
      <select class="select max-w-full" name="visibility">
        ${(['public', 'unlisted', 'private'] as const).map(
          (visibility) =>
            html`<option value=${visibility} ?selected=${visibility === selected}>${text.choices[visibility]}</option>`,
        )}
      </select>
    </label>
    <p class="text-muted-foreground text-xs">${text.note}</p>
    ${fields ?? nothing}
    <div class="flex">
      <button class=${fields ? 'btn ml-auto' : 'btn'} data-variant=${fields ? nothing : 'outline'} type="submit">
        ${actionIcon(fields ? 'Save' : 'Eye')} ${text.submit}
      </button>
    </div>
  </form>`;
}

/** The selected option also drives the hint when the bulk editor restores a track's settings. */
export function addOnPolicyField(locale: Locale, selected: string, disabledHint?: string) {
  const b = browseText(locale).addOns;
  return html`<div class="group/policy grid min-w-0 gap-1 text-sm">
    <label class="flex flex-wrap items-center justify-between gap-1 font-medium">
      ${b.policy}
      <select class="select max-w-full" name="addOnPolicy" aria-describedby="policy-hint">
        ${ADD_ON_POLICIES.map((policy) => html`<option value=${policy} ?selected=${policy === selected}>${b.policies[policy]}</option>`)}
      </select>
    </label>
    <p class="text-muted-foreground text-xs group-disabled/access:hidden">${b.policyLead}</p>
    <div id="policy-hint" class="text-pretty text-xs" aria-live="polite" aria-atomic="true">
      <p class="hidden text-muted-foreground group-disabled/access:block">${disabledHint}</p>
      <div class="group-disabled/access:hidden">
        <p class="hidden group-has-[option[value=closed]:checked]/policy:block">${b.policyHints.closed}</p>
        <p class="hidden group-has-[option[value=approval]:checked]/policy:block">${b.policyHints.approval}</p>
        <p class="hidden items-start gap-2 font-medium group-has-[option[value=open]:checked]/policy:flex">
          ${actionIcon('TriangleAlert')} ${b.policyHints.open}
        </p>
      </div>
    </div>
  </div>`;
}

/** Public-only permissions stay visible when the creator switches visibility. */
export function publicTrackSettings(
  locale: Locale,
  t: PageText,
  isPublic: boolean,
  allowed: boolean,
  policy?: string,
  published = false,
) {
  return html`<fieldset data-public-settings ?disabled=${!isPublic} class="group/access grid min-w-0 gap-2">
    ${
      published
        ? html`<h3 class="text-sm font-medium">${t.settings.packageHeading}</h3>
            <input type="hidden" name="editPublicSettings" value="yes" />`
        : nothing
    }
    <label
      class="flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm sm:gap-3 sm:px-3 sm:py-2 has-[input:enabled:checked]:border-primary has-[input:enabled:checked]:bg-muted group-disabled/access:cursor-not-allowed group-disabled/access:bg-muted/30"
      data-package-permission
    >
      <input
        class="input shrink-0"
        type="checkbox"
        name="publicPackageAllowed"
        value="yes"
        ?checked=${allowed}
        aria-describedby="package-hint"
      />
      ${actionIcon('Package')}
      <span class="grid min-w-0 gap-0.5">
        <span class="text-balance font-medium group-disabled/access:text-muted-foreground"
          >${t.settings.packageAllowed}</span
        >
        <span id="package-hint" class="text-muted-foreground text-xs" aria-live="polite">
          <span class="group-disabled/access:hidden">${t.settings.packageHint}</span>
          <span class="hidden group-disabled/access:inline">${t.packageDisabled}</span>
        </span>
      </span>
    </label>
    ${
      policy === undefined
        ? nothing
        : html`<div class="border-t pt-2">${addOnPolicyField(locale, policy, t.addOnDisabled)}</div>`
    }
  </fieldset>`;
}
