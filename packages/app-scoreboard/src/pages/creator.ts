import { loggableError } from '@be-music/service-auth-client/error-log';
import { html, renderHTML } from '@be-music/service-web-theme/server';
import { ArrowLeft, RefreshCw, TriangleAlert } from 'lucide-static';
import { Icon } from './components/icon.ts';
import { openDatabase } from '../db/client.ts';
import { loadReplayStats } from '../replay-stats.ts';
import { chartHref, TableCard } from './components/basics.ts';
import { Layout, PageHeader } from './layout.ts';
import {
  displayRuleset,
  meta,
  notFound,
  pageLocale,
  pageMessages,
  withQuery,
  PAGE_CACHE,
  type PageContext,
} from './page.ts';
import { ReplayStatCells } from './replay-stats.ts';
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
  const catalog = await registry?.chartStatsPage?.(kind, id, page).catch((error: unknown) => {
    console.error('The Registry did not answer for a creator page', loggableError(error));
    return undefined;
  });
  if (catalog === undefined) {
    c.header('cache-control', 'no-store');
    return c.html(
      renderHTML(
        Layout({
          meta: meta(c, t.unavailableTitle, t.unavailable),
          children: html`<section class="flex min-h-[45vh] flex-col items-center justify-center py-12 text-center">
            ${Icon({ svg: TriangleAlert, class: 'text-destructive [&>svg]:size-8!' })}
            <h1 class="mt-4 text-xl font-semibold sm:text-2xl">${t.unavailableTitle}</h1>
            <p class="text-muted-foreground mt-3 max-w-xl text-sm leading-relaxed text-balance">${t.unavailable}</p>
            <div class="mt-6 flex flex-wrap justify-center gap-3">
              <a class="btn" href=${c.req.path + new URL(c.req.url).search}>${Icon({ svg: RefreshCw })}${t.reload}</a>
              <a class="btn" data-variant="outline" href=${c.req.query('lang') ? `/?lang=${pageLocale(c)}` : '/'}
                >${Icon({ svg: ArrowLeft })}${messages.notFound.back}</a
              >
            </div>
            <details class="text-muted-foreground mt-5 text-sm">
              <summary class="cursor-pointer">${messages.score.technical}</summary>
              <p class="mt-2 font-mono text-xs">HTTP 503</p>
            </details>
          </section>`,
        }),
      ),
      503,
    );
  }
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
                    ${r ? ReplayStatCells(r) : html`<td colspan="4">${t.none}</td>`}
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
