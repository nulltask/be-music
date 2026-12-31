import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';

type RowContent = string | number | TemplateResult | typeof nothing | null | undefined;

/**
 * A card of compact rows with independent space for the title and actions. The card lets its content overflow, so a
 * tooltip on a row at its edge shows whole; the first and last rows keep its rounded corners for their hover colour.
 */
export function compactList(
  label: string,
  rows: readonly TemplateResult[],
  options: { id?: string; charts?: boolean } = {},
): TemplateResult {
  return html`<ol
    class="card divide-border min-w-0 gap-0 divide-y overflow-visible py-0 *:first:rounded-t-xl *:last:rounded-b-xl"
    id=${options.id ?? nothing}
    ?data-chart-list=${options.charts === true}
    aria-label=${label}
    data-compact-list
  >
    ${rows}
  </ol>`;
}

/** A row title led by its place in an ordered list (`3. Title`), as every numbered list shows it. */
export function numberedTitle(position: number, title: RowContent): TemplateResult {
  return html`<span class="me-1 tabular-nums">${position}.</span>${title}`;
}

/**
 * Interactive elements in a linked row sit above the row's link, so a button, a form or another link keeps its own
 * action while the rest of the row opens the detail.
 */
const ABOVE_ROW_LINK =
  '[&_:is(a,button,input,select,textarea,label,summary):not([data-row-link])]:relative [&_:is(a,button,input,select,textarea,label,summary):not([data-row-link])]:z-10';

/**
 * One row. With `href`, the whole row opens that detail: the title becomes a link stretched over the row, and the
 * row's other controls stay above it (a link inside a link is not valid HTML).
 */
export function compactRow(input: {
  title: RowContent;
  avatar?: TemplateResult;
  /** The row's detail page. */
  href?: string;
  titleHint?: string;
  /** The title limits its own lines instead of being cut to one. */
  wrapTitle?: boolean;
  details?: readonly RowContent[];
  metadata?: TemplateResult;
  end?: RowContent;
  /** On a phone, `end` takes a line of its own under the title. */
  wrapEnd?: boolean;
  extra?: RowContent;
}): TemplateResult {
  const details = input.details?.filter((detail) => detail != null && detail !== '' && detail !== nothing) ?? [];
  const title =
    input.href === undefined
      ? input.title
      : html`<a class="outline-none after:absolute after:inset-0 after:content-['']" data-row-link href=${input.href}
          >${input.title}</a
        >`;
  const rowClass =
    input.href === undefined
      ? 'hover:bg-muted/50 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5'
      : `hover:bg-muted/50 relative grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5 has-[[data-row-link]:focus-visible]:ring-3 has-[[data-row-link]:focus-visible]:ring-ring/50 has-[[data-row-link]:focus-visible]:ring-inset ${ABOVE_ROW_LINK}`;
  return html`<li class=${rowClass}>
    <div class=${input.avatar ? 'grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3' : 'min-w-0'}>
      ${input.avatar ? html`<span class="row-span-2 inline-flex">${input.avatar}</span>` : nothing}
      <div
        class=${`${input.wrapTitle ? '' : 'truncate '}text-sm leading-5 font-medium`}
        title=${input.titleHint ?? nothing}
      >
        ${title}
      </div>
      ${
        details.length === 0
          ? nothing
          : // One line cut at its end, so the details first in a row stay whole on a narrow screen.
            html`<div class="text-muted-foreground truncate text-xs leading-5" data-row-details>
              ${details.map(
                (detail, index) =>
                  html`${index === 0 ? nothing : html`<span class="mx-1.5" aria-hidden="true">·</span>`}<span
                      title=${typeof detail === 'string' ? detail : nothing}
                      >${detail}</span
                    >`,
              )}
            </div>`
      }
      ${input.metadata ?? nothing}
    </div>
    ${input.end == null || input.end === nothing ? nothing : html`<div class=${`${input.wrapEnd ? 'max-sm:col-span-full max-sm:mt-1.5 ' : ''}flex items-center gap-x-2 text-end text-xs`}>${input.end}</div>`}
    ${input.extra == null || input.extra === nothing ? nothing : html`<div class="col-span-full mt-1 min-w-0 text-xs">${input.extra}</div>`}
  </li>`;
}
