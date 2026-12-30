import type { PageContent } from './template.ts';
import { isLongNoteMode } from '@be-music/chart-model';
import { html, nothing, renderHTML } from '@be-music/service-web-theme/server';
import type { HelpId } from './help-topics.ts';
import { HelpTip } from './components/help-tip.ts';
import { PUBLIC_API_PATH } from '../api/public.ts';
import { openDatabase } from '../db/client.ts';
import { isOn } from '../http/query.ts';
import { countPlayers, loadRanking } from '../ranking.ts';
import { loadChartFiles, loadPlayRanking, type ChartFile } from '../ranking-plays.ts';
import { RankingList, type RankingRivals } from './components/lists.ts';
import { loadRivalHandles } from '../rivals.ts';
import { Details, DistributionCard, Elsewhere, RegistryCard, Stats } from './components/cards.ts';
import { registryChartTracks, registryOrigin, registryTrackURL } from '../registry.ts';
import { EntityIcon } from './components/entity-icon.ts';
import { chartsetHref, Filters, LocalTime, SectionHeading, Segmented, Toggle } from './components/basics.ts';
import { loadChart, loadChartAliases, loadChartsetOf, type PlayInfo } from './data.ts';
import { externalLinks, type ChartAlias } from './external.ts';
import { chartTitle, difficultyName, formatJudgeRank, formatLaneMode, RULESET_LABELS } from './format.ts';
import { type Messages } from './i18n/index.ts';
import { Layout, PageHeader } from './layout.ts';
import {
  day,
  displayRuleset,
  known,
  meta,
  notFound,
  orDash,
  PAGE_CACHE,
  pageMessages,
  RANKING_LIMIT,
  withArtist,
  withQuery,
  type PageContext,
  chartsetCrumbs,
} from './page.ts';
import { DEVICE_CLASSES } from '../scores/device.ts';
import { loadReplayStats } from '../replay-stats.ts';
import { ReplayStatsCard } from './replay-stats.ts';
import { loadChartStats } from './stats.ts';
import type { Viewer } from './viewer.ts';

/** The ranking a chart page lists: the kept personal bests, or the plays themselves. */
type ChartRanking = Awaited<ReturnType<typeof loadPlayRanking>> | Awaited<ReturnType<typeof loadRanking>>;

/** A chart's ranking, figures and details under the display ruleset. */
export async function chartPage(c: PageContext<'/charts/:chartFingerprint'>) {
  const messages = pageMessages(c);
  const db = openDatabase(c.env.DB);
  const chartFingerprint = c.req.param('chartFingerprint');
  const found = await loadChart(db, chartFingerprint);
  if (found === undefined) return notFound(c, 'chart');
  const ruleset = displayRuleset(c);
  const assisted = isOn(c.req.query('assisted'));
  const includeAnonymous = isOn(c.req.query('anonymous'));
  const device = DEVICE_CLASSES.find((value) => value === c.req.query('device'));
  const everyPlay = isOn(c.req.query('every'));
  const fileQuery = c.req.query('file')?.toLowerCase();
  const fileSha256 = fileQuery !== undefined && /^[0-9a-f]{64}$/.test(fileQuery) ? fileQuery : undefined;
  // A chart not listed yet shows each signed-in player their own record (anonymous or not) and nobody else's.
  const listed = found.status === 'listed';
  const viewer = c.get('viewer');
  // Only the viewer's rivals, guests among them included; signed out, the switch is not there and the query does nothing.
  const rivalsOnly = viewer !== null && listed && isOn(c.req.query('rivals'));
  const filter = {
    chartFingerprint,
    ruleset,
    assisted,
    includeAnonymous: includeAnonymous || !listed || rivalsOnly,
    playedHereOnly: false,
    ...(listed ? {} : { onlyUserId: viewer?.userId ?? '' }),
    ...(rivalsOnly && viewer !== null ? { rivalsOf: viewer.userId } : {}),
  };
  // The page header counts every player, whatever the rivals switch says.
  const { rivalsOf: _rivalsOf, ...everyoneFilter } = filter;
  const page = { offset: 0, limit: RANKING_LIMIT };
  // Everything below depends only on the chart: ask D1 for it at once rather than one query after another.
  const [ranking, everyoneCount, aliases, stats, filed, files, replayStats, rivals, registryTracks] = await Promise.all(
    [
      // The kept personal bests answer the plain ranking; every play and one file's plays need the plays themselves.
      // Each row's play info comes with the ranking: no second round trip for the info popovers.
      everyPlay || fileSha256 !== undefined || device !== undefined
        ? loadPlayRanking(db, filter, { everyPlay, fileSha256, device }, page, { playInfo: true })
        : loadRanking(db, filter, page, { playInfo: true }),
      // Every player, anonymous ones included: the kept-bests ranking's own count already is that when it includes them.
      !everyPlay &&
      device === undefined &&
      fileSha256 === undefined &&
      filter.includeAnonymous &&
      filter.onlyUserId === undefined &&
      !rivalsOnly
        ? undefined
        : countPlayers(db, { ...everyoneFilter, includeAnonymous: true }),
      loadChartAliases(db, chartFingerprint, viewer?.userId),
      loadChartStats(db, filter),
      loadChartsetOf(db, found.chartsetId),
      loadChartFiles(db, chartFingerprint, filter.onlyUserId),
      listed ? loadReplayStats(db, [chartFingerprint]) : undefined,
      // The viewer's rivals, for the rival buttons on the other players' rows of a listed chart.
      viewer !== null && listed ? loadRivalHandles(db, viewer.userId) : undefined,
      // Where Be-Music Registry publishes the chart; nothing when it does not answer in time (ADR 0055).
      registryChartTracks(c.env, chartFingerprint),
    ],
  );
  const infos = ranking.infos ?? new Map();
  const everyone = everyoneCount ?? ranking.players;
  // A chart whose plays never named it takes the name the Registry publishes it under; the plays' own name comes first.
  const named = registryTracks[0];
  const blank = (value: string | null | undefined) => (value?.trim() ? value : null);
  const title = chartTitle(blank(found.title) ?? named?.chartTitle ?? named?.title ?? null, chartFingerprint);
  const registry = registryOrigin(c.env, c.req.url);
  const registryLinks = registryTracks.map((track) => ({
    url: registryTrackURL(registry, track.trackId),
    title: track.title,
    publisher: track.publisher,
  }));
  const origin = new URL(c.env.PUBLIC_ORIGIN ?? c.req.url).origin;
  const embedURL =
    origin +
    '/embed/charts/' +
    encodeURIComponent(chartFingerprint) +
    '?ruleset=' +
    ruleset +
    '&lang=' +
    messages.locale;
  const elsewhere = externalLinks(found, aliases, files);
  c.header('cache-control', PAGE_CACHE);
  const t = pageMessages(c);
  const rules = t.rules.name(RULESET_LABELS[ruleset] ?? ruleset);
  return c.html(
    renderHTML(
      Layout({
        meta: {
          ...meta(c, title, t.chart.description(title, rules, ranking.players), [
            ...chartsetCrumbs(filed),
            { label: title, kind: 'chart' },
          ]),
          // Search engines leave a chart alone until it is listed: a made-up one should not spread from here.
          noindex: !listed,
        },
        children: html`${PageHeader({
            kind: 'chart',
            title: html`${title}${
              found.subtitle !== null && found.subtitle.length > 0
                ? html`<span class="text-muted-foreground ms-2 text-lg font-normal">${found.subtitle}</span>`
                : null
            }`,
            children: html`${withArtist(blank(found.artist) ?? named?.artist ?? null)}${found.laneMode !== null ? `${formatLaneMode(found.laneMode)} · ` : ''}${
              found.playLevel !== null
                ? html`<span title=${difficultyName(found.difficulty) ?? nothing}
                    >☆${found.playLevel}${difficultyName(found.difficulty) !== undefined ? ` ${difficultyName(found.difficulty)}` : ''}
                    ·${' '}</span
                  >`
                : null
            }${t.count.notes(found.noteCount)}${listed ? ` · ${t.count.players(everyone)}` : ''}`,
          })}${
            listed
              ? null
              : html`<div class="alert" role="note">
                  <h2>${t.chart.notListedTitle}</h2>
                  <section>${t.chart.notListedLead} ${viewer === null ? t.chart.notListedSignIn : ''}</section>
                </div>`
          }${
            listed
              ? Stats({
                  items: [
                    [t.chart.stats.players, stats.players],
                    [t.chart.stats.plays, stats.plays],
                    [t.chart.stats.firstPlayed, day(stats.firstPlayedAt)],
                    [t.chart.stats.lastPlayed, day(stats.lastPlayedAt)],
                  ],
                })
              : null
          }
          ${ChartRankingSection({ c, rules, device, listed, everyPlay, ranking, assisted, includeAnonymous, viewer, rivalsOnly, files, fileSha256, infos, rivals }, t, messages)}
          ${
            listed
              ? DistributionCard(
                  {
                    title: t.chart.clearLamps,
                    description: t.chart.clearLampsLead(rules),
                    distribution: stats.lamps,
                    kind: 'lamp',
                  },
                  messages,
                )
              : null
          }<be-music-references hashes=${aliases.map((alias) => alias.hash).join(',')}></be-music-references
          >${replayStats ? ReplayStatsCard(replayStats.get(chartFingerprint) ?? [], messages) : null}${
            listed
              ? RankingEmbed(
                  embedURL,
                  c.env.ENABLE_PUBLIC_API === 'true'
                    ? PUBLIC_API_PATH + '/charts/' + encodeURIComponent(chartFingerprint) + '?ruleset=' + ruleset
                    : undefined,
                  rules,
                  t.widget,
                )
              : null
          }${ChartDetails({ found, filed, chartFingerprint, files, aliases }, t, messages)}${RegistryCard({ links: registryLinks, lead: messages.cards.registryChartLead }, messages)}${Elsewhere(
            { links: elsewhere },
            messages,
          )}`,
      }),
    ),
  );
}

function RankingEmbed(embedURL: string, jsonURL: string | undefined, rules: string, t: Messages['widget']) {
  const frame = html`<iframe
    src=${embedURL}
    title="Be-Music Scoreboard"
    width="100%"
    height="480"
    loading="lazy"
  ></iframe>`;
  return html`<details class="card p-4">
    <summary class="cursor-pointer font-medium">${t.title}</summary>
    <div class="grid gap-4 pt-3 text-sm md:grid-cols-2">
      <div class="min-w-0 space-y-3">
        <p>${t.description}</p>
        <p class="text-muted-foreground">${t.criteria(rules)}</p>
        <label class="grid gap-2 font-medium"
          >${t.code}
          <textarea class="textarea w-full font-mono text-xs" rows="6" readonly data-embed-html>
${renderHTML(frame)}</textarea>
        </label>
        <div class="flex flex-wrap items-center gap-3">
          <button type="button" class="btn" data-embed-copy>${t.copy}</button>
          ${jsonURL ? html`<a class="underline underline-offset-4" href=${jsonURL}>${t.json}</a>` : null}
        </div>
        <be-music-status class="text-muted-foreground text-sm" role="status" hidden data-embed-status></be-music-status>
      </div>
      <div class="min-w-0 space-y-2">
        <h3 class="font-medium">${t.preview}</h3>
        <div class="overflow-hidden rounded-md border">${frame}</div>
      </div>
    </div>
  </details>`;
}

/** The ranking of a chart page: the device switch, its heading, the filters, the file switch and the list. */
function ChartRankingSection(
  props: {
    c: PageContext<'/charts/:chartFingerprint'>;
    rules: string;
    device: (typeof DEVICE_CLASSES)[number] | undefined;
    listed: boolean;
    everyPlay: boolean;
    ranking: ChartRanking;
    assisted: boolean;
    includeAnonymous: boolean;
    viewer: Viewer | null;
    rivalsOnly: boolean;
    files: ChartFile[];
    fileSha256: string | undefined;
    infos: Map<string, PlayInfo>;
    rivals: RankingRivals | undefined;
  },
  t: Messages,
  messages: Messages,
) {
  const {
    c,
    device,
    listed,
    everyPlay,
    ranking,
    assisted,
    includeAnonymous,
    viewer,
    rivalsOnly,
    files,
    fileSha256,
    infos,
    rivals,
  } = props;
  return html`<section class="space-y-3" aria-labelledby="ranking">
    ${Segmented({ label: t.devices.title, options: [{ label: t.devices.all, href: withQuery(c, 'device', undefined), current: device === undefined }, ...DEVICE_CLASSES.map((value) => ({ label: t.devices[value], href: withQuery(c, 'device', value), current: device === value }))] })}
    ${SectionHeading({
      id: 'ranking',
      note: !listed
        ? undefined
        : everyPlay
          ? t.count.plays('plays' in ranking ? Number(ranking.plays) : ranking.entries.length)
          : t.count.players(ranking.players),
      children: html`${t.chart.ranking}`,
    })}
    ${listed ? html`<p class="text-muted-foreground text-sm">${everyPlay ? t.chart.playsLead(props.rules) : t.chart.bestsLead(props.rules)}</p>` : null}
    ${Filters({
      children: html`${Toggle(
        {
          help: 'filters',
          label: t.filters.everyPlay,
          description: t.filters.everyPlayHelp,
          on: everyPlay,
          href: withQuery(c, 'every', everyPlay ? undefined : '1'),
        },
        messages,
      )}${Toggle(
        {
          help: 'filters',
          label: t.filters.assisted,
          description: t.filters.assistedHelp,
          on: assisted,
          href: withQuery(c, 'assisted', assisted ? undefined : '1'),
        },
        messages,
      )}${Toggle(
        {
          help: 'filters',
          label: t.filters.anonymous,
          description: t.filters.anonymousHelp,
          on: includeAnonymous,
          href: withQuery(c, 'anonymous', includeAnonymous ? undefined : '1'),
        },
        messages,
      )}${
        viewer !== null && listed
          ? Toggle(
              {
                help: 'filters',
                label: t.filters.rivals,
                description: t.filters.rivalsHelp,
                on: rivalsOnly,
                href: withQuery(c, 'rivals', rivalsOnly ? undefined : '1'),
              },
              messages,
            )
          : null
      }`,
    })}${
      files.length > 1
        ? html`<div class="flex flex-wrap items-center gap-3">
            <span class="text-muted-foreground inline-flex items-center gap-0.5 text-xs"
              >${t.filters.file}${HelpTip(
                { topic: 'filters', label: t.filters.file, children: html`${t.filters.fileHelp}` },
                messages,
              )}</span
            >${Segmented({
              label: t.filters.chartFile,
              options: [
                {
                  label: t.filters.allFiles,
                  href: withQuery(c, 'file', undefined),
                  current: fileSha256 === undefined,
                },
                ...files.map((file) => ({
                  label: html`<span class="inline-flex items-baseline gap-1.5"
                    ><span class="font-mono">${file.sha256.slice(0, 8)}</span
                    ><span class="text-muted-foreground text-xs">${file.plays}</span></span
                  >`,
                  href: withQuery(c, 'file', file.sha256),
                  current: file.sha256 === fileSha256,
                  title: `SHA-256 ${file.sha256}${file.md5 !== null ? ` · MD5 ${file.md5}` : ''} · ${t.count.plays(file.plays)}`,
                })),
              ],
            })}
          </div>`
        : null
    }${RankingList(
      {
        entries: ranking.entries,
        infos: infos,
        highlight: viewer?.handle,
        everyPlay: everyPlay,
        ...(rivals !== undefined ? { rivals } : {}),
        ...(listed ? {} : { empty: viewer === null ? t.chart.notListedSignIn : t.chart.notListedEmpty }),
      },
      messages,
    )}
  </section>`;
}

/** The details card of a chart page: its chartset, package, header facts, fingerprint, files and dates. */
function ChartDetails(
  props: {
    found: NonNullable<Awaited<ReturnType<typeof loadChart>>>;
    filed: Awaited<ReturnType<typeof loadChartsetOf>>;
    chartFingerprint: string;
    files: ChartFile[];
    aliases: ChartAlias[];
  },
  t: Messages,
  messages: Messages,
) {
  const { found, filed, chartFingerprint, files, aliases } = props;
  const rows = t.chart.rows;
  const withHelp = (label: string, topic: HelpId, explanation: string) =>
    html`<span class="inline-flex items-center gap-0.5"
      >${label}${HelpTip({ topic, label, children: explanation }, messages)}</span
    >`;
  return Details({
    title: t.chart.details,
    rows: known([
      [
        rows.chartset,
        filed === undefined
          ? '-'
          : html`<a
              class="inline-flex items-center gap-1 underline-offset-4 hover:underline"
              href=${chartsetHref(filed.id) ?? nothing}
              >${EntityIcon({ kind: 'chartset', size: 'sm' })}${filed.title}</a
            >`,
      ],
      [
        rows.package,
        found.packType === 'included' ? t.chart.original : found.packType === 'additional' ? t.chart.addOn : '-',
      ],
      [rows.genre, orDash(found.genre)],
      [rows.mode, formatLaneMode(found.laneMode)],
      [rows.notes, found.noteCount],
      [withHelp(rows.total, 'gauges', rows.totalHelp), orDash(found.total)],
      [withHelp(rows.judgeRank, 'judgments', rows.judgeRankHelp), formatJudgeRank(found.judgeRank)],
      // The LN mode means nothing on a chart without long notes. Charts registered before that was kept (null) still
      // show it.
      ...(found.hasLongNotes === false
        ? []
        : [
            [
              withHelp(rows.lnMode, 'long-notes', rows.lnModeHelp),
              isLongNoteMode(found.lnMode) ? t.lnModes[found.lnMode] : '-',
            ] satisfies [PageContent, PageContent],
          ]),
      [rows.format, found.sourceFormat === null ? '-' : found.sourceFormat.toUpperCase()],
      [
        rows.randomOutcomes,
        found.playFingerprints.length > 1 ? t.chart.randomSeen(found.playFingerprints.length) : t.chart.noneSeen,
      ],
      [
        withHelp(rows.fingerprint, 'verification', rows.fingerprintHelp),
        html`<span class="font-mono text-xs">${chartFingerprint}</span>`,
      ],
      [files.length > 1 ? rows.files : rows.file, ChartFilesList({ files: files, aliases: aliases }, messages)],
      [rows.firstSeen, LocalTime({ at: found.createdAt.getTime() })],
      [rows.listed, found.status === 'listed' ? t.chart.listedYes : t.chart.listedNo],
    ]),
  });
}

/**
 * The files a chart is known by: those its plays came from (with their play counts), then any other hash a client
 * reported for it. One chart fingerprint can cover several files.
 */
function ChartFilesList(props: { files: ChartFile[]; aliases: ChartAlias[] }, messages: Messages) {
  const t = messages;
  const played = new Set(props.files.flatMap((file) => [file.sha256, file.md5]));
  const others = props.aliases.filter((alias) => !played.has(alias.hash));
  if (props.files.length === 0 && others.length === 0) return html`-`;
  return html`<ul class="space-y-1.5">
    ${props.files.map(
      (file) =>
        html`<li class="space-y-0.5">
          <div class="font-mono text-xs break-all">SHA-256 ${file.sha256}</div>
          ${file.md5 !== null ? html`<div class="font-mono text-xs break-all">MD5 ${file.md5}</div>` : null}
          <div class="text-muted-foreground text-xs">${t.count.playsBy(file.plays, file.players)}</div>
        </li>`,
    )}${others.map(
      (alias) =>
        html`<li class="font-mono text-xs break-all">${alias.kind === 'sha256' ? 'SHA-256' : 'MD5'} ${alias.hash}</li>`,
    )}
  </ul>`;
}
