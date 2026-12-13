import { html, renderHTML } from '@be-music/service-web-theme/server';
import { openDatabase } from '../db/client.ts';
import { loadReplayStats } from '../replay-stats.ts';
import { chartHref, TableCard } from './components/basics.ts';
import { Layout, PageHeader } from './layout.ts';
import { displayRuleset, meta, notFound, pageMessages, withQuery, PAGE_CACHE, type PageContext } from './page.ts';
import { RULESET_LABELS } from './format.ts';

export async function creatorPage(c: PageContext<'/creators/:kind/:id'>) {
  const { kind, id } = c.req.param();
  const page = Number(c.req.query('page') ?? 1);
  if ((kind !== 'artist' && kind !== 'team' && kind !== 'track') || !Number.isSafeInteger(page) || page < 1)
    return notFound(c, 'page');
  const messages = pageMessages(c);
  const t = messages.creator;
  const labels = messages.insights;
  c.header('cache-control', PAGE_CACHE);
  const registry = c.env.REGISTRY;
  const catalog = await registry?.chartStatsPage?.(kind, id, page).catch(() => undefined);
  if (catalog === undefined) return c.text(t.unavailable, 503);
  if (!catalog) return notFound(c, 'page');
  const stats = await loadReplayStats(
    openDatabase(c.env.DB),
    catalog.charts.map((chart) => chart.fingerprint),
  );
  const ruleset = displayRuleset(c);
  const title = catalog.name + ' · ' + t.title;
  return c.html(
    renderHTML(
      Layout({
        meta: meta(c, title, t.lead, [{ label: t.title }]),
        children: html` ${PageHeader({ title, children: html`${RULESET_LABELS[ruleset]} · ${t.chart} × ${catalog.total}` })}
          <p class="text-muted-foreground text-sm">${t.lead}</p>
          ${TableCard({
            children: html`<thead>
                <tr>
                  ${[t.chart, labels.players, labels.plays, labels.clear, labels.timing].map((label) => html`<th>${label}</th>`)}
                </tr>
              </thead>
              <tbody>
                ${catalog.charts.map((chart) => {
                  const r = stats.get(chart.fingerprint)?.find((row) => row.ruleset === ruleset);
                  return html`<tr>
                    <th class="text-start">
                      ${stats.has(chart.fingerprint) ? html`<a class="underline" href=${chartHref(chart.fingerprint)}>${chart.title}</a>` : chart.title}
                    </th>
                    ${
                      r
                        ? html`<td>${r.players}</td>
                            <td>${r.plays}</td>
                            <td>${((100 * r.clears) / r.plays).toFixed(1)}%</td>
                            <td>${r.fast} / ${r.slow}</td>`
                        : html`<td colspan="4">${t.none}</td>`
                    }
                  </tr>`;
                })}
              </tbody>`,
          })}
          <nav class="flex gap-2">
            ${page > 1 ? html`<a class="btn" href=${withQuery(c, 'page', String(page - 1))}>${t.previous}</a>` : null}
            ${catalog.more ? html`<a class="btn" href=${withQuery(c, 'page', String(page + 1))}>${t.next}</a>` : null}
          </nav>`,
      }),
    ),
  );
}
