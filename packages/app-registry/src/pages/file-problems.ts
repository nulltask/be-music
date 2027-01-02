import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { DraftState } from '../db/schema.ts';
import { onlyMissesSounds, type ScanChart, type ScanIssue, type ScanReport } from '../scan/analyze.ts';
import { actionIcon } from './action-icon.ts';
import { dialogOpener } from './create-registration-dialog.ts';
import { IN_PLACE_SWAP, IN_PLACE_TARGET } from './in-place.ts';
import { fileText, type FileText } from './file-text.ts';
import { pageText } from './text.ts';

/**
 * What the scan found that keeps charts from being delivered (docs/registry-spec.md section 5.2): `blocked` when the
 * draft cannot go on until its files change or its author accepts the missing sounds, `partial` when only some charts
 * are left out of the release, `accepted` when the author has the charts that miss sounds delivered too.
 */
export interface FileProblems {
  kind: 'blocked' | 'partial' | 'accepted';
  /** The errors with a message of their own; charts without all of their sounds are in `silent`. */
  errors: ScanIssue[];
  /** The charts some of whose sounds are missing, which a release leaves out unless the author accepts that. */
  silent: ScanChart[];
  charts: number;
  /** Whether the author can go on by accepting the missing sounds. */
  acceptable: boolean;
}

/** The states whose files wait for the author: uploaded, scanned, and held by no job. */
const PROBLEM_STATES: ReadonlySet<DraftState> = new Set(['NEEDS_FIX', 'SCANNED', 'READY', 'FAILED', 'CANCELLED']);

/**
 * The problems of a draft's files for its page, or `undefined` without any. They come from the charts as well as from
 * the errors, so a draft scanned before the scan refused one without a playable chart is stopped here too.
 */
export function fileProblems(state: DraftState, report: ScanReport | null, accepted = false): FileProblems | undefined {
  if (report === null || !PROBLEM_STATES.has(state)) return undefined;
  const failures = report.issues.filter((issue) => issue.severity === 'error');
  const errors = failures.filter((issue) => issue.code !== 'no-playable-charts');
  const silent = report.charts.filter((chart) => !chart.resolutionComplete);
  const charts = report.charts.length;
  const acceptable = onlyMissesSounds(report);
  if (accepted && acceptable) return { kind: 'accepted', errors, silent, charts, acceptable: false };
  const blocked = failures.length > 0 || (charts > 0 && silent.length === charts);
  if (!blocked && silent.length === 0) return undefined;
  return { kind: blocked ? 'blocked' : 'partial', errors, silent, charts, acceptable };
}

/** How many names, and how many charts, a list shows before it folds the rest. */
const NAMES_SHOWN = 5;
const CHARTS_SHOWN = 3;

const names = (paths: readonly string[]) =>
  paths.map((path, index) => html`${index === 0 ? '' : ', '}<code>${path}</code>`);

/** The names of missing files: the first few, and the rest folded away. */
export function missingNames(locale: Locale, paths: readonly string[]): TemplateResult {
  const t = fileText(locale);
  const rest = paths.slice(NAMES_SHOWN);
  return html`<div class="grid gap-1 wrap-anywhere">
    <p>${t.missing} ${names(paths.slice(0, NAMES_SHOWN))}</p>
    ${
      rest.length === 0
        ? nothing
        : html`<details>
            <summary class="cursor-pointer">${t.moreFiles(rest.length)}</summary>
            <p>${names(rest)}</p>
          </details>`
    }
  </div>`;
}

function silentCharts(locale: Locale, charts: readonly ScanChart[]): TemplateResult {
  const list = (shown: readonly ScanChart[]) =>
    html`<ul class="grid gap-2">
      ${shown.map(
        (chart) =>
          html`<li class="grid gap-0.5 wrap-anywhere">
            <p>
              <span class="font-medium">${chart.title}${chart.subtitle === undefined ? '' : ` ${chart.subtitle}`}</span>
              <code class="text-muted-foreground">${chart.path}</code>
            </p>
            ${missingNames(locale, chart.missingAudio)}
          </li>`,
      )}
    </ul>`;
  const rest = charts.slice(CHARTS_SHOWN);
  return html`${list(charts.slice(0, CHARTS_SHOWN))}
  ${
    rest.length === 0
      ? nothing
      : html`<details>
          <summary class="cursor-pointer">${fileText(locale).moreCharts(rest.length)}</summary>
          <div class="mt-2">${list(rest)}</div>
        </details>`
  }`;
}

const heading = (t: FileText, { kind, errors, silent, charts }: FileProblems) =>
  kind === 'accepted'
    ? t.accepted(silent.length)
    : kind === 'partial'
      ? t.partial(silent.length, charts)
      : errors.length === 0
        ? t.noSound
        : t.fix;

export const FILES_DIALOG_ID = 'files-dialog';

/** The button that opens the dialog the draft page adds or replaces files in. */
export const replaceFilesButton = (locale: Locale, variant?: 'outline') =>
  dialogOpener(FILES_DIALOG_ID, {
    icon: 'Upload',
    label: fileText(locale).replace,
    ...(variant === undefined ? {} : { variant }),
  });

const ACCEPT_FORM_ID = 'accept-missing-sounds';

/** The form that accepts the missing sounds. Its button can be anywhere on the page (`acceptButton`). */
const acceptForm = (draft: { id: string; generation: number }) => {
  const action = `/drafts/${draft.id}/accept-missing-sounds`;
  return html`<form
    id=${ACCEPT_FORM_ID}
    hidden
    method="post"
    action=${action}
    hx-post=${action}
    hx-target=${IN_PLACE_TARGET}
    hx-select=${IN_PLACE_TARGET}
    hx-swap=${IN_PLACE_SWAP}
  >
    <input type="hidden" name="generation" value=${String(draft.generation)} />
  </form>`;
};

const acceptButton = (t: FileText) =>
  html`<button class="btn" data-variant="outline" type="submit" form=${ACCEPT_FORM_ID}>${t.accept}</button>`;

/** What is wrong with the files, which ones, and the buttons that go on from it. */
function problemBody(locale: Locale, problems: FileProblems): TemplateResult {
  const t = fileText(locale);
  const { kind, errors, silent, acceptable } = problems;
  return html`${
      errors.length === 0
        ? nothing
        : html`<ul class="grid gap-2 wrap-anywhere">
            ${errors.map(
              (issue) =>
                html`<li>
                  ${pageText(locale).issueCodes[issue.code]} ${issue.path ? html`<code>${issue.path}</code>` : nothing}
                  ${issue.code === 'no-charts' ? html`<p class="text-muted-foreground">${t.noChartsHint}</p>` : nothing}
                </li>`,
            )}
          </ul>`
    }
    ${kind === 'partial' ? html`<p>${t.partialLead}</p>` : kind === 'accepted' ? html`<p>${t.acceptedLead}</p>` : nothing}
    ${errors.length > 0 && silent.length > 0 ? html`<p class="font-medium">${t.silent}</p>` : nothing}
    ${silent.length === 0 ? nothing : silentCharts(locale, silent)}
    ${kind === 'blocked' && silent.length > 0 ? html`<p class="text-muted-foreground">${t.addOnly}</p>` : nothing}
    ${acceptable ? html`<p class="text-muted-foreground">${t.acceptLead}</p>` : nothing}
    <div class="flex flex-wrap gap-2">
      ${replaceFilesButton(locale, kind === 'blocked' ? undefined : 'outline')}
      ${acceptable ? acceptButton(t) : nothing}
    </div>`;
}

const headingLine = (t: FileText, problems: FileProblems) =>
  html`<span class="flex items-start gap-2"
    ><span
      class=${problems.kind === 'blocked' ? 'text-destructive shrink-0' : 'shrink-0 text-amber-700 dark:text-amber-400'}
      >${actionIcon('TriangleAlert')}</span
    >${heading(t, problems)}</span
  >`;

/** The problems at the top of the draft page, before its progress: what the author does next. */
export const fileProblemSection = (
  locale: Locale,
  problems: FileProblems,
  draft: { id: string; generation: number },
): TemplateResult =>
  html`<section
    class="card"
    data-size="sm"
    aria-labelledby="file-problems-heading"
    id="file-problems"
    data-file-problems=${problems.kind}
  >
    <header><h2 id="file-problems-heading">${headingLine(fileText(locale), problems)}</h2></header>
    <section class="grid grid-cols-1 gap-3 text-sm">${problemBody(locale, problems)}</section>
    ${problems.acceptable ? acceptForm(draft) : nothing}
  </section>`;

/** The charts a release will leave out, or deliver without some sounds, in the registration before it is sent. */
export const fileProblemNote = (locale: Locale, problems: FileProblems): TemplateResult =>
  html`<div class="bg-muted/50 mt-3 grid gap-2 rounded-md border p-3 text-sm" role="note" data-excluded-note>
    <p class="font-medium">${headingLine(fileText(locale), problems)}</p>
    ${problemBody(locale, problems)}
  </div>`;

/** The same in one line, beside the button that sends the registration. */
export const fileProblemLine = (locale: Locale, problems: FileProblems): TemplateResult =>
  html`<p class="text-foreground">${headingLine(fileText(locale), problems)}</p>`;

/** The charts a published Release left out. */
export function excludedCharts(
  locale: Locale,
  excluded: readonly { path: string }[],
  report: ScanReport | null,
): TemplateResult | typeof nothing {
  if (excluded.length === 0) return nothing;
  const t = fileText(locale);
  return html`<div class="grid gap-2 text-sm" data-excluded-charts>
    <p class="flex items-start gap-2 font-medium">
      <span class="shrink-0 text-amber-700 dark:text-amber-400">${actionIcon('TriangleAlert')}</span>${t.excluded}
    </p>
    <p class="text-muted-foreground">${t.excludedLead}</p>
    <ul class="grid gap-1 wrap-anywhere">
      ${excluded.map(({ path }) => {
        const chart = report?.charts.find((other) => other.path === path);
        return html`<li>${chart === undefined ? nothing : html`${chart.title} `}<code>${path}</code></li>`;
      })}
    </ul>
  </div>`;
}
