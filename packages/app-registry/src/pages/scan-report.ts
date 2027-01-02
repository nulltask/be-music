import { chartIdentifiers } from './chart-identifiers.ts';
import { html, nothing } from '@be-music/service-web-theme/server';
import type { Locale } from '@be-music/service-web-theme';
import type { ScanChart, ScanIssue, ScanReport } from '../scan/analyze.ts';
import type { SameWork } from '../scoreboard/chartsets.ts';
import { missingNames } from './file-problems.ts';
import { pageText, type PageText } from './text.ts';
import { actionIcon } from './action-icon.ts';
import { scoreboardChartURL, scoreboardChartsetURL } from '../http/scoreboard-origin.ts';
import { chartsInOrder, modeKeys } from '../browse/chart-summary.ts';

/** A play mode as its key count (`7` → `7KEY`, `9-pms` → `9KEY`, `generic-6` → `6KEY`); a mode without one stays. */
export function keysLabel(mode: string): string {
  const keys = modeKeys(mode);
  return keys === undefined ? mode : `${keys}KEY`;
}

const formatBPM = (bpm: number) => String(Math.round(bpm * 100) / 100);

/** A chart's tempo: one number, or its slowest and fastest. */
export function bpmLabel(chart: Pick<ScanChart, 'bpm' | 'stats'>): string {
  const { stats } = chart;
  if (stats === undefined || stats.bpmMin === stats.bpmMax) return formatBPM(stats?.bpmMin ?? chart.bpm);
  return `${formatBPM(stats.bpmMin)}–${formatBPM(stats.bpmMax)}`;
}

/** Seconds as `m:ss`. */
export function lengthLabel(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * The work the Scoreboard files the charts under, and the Registry's tracks of the same work (docs/registry-spec.md
 * section 5.2): for the author to compare, never to join them to another track. Only an unpublished registration is
 * asked to check for a duplicate; without other tracks, the work's name stands alone.
 */
function sameWorkNote(t: PageText, work: SameWork, scoreboardOrigin: string | undefined, published: boolean) {
  const name =
    scoreboardOrigin === undefined
      ? work.chartset.title
      : html`<a
          class="underline underline-offset-4"
          target="_blank"
          rel="noopener noreferrer"
          href=${scoreboardChartsetURL(scoreboardOrigin, work.chartset.id)}
          >${work.chartset.title}&nbsp;<span class="inline-flex align-middle">${actionIcon('ExternalLink')}</span></a
        >`;
  const [before, after] = t.sameWork.filed;
  const filed = html`<p>${before}${name}${after}</p>`;
  if (work.tracks.length === 0) return html`<div class="text-sm wrap-anywhere" data-same-work>${filed}</div>`;
  return html`<div class="grid gap-2 text-sm wrap-anywhere" data-same-work>
    <h3 class="font-medium">${t.sameWork.heading}</h3>
    ${filed}
    <p class="text-muted-foreground">${published ? t.sameWork.others : t.sameWork.check}</p>
    <ul class="divide-y rounded-xl border px-4" aria-label=${t.sameWork.heading}>
      ${work.tracks.map(
        (track) =>
          html`<li class="grid min-w-0 gap-1 py-3">
            <a class="font-medium underline underline-offset-4" href=${track.href}>${track.title}</a>
            <span class="text-muted-foreground text-xs">${track.artist} · ${track.publisher}</span>
          </li>`,
      )}
    </ul>
  </div>`;
}

export function reportBody(
  locale: Locale,
  report: ScanReport,
  scoreboardOrigin: string | undefined,
  work: SameWork | undefined,
  published: boolean,
  missingSoundsAccepted = false,
) {
  const t = pageText(locale);
  const { files, charts, warnings } = report.summary;
  // The author has the charts that miss sounds delivered, so there are charts to distribute.
  const issues = missingSoundsAccepted
    ? report.issues.filter(({ code }) => code !== 'no-playable-charts')
    : report.issues;
  const errors = issues.filter(({ severity }) => severity === 'error').length;
  const missing = (issue: ScanIssue) => {
    const chart = report.charts.find(({ path }) => path === issue.path);
    if (chart === undefined) return nothing;
    if (issue.code === 'missing-audio') return missingNames(locale, chart.missingAudio);
    return issue.code === 'missing-image' ? missingNames(locale, chart.missingImages) : nothing;
  };
  return html`<p class="flex items-center gap-2 text-sm font-medium">
      <span
        class=${errors ? 'text-destructive' : warnings ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}
        >${actionIcon(errors || warnings ? 'TriangleAlert' : 'Check')}</span
      >
      ${errors ? t.scanError : warnings ? t.scanWarning : t.scanDone}
    </p>
    <ul class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm tabular-nums sm:flex sm:flex-wrap">
      ${t.scanCounts(files, charts, errors, warnings).map((count) => html`<li>${count}</li>`)}
    </ul>
    ${
      issues.length === 0
        ? nothing
        : html`<ul class="grid gap-2 text-sm wrap-anywhere">
            ${issues.map(
              (issue) =>
                html`<li data-severity=${issue.severity}>
                  <strong
                    class=${issue.severity === 'error' ? 'text-destructive' : 'text-amber-700 dark:text-amber-400'}
                    >${t.severity[issue.severity]}</strong
                  >
                  ${missingSoundsAccepted && issue.code === 'missing-audio' ? t.missingAudioAccepted : t.issueCodes[issue.code]}
                  ${issue.path ? html`<code>${issue.path}</code>` : nothing} ${missing(issue)}
                  <details class="text-muted-foreground text-xs">
                    <summary class="cursor-pointer">${t.publish.technical}</summary>
                    ${issue.message}
                  </details>
                </li>`,
            )}
          </ul>`
    }
    ${
      report.charts.length === 0
        ? nothing
        : html`<h3 class="font-medium">${t.charts}</h3>
            <ul data-chart-list class="divide-y rounded-xl border px-4 text-sm" aria-label=${t.charts}>
              ${chartsInOrder(report.charts, ({ path }) => path).map(
                (chart) =>
                  html`<li class="grid min-w-0 grid-cols-1 gap-1 py-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="min-w-0 wrap-anywhere font-medium">
                        ${chart.title || chart.path}
                        <span class="text-muted-foreground font-normal">${chart.subtitle}</span>
                      </div>
                      <div class="flex flex-wrap items-center gap-2 text-xs">
                        <span class="badge" data-variant="secondary" title=${keysLabel(chart.mode)}
                          >${keysLabel(chart.mode)}</span
                        >
                        ${chart.level === undefined ? nothing : html`<span class="badge" data-variant="outline">Lv. ${chart.level}</span>`}
                        <span>${bpmLabel(chart)} BPM</span>
                        <span>${chart.stats === undefined ? '—' : chart.stats.notes} NOTES</span>
                        <span>${chart.stats === undefined ? '—' : lengthLabel(chart.stats.durationSeconds)}</span>
                      </div>
                    </div>
                    <div class="flex flex-wrap items-start gap-x-3 text-muted-foreground text-xs">
                      <details class="min-w-0">
                        <summary class="cursor-pointer">${t.publish.technical}</summary>
                        <div><code class="break-all">${chart.path}</code></div>
                        ${chartIdentifiers(chart)}
                      </details>
                      ${scoreboardOrigin === undefined ? nothing : html`<a class="inline-flex items-center gap-1 underline underline-offset-4" href=${scoreboardChartURL(scoreboardOrigin, chart.chartFingerprint)} target="_blank" rel="noopener noreferrer">${t.scoreboard} ${actionIcon('ExternalLink')}</a>`}
                    </div>
                  </li>`,
              )}
            </ul>`
    }
    ${work === undefined ? nothing : sameWorkNote(t, work, scoreboardOrigin, published)}`;
}
