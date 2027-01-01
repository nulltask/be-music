import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { PageText } from './text.ts';

export const INFORMATION_FIELDS = ['title', 'artist', 'genre'] as const;
export type InformationField = (typeof INFORMATION_FIELDS)[number];

/** The fields that name a track in its registration, filled by `valueOf`; a refused one is marked. */
export const informationFields = (
  t: PageText,
  valueOf: (name: InformationField) => string,
  refused: (name: InformationField) => boolean = () => false,
): TemplateResult[] =>
  INFORMATION_FIELDS.map(
    (name) =>
      html`<label class="grid gap-1 text-sm"
        >${t[name]}
        <input
          class="input"
          name=${name}
          maxlength="256"
          autocomplete="off"
          placeholder=${t.settings.placeholders[name]}
          value=${valueOf(name)}
          aria-invalid=${refused(name) ? 'true' : nothing}
        />
      </label>`,
  );
