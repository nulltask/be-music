// What the select screen's Scoreboard folders read: the player's rivals, the charts they are compared on, and where the
// Registry delivers the charts the library does not hold (docs/scoreboard.md section 9). Requests are same-origin, so
// the session cookie rides along.

import { validateCatalogEntries } from '@be-music/registry-schema';
import { ensureSession, renewSession } from '../session-renewal.ts';
import { RetryLaterError, type ListPage } from './paged-list.ts';
import { absoluteCatalogEntry } from './registry-library.ts';
import type { OfferedEntry } from './registry-offer.ts';

/** The rulesets the Scoreboard ranks plays under; under another, its lists are not shown. */
const RANKED_RULESETS = ['lr2', 'beatoraja', 'dx'] as const;
export type RankedRulesetId = (typeof RANKED_RULESETS)[number];

export const rankedRuleset = (ruleset: string): RankedRulesetId | undefined =>
  RANKED_RULESETS.find((ranked) => ranked === ruleset);

/** The lists of the charts a player and a rival are compared on, in the order their folders are listed. */
export const RIVAL_VIEWS = ['behind', 'close', 'rival-cleared', 'recent'] as const;
export type RivalView = (typeof RIVAL_VIEWS)[number];

export interface Rival {
  readonly handle: string;
  readonly displayName: string;
}

/** A player's unassisted bests on a chart. */
export interface ScoreboardBest {
  readonly exScore: number;
  /** By its rank (`clearLampRank`). */
  readonly clearLamp: number;
}

/** A chart of a list: which chart it is, and both players' bests on it. */
export interface RivalChart {
  readonly chartFingerprint: string;
  readonly title: string | null;
  readonly noteCount: number;
  /** The judgments the ruleset gives the chart, a charge note counting twice: half of its maximum EX score. */
  readonly judgmentCount: number;
  readonly mine: ScoreboardBest | null;
  readonly rival: ScoreboardBest & { readonly displayName?: string };
  /** When a rival passed the player ({@link fetchOvertaken}), in epoch ms by the Scoreboard's clock. */
  readonly at?: number;
}

/** What the player is just short of on a chart: a clear, by percent of gauge, or place `rank`, by EX score `points`. */
export type NearTarget =
  | { readonly kind: 'clear'; readonly gauge: number }
  | { readonly kind: 'rank'; readonly rank: number; readonly points: number };

/** A chart on which the player is just short of a goal ({@link fetchNearCharts}). */
export interface NearChart {
  readonly chartFingerprint: string;
  readonly title: string | null;
  readonly noteCount: number;
  readonly mine: ScoreboardBest;
  readonly near: NearTarget;
}

/** The most charts `POST /charts/offers` takes. */
const MAX_OFFERS = 200;

/** Charts a page lists. */
export const RIVAL_PAGE_SIZE = 50;

/** The player named is not, or is no longer, a rival of the signed-in player. */
export class NotARivalError extends Error {}

export interface ScoreboardListsOptions {
  readonly fetch?: typeof fetch;
  /** Renews a session that ended while the player stayed open (`session-renewal.ts`). */
  readonly renewSession?: () => Promise<void>;
}

/** Sends a request, again once the session is renewed when it had ended, and answers the body of a 200. */
async function request(path: string, init: RequestInit, options: ScoreboardListsOptions): Promise<unknown> {
  const doFetch = options.fetch ?? fetch.bind(globalThis);
  const send = () => doFetch(path, { credentials: 'same-origin', ...init });
  let response = await send();
  if (response.status === 401 && (await ensureSession(doFetch, options.renewSession ?? renewSession))) {
    response = await send();
  }
  if (response.status === 429) {
    const seconds = Number(response.headers.get('retry-after'));
    throw new RetryLaterError(Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60_000);
  }
  if (response.status === 404) throw new NotARivalError('HTTP 404');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/** The signed-in player's rivals, in the order they put them (`GET /me/rivals`). */
export async function fetchRivals(options: ScoreboardListsOptions = {}): Promise<Rival[]> {
  const { rivals } = recordOf(await request('/api/v0/me/rivals', {}, options));
  if (!Array.isArray(rivals)) throw new Error('The rivals are not a list.');
  return rivals.flatMap((item: unknown): Rival[] => {
    const { handle, displayName } = recordOf(item);
    return typeof handle === 'string' && handle !== ''
      ? [{ handle, displayName: typeof displayName === 'string' ? displayName : '' }]
      : [];
  });
}

function bestOf(value: unknown): ScoreboardBest | null {
  const { exScore, clearLamp } = recordOf(value);
  return typeof exScore === 'number' && typeof clearLamp === 'number' ? { exScore, clearLamp } : null;
}

/** A page of a rival's list (`GET /me/rivals/{handle}/charts`); an item that says too little is left out. */
export async function fetchRivalCharts(
  query: { handle: string; view: RivalView; ruleset: RankedRulesetId; cursor: string | undefined },
  options: ScoreboardListsOptions = {},
): Promise<ListPage<RivalChart>> {
  const params = new URLSearchParams({
    view: query.view,
    ruleset: query.ruleset,
    limit: String(RIVAL_PAGE_SIZE),
    ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
  });
  return requestCharts(`/api/v0/me/rivals/${encodeURIComponent(query.handle)}/charts?${params}`, options);
}

/** A page of the charts on which a rival passed the player, the latest first (`GET /me/overtaken`). */
export async function fetchOvertaken(
  query: { ruleset: RankedRulesetId; cursor: string | undefined },
  options: ScoreboardListsOptions = {},
): Promise<ListPage<RivalChart>> {
  return requestCharts(`/api/v0/me/overtaken?${pageParams(query)}`, options);
}

const pageParams = (query: { ruleset: RankedRulesetId; cursor: string | undefined }): URLSearchParams =>
  new URLSearchParams({
    ruleset: query.ruleset,
    limit: String(RIVAL_PAGE_SIZE),
    ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
  });

function nearTargetOf(value: unknown): NearTarget | undefined {
  const { kind, gauge, rank, points } = recordOf(value);
  if (kind === 'clear' && typeof gauge === 'number') return { kind, gauge };
  if (kind === 'rank' && typeof rank === 'number' && typeof points === 'number') return { kind, rank, points };
  return undefined;
}

/** A page of the charts on which the player is just short of a clear or the place above, the nearest first (`GET /me/near`). */
export async function fetchNearCharts(
  query: { ruleset: RankedRulesetId; cursor: string | undefined },
  options: ScoreboardListsOptions = {},
): Promise<ListPage<NearChart>> {
  return requestPage(`/api/v0/me/near?${pageParams(query)}`, options, (item): NearChart[] => {
    const { chartFingerprint, title, noteCount, mine, near } = item;
    const best = bestOf(mine);
    const target = nearTargetOf(near);
    if (typeof chartFingerprint !== 'string' || typeof noteCount !== 'number') return [];
    if (best === null || target === undefined) return [];
    return [{ chartFingerprint, title: typeof title === 'string' ? title : null, noteCount, mine: best, near: target }];
  });
}

async function requestPage<Item>(
  path: string,
  options: ScoreboardListsOptions,
  read: (item: Record<string, unknown>) => Item[],
): Promise<ListPage<Item>> {
  const page = recordOf(await request(path, {}, options));
  if (!Array.isArray(page.items)) throw new Error('The charts are not a list.');
  const items = page.items.flatMap((item: unknown) => read(recordOf(item)));
  const { nextCursor } = page;
  return typeof nextCursor === 'string' && nextCursor !== '' ? { items, nextCursor } : { items };
}

function requestCharts(path: string, options: ScoreboardListsOptions): Promise<ListPage<RivalChart>> {
  return requestPage(path, options, (item): RivalChart[] => {
    const { chartFingerprint, title, noteCount, judgmentCount, mine, rival, at } = item;
    const { displayName } = recordOf(rival);
    const theirs = bestOf(rival);
    if (typeof chartFingerprint !== 'string' || typeof noteCount !== 'number' || theirs === null) return [];
    return [
      {
        chartFingerprint,
        title: typeof title === 'string' ? title : null,
        noteCount,
        // A Scoreboard from before the field measured by the notes.
        judgmentCount: typeof judgmentCount === 'number' ? judgmentCount : noteCount,
        mine: bestOf(mine),
        rival: { ...theirs, ...(typeof displayName === 'string' ? { displayName } : {}) },
        ...(typeof at === 'number' ? { at } : {}),
      },
    ];
  });
}

/**
 * The newest Registry release that delivers each chart, by chart fingerprint (`POST /charts/offers`): checked as any
 * catalog entry the player lists, and left out unless it is of that one chart. `undefined` when the Registry could not
 * be asked, which says nothing of the charts.
 */
export async function fetchChartOffers(
  fingerprints: readonly string[],
  options: ScoreboardListsOptions = {},
): Promise<Map<string, OfferedEntry> | undefined> {
  const found = new Map<string, OfferedEntry>();
  for (let start = 0; start < fingerprints.length; start += MAX_OFFERS) {
    const chartFingerprints = fingerprints.slice(start, start + MAX_OFFERS);
    const body = recordOf(
      await request(
        '/api/v0/charts/offers',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chartFingerprints }),
        },
        options,
      ),
    );
    if (body.available !== true) return undefined;
    const offers = recordOf(body.offers);
    for (const fingerprint of chartFingerprints) {
      const { issuer, entry } = recordOf(offers[fingerprint]);
      if (typeof issuer !== 'string' || !URL.canParse(issuer)) continue;
      const result = validateCatalogEntries([entry]);
      const listed = result.ok ? result.entries[0] : undefined;
      if (listed?.charts?.length !== 1 || listed.charts[0]!.chartFingerprint !== fingerprint) continue;
      found.set(fingerprint, { issuer, entry: absoluteCatalogEntry(listed, issuer) });
    }
  }
  return found;
}

/** What the Scoreboard knows of one chart under a ruleset. */
export interface ChartSummary {
  readonly players: number;
  readonly clearedPlayers: number;
  readonly fullComboPlayers?: number;
  /** The signed-in player's place among {@link players}. */
  readonly myRank?: number;
  /** The player's rivals with the best EX scores on the chart, the best first. */
  readonly rivals: readonly (Rival & ScoreboardBest)[];
}

/** The most charts `POST /charts/summaries` takes. */
const MAX_SUMMARIES = 200;

/** The summaries of the charts named that have a record (`POST /charts/summaries`), by chart fingerprint. */
export async function fetchChartSummaries(
  query: { ruleset: RankedRulesetId; chartFingerprints: readonly string[] },
  options: ScoreboardListsOptions = {},
): Promise<Map<string, ChartSummary>> {
  const found = new Map<string, ChartSummary>();
  for (let start = 0; start < query.chartFingerprints.length; start += MAX_SUMMARIES) {
    const chartFingerprints = query.chartFingerprints.slice(start, start + MAX_SUMMARIES);
    const body = recordOf(
      await request(
        '/api/v0/charts/summaries',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ruleset: query.ruleset, chartFingerprints }),
        },
        options,
      ),
    );
    const charts = recordOf(body.charts);
    for (const fingerprint of chartFingerprints) {
      const { players, clearedPlayers, fullComboPlayers, myRank, rivals } = recordOf(charts[fingerprint]);
      if (typeof players !== 'number' || typeof clearedPlayers !== 'number') continue;
      found.set(fingerprint, {
        players,
        clearedPlayers,
        ...(typeof fullComboPlayers === 'number' ? { fullComboPlayers } : {}),
        ...(typeof myRank === 'number' ? { myRank } : {}),
        rivals: (Array.isArray(rivals) ? rivals : []).flatMap((item: unknown) => {
          const { handle, displayName } = recordOf(item);
          const best = bestOf(item);
          if (typeof handle !== 'string' || best === null) return [];
          return [{ handle, displayName: typeof displayName === 'string' ? displayName : '', ...best }];
        }),
      });
    }
  }
  return found;
}
