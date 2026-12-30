import { html } from '@be-music/service-web-theme/server';
import type { ReplayStats } from '../replay-stats.ts';
import type { Messages } from './i18n/index.ts';
import { Card } from './components/cards.ts';
import { HelpTip } from './components/help-tip.ts';
import { RULESET_LABELS } from './format.ts';

export function ReplayStatCells(r: ReplayStats) {
  return html`<td class="p-2">${r.players}</td>
    <td class="p-2">${r.plays}</td>
    <td class="p-2" title=${r.clears + ' / ' + r.plays}>${((100 * r.clears) / r.plays).toFixed(1)}%</td>
    <td class="p-2 whitespace-nowrap">${r.fast} / ${r.slow}</td>`;
}

export function ReplayStatsCard(rows: ReplayStats[], messages: Messages) {
  const t = messages.insights;
  const max = Math.max(1, ...rows.flatMap((row) => row.failures));
  return Card({
    title: html`<span class="inline-flex items-center gap-0.5"
      >${t.title}${HelpTip({ topic: 'rules', label: t.title, children: t.eligibility }, messages)}</span
    >`,
    description: t.lead,
    children:
      rows.length === 0
        ? html`<p>${t.empty}</p>`
        : html`
            <div class="overflow-x-auto">
              <table class="w-full text-sm tabular-nums">
                <thead>
                  <tr>
                    ${[t.rules, t.players, t.plays, t.clear, t.timing].map((label) => html`<th class="p-2 text-start whitespace-nowrap">${label}</th>`)}
                  </tr>
                </thead>
                <tbody>
                  ${rows.map(
                    (r) =>
                      html`<tr class="border-t">
                        <th class="p-2 text-start">${RULESET_LABELS[r.ruleset]}</th>
                        ${ReplayStatCells(r)}
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>
            <h3 class="flex items-center gap-0.5 font-medium">
              ${t.failure}${HelpTip({ topic: 'gauges', label: t.failure, children: t.span }, messages)}
            </h3>
            <p class="text-muted-foreground text-sm">${t.failureLead}</p>
            ${rows.map(
              (r) =>
                html`<div class="space-y-1 text-xs">
                  <strong>${RULESET_LABELS[r.ruleset]}</strong>
                  <ol class="flex items-end gap-1">
                    ${r.failures.map(
                      (n, i) =>
                        html`<li
                          class="flex-1 text-center tabular-nums"
                          title=${i * 10 + '–' + (i + 1) * 10 + '% · ' + n}
                        >
                          ${n}
                          <div
                            class="bg-primary rounded-sm"
                            style=${'height:' + Math.round((n / max) * 48) + 'px'}
                          ></div>
                          <span class="text-muted-foreground">${(i + 1) * 10}%</span>
                        </li>`,
                    )}
                  </ol>
                </div>`,
            )}
          `,
  });
}
