import { compareClearLampRanks } from '@be-music/player-engine/ruleset';
import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import { openDatabase } from '../db/client.ts';
import { RULESET_IDS } from '../rulesets.ts';
import {
  loadTableLevelCharts,
  loadTableProgress,
  type DifficultyTableSummary,
  type LevelLamps,
  type TableLevelChart,
} from '../tables/progress.ts';
import { chartHref, Lamp, LocalTime, playerHref, SectionHeading, TableCard } from './components/basics.ts';
import { loadPlayer } from './data.ts';
import { lampStyle, RULESET_LABELS } from './format.ts';
import { redirectFormerHandle } from './former-handle.ts';
import type { Messages } from './i18n/index.ts';
import { Layout, PageHeader } from './layout.ts';
import { meta, notFound, PAGE_CACHE, pageMessages, type PageContext } from './page.ts';

/** Where a player's progress through a difficulty table is, and one level of it with `level`. */
export function playerTableHref(handle: string, tableId: string, level?: string): string {
  const path = `${playerHref(handle)}/tables/${encodeURIComponent(tableId)}`;
  return level === undefined ? path : `${path}?level=${encodeURIComponent(level)}`;
}

/** The lamps of one level under one ruleset as a stacked bar, best lamp first; the charts not played stay grey. */
function LampBar(props: { lamps: LevelLamps; charts: number; label: string }, messages: Messages) {
  const segments = [...props.lamps.lamps]
    .sort((left, right) => compareClearLampRanks(right.lamp, left.lamp))
    .map((segment) => ({ ...segment, style: lampStyle(segment.lamp) }));
  const notPlayed = Math.max(0, props.charts - props.lamps.played);
  const summary = [
    ...segments.map((segment) => `${segment.style.label}: ${segment.count}`),
    `${messages.tables.notPlayed}: ${notPlayed}`,
  ].join(', ');
  return html`<div class="flex items-center gap-2">
    <div
      class="ring-foreground/10 bg-muted-foreground/15 flex h-3 min-w-24 flex-1 overflow-hidden rounded-full ring-1"
      role="img"
      aria-label=${`${props.label}: ${summary}`}
      title=${summary}
    >
      ${segments.map(
        (segment) =>
          html`<span
            style=${`background:${segment.style.color};width:${(segment.count / Math.max(1, props.charts)) * 100}%`}
          ></span>`,
      )}
    </div>
    <span class="text-muted-foreground w-14 shrink-0 text-end text-xs tabular-nums"
      >${props.lamps.played} / ${props.charts}</span
    >
  </div>`;
}

function LevelCharts(props: { charts: readonly TableLevelChart[] }, messages: Messages) {
  const t = messages.tables;
  return TableCard({
    children: html`<thead>
        <tr>
          <th>${t.chart}</th>
          ${RULESET_IDS.map((ruleset) => html`<th>${RULESET_LABELS[ruleset] ?? ruleset}</th>`)}
        </tr>
      </thead>
      <tbody>
        ${props.charts.map(
          (chart) =>
            html`<tr>
              <td>
                ${
                  chart.chartFingerprint !== null
                    ? html`<a class="hover:underline" href=${chartHref(chart.chartFingerprint) ?? nothing}
                        >${chart.title}</a
                      >`
                    : html`<span title=${t.unknownChart}>${chart.title}</span>`
                }<span class="text-muted-foreground ms-2 text-xs">${chart.artist}</span>
              </td>
              ${RULESET_IDS.map((ruleset) => {
                const lamp = chart.lamps[ruleset];
                return html`<td class="text-sm whitespace-nowrap">
                  ${lamp !== undefined ? Lamp({ lamp }, messages) : html`<span class="text-muted-foreground">—</span>`}
                </td>`;
              })}
            </tr>`,
        )}
      </tbody>`,
  });
}

/** The difficulty tables a player's page links to, each to their progress through it. */
export function PlayerTablesCard(
  props: { handle: string; tables: readonly DifficultyTableSummary[] },
  messages: Messages,
) {
  const t = messages.tables;
  if (props.tables.length === 0) return null;
  return html`<section class="card gap-4" data-size="sm">
    <header>
      <h2>${t.title}</h2>
      <p>${t.cardLead}</p>
    </header>
    <ul class="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-6 gap-y-1 px-4 text-sm">
      ${props.tables.map(
        (table) =>
          html`<li class="flex items-center justify-between gap-2">
            <a class="min-w-0 truncate hover:underline" href=${playerTableHref(props.handle, table.id)}>${table.name}</a
            ><span class="text-muted-foreground shrink-0 text-xs tabular-nums">${t.charts(table.entryCount)}</span>
          </li>`,
      )}
    </ul>
  </section>`;
}

/**
 * A player's progress through one difficulty table: per level, the lamps of their unassisted bests under each of the
 * three rulesets side by side, and with `?level=` the charts of that level (docs/scoreboard.md section 10).
 */
export async function playerTablePage(c: PageContext<'/players/:handle/tables/:tableId'>) {
  if (c.env.SHOW_TABLE_PROGRESS !== 'true') return notFound(c, 'page');
  const db = openDatabase(c.env.DB);
  const player = await loadPlayer(db, c.req.param('handle'));
  if (player === undefined) return (await redirectFormerHandle(c, c.req.param('handle'))) ?? notFound(c, 'player');
  const progress = await loadTableProgress(db, c.req.param('tableId'), player.userId);
  if (progress === undefined || progress.levels.length === 0) return notFound(c, 'table');
  const { table, levels } = progress;
  const level = levels.find((entry) => entry.level === c.req.query('level'))?.level;
  const charts = level !== undefined ? await loadTableLevelCharts(db, table.id, level, player.userId) : undefined;
  c.header('cache-control', PAGE_CACHE);
  const messages = pageMessages(c);
  const t = messages.tables;
  const title = t.progressTitle(player.displayName, table.name);
  return c.html(
    renderHTML(
      Layout({
        meta: meta(c, title, t.description(player.displayName, table.name), [
          { label: player.displayName, href: playerHref(player.handle), kind: 'player' },
          { label: table.name, kind: 'table' },
        ]),
        children: html`${PageHeader({
            kind: 'table',
            title: html`${table.name}`,
            children: html`<a class="hover:underline" href=${playerHref(player.handle) ?? nothing}
                >${player.displayName}</a
              >
              · ${t.charts(table.entryCount)} ·
              <a class="hover:underline" href=${table.sourceURL} rel="noopener noreferrer" target="_blank"
                >${t.source}</a
              >${table.updatedAt !== null ? html` · ${t.updated} ${LocalTime({ at: table.updatedAt })}` : null}`,
          })}
          <p class="text-muted-foreground text-sm">${t.lead}</p>
          ${TableCard({
            children: html`<thead>
                <tr>
                  <th>${t.level}</th>
                  ${RULESET_IDS.map((ruleset) => html`<th>${RULESET_LABELS[ruleset] ?? ruleset}</th>`)}
                </tr>
              </thead>
              <tbody>
                ${levels.map(
                  (entry) =>
                    html`<tr>
                      <td class="whitespace-nowrap">
                        <a
                          class="font-medium hover:underline"
                          href=${`${playerTableHref(player.handle, table.id, entry.level)}#level`}
                          aria-current=${(entry.level === level ? 'true' : undefined) ?? nothing}
                          >${table.symbol}${entry.level}</a
                        >
                      </td>
                      ${RULESET_IDS.map(
                        (ruleset) =>
                          html`<td class="min-w-40">
                            ${LampBar(
                              {
                                lamps: entry.rulesets[ruleset],
                                charts: entry.charts,
                                label: `${table.symbol}${entry.level} ${RULESET_LABELS[ruleset] ?? ruleset}`,
                              },
                              messages,
                            )}
                          </td>`,
                      )}
                    </tr>`,
                )}
              </tbody>`,
          })}${
            level !== undefined && charts !== undefined
              ? html`<section class="space-y-3" aria-labelledby="level">
                  ${SectionHeading({
                    id: 'level',
                    note: t.charts(charts.length),
                    children: html`${table.symbol}${level}`,
                  })}${LevelCharts({ charts }, messages)}
                </section>`
              : null
          }`,
      }),
    ),
  );
}
