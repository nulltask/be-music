import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { UpdateChanges } from '../drafts/update-files.ts';
import { actionIcon } from './action-icon.ts';
import { replaceFilesButton } from './file-problems.ts';
import { updateText } from './update-text.ts';
import { WAITING_RING_CLASS } from './waiting-status.ts';

/** How many names a list shows before it folds the rest. */
const NAMES_SHOWN = 5;

/** Items one per line: the first few, and the rest folded away. */
function foldedList(locale: Locale, items: readonly TemplateResult[]): TemplateResult {
  const rest = items.slice(NAMES_SHOWN);
  const list = (shown: readonly TemplateResult[]) =>
    html`<ul class="grid gap-1 wrap-anywhere">
      ${shown.map((item) => html`<li>${item}</li>`)}
    </ul>`;
  return html`${list(items.slice(0, NAMES_SHOWN))}
  ${
    rest.length === 0
      ? nothing
      : html`<details>
          <summary class="cursor-pointer">${updateText(locale).more(rest.length)}</summary>
          <div class="mt-1 max-h-64 overflow-y-auto">${list(rest)}</div>
        </details>`
  }`;
}

/** The charts the update takes off the track, which its author may not have meant to. */
export function changesNote(locale: Locale, changes: UpdateChanges): TemplateResult | typeof nothing {
  const { removedCharts, revision } = changes;
  if (removedCharts.length === 0) return nothing;
  const t = updateText(locale);
  return html`<div class="bg-muted/50 mt-3 grid gap-2 rounded-md border p-3 text-sm" role="note" data-removed-charts>
    <p class="flex items-start gap-2 font-medium">
      <span class="shrink-0 text-amber-700 dark:text-amber-400">${actionIcon('TriangleAlert')}</span
      >${t.fewer(removedCharts.length, revision)}
    </p>
    <p>${t.fewerLead}</p>
    ${foldedList(
      locale,
      removedCharts.map(
        ({ path, title }) =>
          html`${title === undefined ? nothing : html`${title} `}<code class="text-muted-foreground">${path}</code>`,
      ),
    )}
  </div>`;
}

function changeRow(locale: Locale, label: string, paths: readonly string[]) {
  const t = updateText(locale);
  return html`<dt class="text-muted-foreground">${label}</dt>
    <dd class="grid gap-1">
      <p class="tabular-nums">${t.files(paths.length)}</p>
      ${
        paths.length === 0
          ? nothing
          : foldedList(
              locale,
              paths.map((path) => html`<code>${path}</code>`),
            )
      }
    </dd>`;
}

/** A button that shows it is working once its form is sent. */
const submitButton = (label: string, busy: string, icon: 'Check' | 'RefreshCw', primary: boolean) =>
  html`<button class="btn group/submit" data-variant=${primary ? nothing : 'outline'} type="submit">
    <span class="inline-flex items-center gap-2 group-aria-busy/submit:hidden">${actionIcon(icon)} ${label}</span>
    <span class="hidden items-center gap-2 group-aria-busy/submit:inline-flex"
      ><span class=${WAITING_RING_CLASS} aria-hidden="true"></span>${busy}</span
    >
  </button>`;

/** What an update changes in the files of the published revision, and how it goes on from there. */
export function updateFilesSection(
  locale: Locale,
  input: { draftId: string; generation: number; changes: UpdateChanges; check: boolean; replace: boolean },
): TemplateResult {
  const t = updateText(locale);
  const { draftId, generation, changes, check, replace } = input;
  const { added, replaced, removed, charts, kept, revision } = changes;
  const changed = added.length + replaced.length + removed.length > 0;
  return html`<section class="card" data-size="sm" aria-labelledby="changes-heading" id="changes" data-update-changes>
    <header><h2 id="changes-heading">${t.heading}</h2></header>
    <section class="grid grid-cols-1 gap-3 text-sm">
      ${
        changed
          ? html`<p>${t.lead(revision)}</p>
              ${changesNote(locale, changes)}
              <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
                <dt class="text-muted-foreground">${t.charts}</dt>
                <dd class="tabular-nums">${charts.before} → ${charts.after}</dd>
                ${changeRow(locale, t.replaced, replaced)} ${changeRow(locale, t.added, added)}
                ${changeRow(locale, t.removed, removed)}
                <dt class="text-muted-foreground">${t.kept}</dt>
                <dd class="tabular-nums">${t.files(kept)}</dd>
              </dl>`
          : html`<p>${t.unchanged(revision, kept)}</p>`
      }
      ${
        check || replace
          ? html`<div class="flex flex-wrap gap-2">
              ${replace ? replaceFilesButton(locale, 'outline') : nothing}
              ${
                check
                  ? html`<form method="post" action=${`/drafts/${draftId}/commit`}>
                      <input type="hidden" name="generation" value=${String(generation)} />
                      ${submitButton(t.check, t.checking, 'Check', changed)}
                    </form>`
                  : nothing
              }
            </div>`
          : nothing
      }
    </section>
  </section>`;
}

/** The offer to start an update that has no files from those of the published revision. */
export const carryForm = (locale: Locale, draftId: string, revision: number): TemplateResult => {
  const t = updateText(locale);
  return html`<form
    class="grid justify-items-start gap-2 text-sm"
    method="post"
    action=${`/drafts/${draftId}/files/carry`}
  >
    <p>${t.carryLead(revision)}</p>
    ${submitButton(t.carry(revision), t.carrying, 'RefreshCw', true)}
  </form>`;
};
