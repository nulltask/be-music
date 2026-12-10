import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';

type RowContent = string | number | TemplateResult | typeof nothing | null | undefined;

/** A card of compact rows with independent space for the title and actions. */
export function compactList(
  label: string,
  rows: readonly TemplateResult[],
  options: { id?: string; charts?: boolean } = {},
): TemplateResult {
  return html`<ol
    class="card divide-border min-w-0 gap-0 divide-y py-0"
    id=${options.id ?? nothing}
    ?data-chart-list=${options.charts === true}
    aria-label=${label}
    data-compact-list
  >
    ${rows}
  </ol>`;
}

export function compactRow(input: {
  title: RowContent;
  titleHint?: string;
  details?: readonly RowContent[];
  end?: RowContent;
  extra?: RowContent;
}): TemplateResult {
  const details = input.details?.filter((detail) => detail != null && detail !== '' && detail !== nothing) ?? [];
  return html`<li class="hover:bg-muted/50 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5">
    <div class="min-w-0">
      <div class="truncate text-sm leading-5 font-medium" title=${input.titleHint ?? nothing}>${input.title}</div>
      ${
        details.length === 0
          ? nothing
          : html`<div class="text-muted-foreground flex min-w-0 items-center gap-x-1.5 text-xs leading-5">
              ${details.map(
                (detail, index) =>
                  html`${index === 0 ? nothing : html`<span class="shrink-0" aria-hidden="true">·</span>`}<span
                      class="min-w-0 truncate"
                      title=${typeof detail === 'string' ? detail : nothing}
                      >${detail}</span
                    >`,
              )}
            </div>`
      }
    </div>
    ${input.end == null || input.end === nothing ? nothing : html`<div class="flex items-center gap-x-2 text-end text-xs">${input.end}</div>`}
    ${input.extra == null || input.extra === nothing ? nothing : html`<div class="col-span-full mt-1 min-w-0 text-xs">${input.extra}</div>`}
  </li>`;
}
