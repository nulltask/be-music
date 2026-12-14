import type { PageContent } from '../template.ts';
import { html, nothing } from '@be-music/service-web-theme/server';
/** The Scoreboard's cards: detail lists, figure tiles, distributions, links elsewhere and the lamp legend. */
import { ExternalLink as ExternalLinkIcon } from 'lucide-static';
import type { ExternalLink } from '../external.ts';
import { lampStyle } from '../format.ts';
import type { JudgeTotals } from '../stats.ts';
import type { Distribution } from '../stats.ts';
import { HelpTip } from './help-tip.ts';
import { type Messages } from '../i18n/index.ts';
import { Icon } from './icon.ts';

export function Card(props: { title: string; description?: string; children: PageContent }) {
  return html`<section class="card gap-4" data-size="sm">
    <header>
      <h2>${props.title}</h2>
      ${props.description !== undefined ? html`<p>${props.description}</p>` : null}
    </header>
    <div class="space-y-4 px-4">${props.children}</div>
  </section>`;
}

/** A titled block of details: label / value rows. */
export function Details(props: { title: string; rows: Array<[PageContent, PageContent]> }) {
  return html`<section class="card gap-4" data-size="sm">
    <header><h2>${props.title}</h2></header>
    <dl class="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 px-4 text-sm">
      ${props.rows.map(
        ([label, value]) =>
          html`<dt class="text-muted-foreground">${label}</dt>
            <dd class="break-all">${value}</dd>`,
      )}
    </dl>
  </section>`;
}

/** A row of headline figures (label above, value below); six figures make two rows of three. */
export function Stats(props: { items: Array<[string, PageContent]> }) {
  return html`<dl
    class=${`grid grid-cols-2 gap-3 ${props.items.length % 3 === 0 ? 'sm:grid-cols-3' : 'sm:grid-cols-4'}`}
  >
    ${props.items.map(
      ([label, value]) =>
        html`<div class="card gap-1 px-4 py-3">
          <dt class="text-muted-foreground text-xs">${label}</dt>
          <dd class="text-xl font-semibold tabular-nums">${value}</dd>
        </div>`,
    )}
  </dl>`;
}

/** Shades for the DJ Rank bar, AAA darkest. */
const DJ_RANK_SHADES = ['#0f172a', '#334155', '#475569', '#64748b', '#94a3b8', '#cbd5e1', '#e2e8f0', '#f1f5f9'];

/**
 * A distribution as one stacked bar and a list of counts. Lamps take their lamp colours; DJ Ranks take grey shades.
 * Empty buckets stay out of the bar; the list keeps them (muted) when `showEmpty` is set, so every lamp or rank still
 * to get is there to see.
 */
export function DistributionCard<Key extends number | string>(
  props: {
    title: string;
    description: string;
    distribution: Distribution<Key>;
    kind: 'lamp' | 'dj-rank';
    showEmpty?: boolean;
  },
  messages: Messages,
) {
  const t = messages;
  const { total, buckets } = props.distribution;
  const shown = buckets
    .map((bucket, index) => ({
      ...bucket,
      label: props.kind === 'lamp' ? lampStyle(Number(bucket.key)).label : String(bucket.key),
      color: props.kind === 'lamp' ? lampStyle(Number(bucket.key)).color : (DJ_RANK_SHADES[index] ?? '#94a3b8'),
      meaning: props.kind === 'lamp' ? (t.lampMeanings[Number(bucket.key)] ?? t.lampMeanings.none) : undefined,
    }))
    .filter((bucket) => bucket.count > 0 || props.showEmpty === true);
  const filled = shown.filter((bucket) => bucket.count > 0);
  return html`<section class="card gap-4" data-size="sm">
    <header>
      <h2 class="inline-flex items-center gap-0.5">
        ${props.title}${HelpTip(
          {
            topic: props.kind === 'lamp' ? 'lamps' : 'scores',
            label: props.title,
            children: html`${props.kind === 'lamp' ? t.cards.lampsHelp : t.cards.djHelp}`,
          },
          messages,
        )}
      </h2>
      <p>${props.description}</p>
    </header>
    <div class="space-y-3 px-4">
      ${
        total === 0
          ? html`<p class="text-muted-foreground text-sm">${t.judgments.empty}</p>`
          : html`<div
                class="ring-foreground/10 flex h-3 overflow-hidden rounded-full ring-1"
                role="img"
                aria-label=${filled.map((bucket) => `${bucket.label}: ${bucket.count}`).join(', ') ?? nothing}
              >
                ${filled.map(
                  (bucket) =>
                    html`<span
                      title=${`${bucket.label}: ${bucket.count}`}
                      style=${`background:${bucket.color};width:${(bucket.count / total) * 100}%`}
                    ></span>`,
                )}
              </div>
              <ul class="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-6 gap-y-1 text-sm">
                ${shown.map(
                  (bucket) =>
                    html`<li
                      class=${`flex items-center justify-between gap-2 ${bucket.count === 0 ? 'text-muted-foreground/70' : ''}`}
                      title=${bucket.meaning ?? nothing}
                    >
                      <span class="inline-flex items-center gap-2"
                        ><span
                          class="ring-foreground/20 inline-block size-2.5 rounded-sm ring-1"
                          style=${`background:${bucket.color}`}
                        ></span
                        >${bucket.label}</span
                      ><span class="text-muted-foreground whitespace-nowrap tabular-nums"
                        >${bucket.count === 0 ? '–' : `${bucket.count} (${Math.round((bucket.count / total) * 100)}%)`}</span
                      >
                    </li>`,
                )}
              </ul>`
      }
    </div>
  </section>`;
}

/** Links to the same chart on other Internet Rankings and BMS Search, one set per file the chart is known by. */
export function Elsewhere(props: { links: ExternalLink[] }, messages: Messages) {
  const t = messages;
  if (props.links.length === 0) return null;
  const name = (link: ExternalLink) => (link.kind === 'search' ? t.cards.search(link.name) : link.name);
  // One row per file: an MD5-keyed link joins the SHA-256 of its file when that is known.
  const fileOf = (link: ExternalLink) => link.file ?? link.hash ?? '';
  const files = [...new Set(props.links.map(fileOf))];
  return html`<section class="card gap-4" data-size="sm">
    <header>
      <h2>${t.cards.elsewhere}</h2>
      <p>${t.cards.elsewhereLead}</p>
    </header>
    <div class="space-y-3 px-4">
      ${files.map(
        (hash) =>
          html`<div class="flex flex-wrap items-center gap-2">
            ${
              files.length > 1 && hash !== ''
                ? html`<span class="text-muted-foreground font-mono text-xs">${t.cards.file(hash.slice(0, 8))}</span>`
                : null
            }${props.links
              .filter((link) => fileOf(link) === hash)
              .map(
                (link) =>
                  html`<a
                    class="btn"
                    data-size="sm"
                    data-variant="outline"
                    href=${link.url ?? nothing}
                    rel="noopener noreferrer"
                    target="_blank"
                    aria-label=${t.cards.opensAnotherSite(name(link)) ?? nothing}
                    >${name(link)}${Icon({ svg: ExternalLinkIcon, class: 'text-muted-foreground [&>svg]:size-3.5' })}</a
                  >`,
              )}
          </div>`,
      )}
    </div>
  </section>`;
}

/** One place the Registry publishes the chart or the course: its page, its name and who publishes it. */
export interface RegistryLink {
  url: string;
  title: string;
  publisher: string;
}

/**
 * Where Be-Music Registry publishes the chart or the course (ADR 0055): first among the places to get it, since the
 * Registry's own players and downloads are one click away. Nothing when the Registry publishes it nowhere or did not
 * answer.
 */
export function RegistryCard(props: { links: RegistryLink[]; lead: string }, messages: Messages) {
  const t = messages;
  if (props.links.length === 0) return null;
  return html`<section class="card gap-4" data-size="sm" data-registry>
    <header>
      <h2>${t.cards.registry}</h2>
      <p>${props.lead}</p>
    </header>
    <ul class="space-y-2 px-4">
      ${props.links.map(
        (link) =>
          html`<li class="flex flex-wrap items-baseline gap-x-2">
            <a class="font-medium underline underline-offset-4" href=${link.url}>${link.title}</a>
            <span class="text-muted-foreground text-sm">${t.cards.byPublisher(link.publisher)}</span>
          </li>`,
      )}
    </ul>
  </section>`;
}

const JUDGE_ROWS: Array<{ key: keyof JudgeTotals; label: string; name: string; color: string }> = [
  { key: 'pgreat', label: 'PG', name: 'PGREAT', color: '#38bdf8' },
  { key: 'great', label: 'GR', name: 'GREAT', color: '#facc15' },
  { key: 'good', label: 'GD', name: 'GOOD', color: '#4ade80' },
  { key: 'bad', label: 'BD', name: 'BAD', color: '#c084fc' },
  { key: 'poor', label: 'PR', name: 'POOR', color: '#f87171' },
  { key: 'emptyPoor', label: 'EPR', name: 'empty POOR', color: '#94a3b8' },
];

/**
 * How a player's notes were judged, summed over every play under the display ruleset: one stacked bar and the count
 * of each judgment. Empty POORs are presses, not notes, so they are listed but stay out of the bar's share.
 */
export function JudgeTotalsCard(props: { judges: JudgeTotals; ruleset: string }, messages: Messages) {
  const t = messages;
  const name = (row: (typeof JUDGE_ROWS)[number]) => (row.key === 'emptyPoor' ? t.judgments.emptyPoor : row.name);
  const notes = JUDGE_ROWS.filter((row) => row.key !== 'emptyPoor').reduce(
    (sum, row) => sum + props.judges[row.key],
    0,
  );
  return html`<section class="card gap-4" data-size="sm">
    <header>
      <h2 class="inline-flex items-center gap-0.5">
        ${t.judgments.title}${HelpTip(
          { topic: 'judgments', label: t.judgments.title, children: html`${t.judgments.help}` },
          messages,
        )}
      </h2>
      <p>${t.judgments.lead(props.ruleset)}</p>
    </header>
    <div class="space-y-3 px-4">
      ${
        notes === 0
          ? html`<p class="text-muted-foreground text-sm">${t.judgments.empty}</p>`
          : html`<div
              class="ring-foreground/10 flex h-3 overflow-hidden rounded-full ring-1"
              role="img"
              aria-label=${JUDGE_ROWS.map((row) => `${name(row)}: ${props.judges[row.key]}`).join(', ') ?? nothing}
            >
              ${JUDGE_ROWS.filter((row) => row.key !== 'emptyPoor' && props.judges[row.key] > 0).map(
                (row) =>
                  html`<span
                    title=${`${name(row)}: ${props.judges[row.key]}`}
                    style=${`background:${row.color};width:${(props.judges[row.key] / notes) * 100}%`}
                  ></span>`,
              )}
            </div>`
      }
      <dl class="grid grid-cols-3 gap-x-6 gap-y-1 text-sm sm:grid-cols-6">
        ${JUDGE_ROWS.map(
          (row) =>
            html`<div class="flex items-center justify-between gap-2 sm:block" title=${name(row) ?? nothing}>
              <dt class="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
                <span
                  class="ring-foreground/20 inline-block size-2 rounded-full ring-1"
                  style=${`background:${row.color}`}
                ></span
                >${row.label}
              </dt>
              <dd class="font-semibold tabular-nums">${props.judges[row.key].toLocaleString('en-US')}</dd>
            </div>`,
        )}
      </dl>
    </div>
  </section>`;
}
