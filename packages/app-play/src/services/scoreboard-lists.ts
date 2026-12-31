// What the select screen's Scoreboard folders read: the player's rivals, the charts they are compared on, and where the
// Registry delivers the charts the library does not hold (docs/scoreboard.md section 9). Requests are same-origin, so
// the session cookie rides along.

import {
  RANKED_RULESET_IDS,
  validateCatalogEntries,
  type RankedRulesetId,
  type RivalChartView,
} from '@be-music/registry-schema';
import { sendWithSession, type SessionRequestOptions } from '../session-renewal.ts';
import { currentLibraryOwner } from './library-owner.ts';
import { RetryLaterError, type ListPage } from './paged-list.ts';
import { absoluteCatalogEntry } from './registry-library.ts';
import type { OfferedEntry } from './registry-offer.ts';

/** `ruleset` if the Scoreboard ranks plays under it; under another, its lists are not shown. */
export const rankedRuleset = (ruleset: string): RankedRulesetId | undefined =>
  RANKED_RULESET_IDS.find((ranked) => ranked === ruleset);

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

export type ScoreboardListsOptions = Pick<SessionRequestOptions, 'fetch' | 'renewSession'>;

/** Sends a request, again once the session is renewed when it had ended, and answers the body of a 200. */
async function request(path: string, init: RequestInit, options: SessionRequestOptions): Promise<unknown> {
  const doFetch = options.fetch ?? fetch.bind(globalThis);
  const response = await sendWithSession(() => doFetch(path, { credentials: 'same-origin', ...init }), options);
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

/**
 * What `read` makes of each entry of an answer, without those that say too little for it. When every one does, the
 * answer has another shape than this player knows: an error, not an empty list.
 */
function readEntries<Entry, Item>(
  entries: readonly Entry[],
  name: string,
  read: (entry: Entry) => Item | undefined,
): Item[] {
  const items = entries.map(read).filter((item) => item !== undefined);
  if (items.length === 0 && entries.length > 0) throw new Error(`${name} are not in a form this player reads.`);
  return items;
}

function listOf(value: unknown, name: string): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error(`${name} are not a list.`);
  return value.map(recordOf);
}

/** The answers of `value` to the `fingerprints` asked for; a chart without one is left out. */
function answersOf(
  value: unknown,
  name: string,
  fingerprints: readonly string[],
): (readonly [fingerprint: string, answer: Record<string, unknown>])[] {
  if (typeof value !== 'object' || value === null) throw new Error(`${name} are not by chart.`);
  const answers = recordOf(value);
  return fingerprints
    .filter((fingerprint) => answers[fingerprint] !== undefined)
    .map((fingerprint) => [fingerprint, recordOf(answers[fingerprint])]);
}

/** The signed-in player's rivals, in the order they put them (`GET /me/rivals`). */
export async function fetchRivals(options: ScoreboardListsOptions = {}): Promise<Rival[]> {
  const { rivals } = recordOf(await request('/api/v0/me/rivals', {}, options));
  return readEntries(listOf(rivals, 'The rivals'), 'The rivals', rivalOf);
}

function rivalOf({ handle, displayName }: Record<string, unknown>): Rival | undefined {
  if (typeof handle !== 'string' || handle === '') return undefined;
  return { handle, displayName: typeof displayName === 'string' ? displayName : '' };
}

function bestOf(value: unknown): ScoreboardBest | null {
  const { exScore, clearLamp } = recordOf(value);
  return typeof exScore === 'number' && typeof clearLamp === 'number' ? { exScore, clearLamp } : null;
}

/** A page of a rival's list (`GET /me/rivals/{handle}/charts`). */
export async function fetchRivalCharts(
  query: { handle: string; view: RivalChartView; ruleset: RankedRulesetId; cursor: string | undefined },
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
  return requestPage(`/api/v0/me/near?${pageParams(query)}`, options, (item): NearChart | undefined => {
    const { chartFingerprint, title, noteCount, mine, near } = item;
    const best = bestOf(mine);
    const target = nearTargetOf(near);
    if (typeof chartFingerprint !== 'string' || typeof noteCount !== 'number') return undefined;
    if (best === null || target === undefined) return undefined;
    return { chartFingerprint, title: typeof title === 'string' ? title : null, noteCount, mine: best, near: target };
  });
}

async function requestPage<Item>(
  path: string,
  options: ScoreboardListsOptions,
  read: (item: Record<string, unknown>) => Item | undefined,
): Promise<ListPage<Item>> {
  const page = recordOf(await request(path, {}, options));
  const items = readEntries(listOf(page.items, 'The charts'), 'The charts', read);
  const { nextCursor } = page;
  return typeof nextCursor === 'string' && nextCursor !== '' ? { items, nextCursor } : { items };
}

function requestCharts(path: string, options: ScoreboardListsOptions): Promise<ListPage<RivalChart>> {
  return requestPage(path, options, (item): RivalChart | undefined => {
    const { chartFingerprint, title, noteCount, judgmentCount, mine, rival, at } = item;
    const { displayName } = recordOf(rival);
    const theirs = bestOf(rival);
    if (typeof chartFingerprint !== 'string' || typeof noteCount !== 'number' || theirs === null) return undefined;
    return {
      chartFingerprint,
      title: typeof title === 'string' ? title : null,
      noteCount,
      // A Scoreboard from before the field measured by the notes.
      judgmentCount: typeof judgmentCount === 'number' ? judgmentCount : noteCount,
      mine: bestOf(mine),
      rival: { ...theirs, ...(typeof displayName === 'string' ? { displayName } : {}) },
      ...(typeof at === 'number' ? { at } : {}),
    };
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
    const offers = answersOf(body.offers, 'The offers', chartFingerprints);
    const read = readEntries(offers, 'The offers', ([fingerprint, offer]) => {
      const offered = offeredEntryOf(fingerprint, offer);
      return offered === undefined ? undefined : ([fingerprint, offered] as const);
    });
    for (const [fingerprint, offered] of read) found.set(fingerprint, offered);
  }
  return found;
}

function offeredEntryOf(fingerprint: string, { issuer, entry }: Record<string, unknown>): OfferedEntry | undefined {
  if (typeof issuer !== 'string' || !URL.canParse(issuer)) return undefined;
  const result = validateCatalogEntries([entry]);
  const listed = result.ok ? result.entries[0] : undefined;
  if (listed?.charts?.length !== 1 || listed.charts[0]!.chartFingerprint !== fingerprint) return undefined;
  return { issuer, entry: absoluteCatalogEntry(listed, issuer) };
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
        { ...options, isSignedOut: isSignedOutSummary },
      ),
    );
    const answers = answersOf(body.charts, 'The summaries', chartFingerprints);
    const read = readEntries(answers, 'The summaries', ([fingerprint, answer]) => {
      const summary = chartSummaryOf(answer);
      return summary === undefined ? undefined : ([fingerprint, summary] as const);
    });
    for (const [fingerprint, summary] of read) found.set(fingerprint, summary);
  }
  return found;
}

/**
 * Whether the summaries were made for nobody although the page has a player: the Scoreboard answers a signed-out player
 * too, without the rivals and the player's own place.
 */
async function isSignedOutSummary(response: Response): Promise<boolean> {
  if (!response.ok || currentLibraryOwner()?.startsWith('account-') !== true) return false;
  const { charts } = recordOf(await response.json().catch(() => undefined));
  const answers = Object.values(recordOf(charts)).map(recordOf);
  return answers.length > 0 && answers.every(({ rivals }) => rivals === undefined);
}

function chartSummaryOf(answer: Record<string, unknown>): ChartSummary | undefined {
  const { players, clearedPlayers, fullComboPlayers, myRank, rivals } = answer;
  if (typeof players !== 'number' || typeof clearedPlayers !== 'number') return undefined;
  return {
    players,
    clearedPlayers,
    ...(typeof fullComboPlayers === 'number' ? { fullComboPlayers } : {}),
    ...(typeof myRank === 'number' ? { myRank } : {}),
    // Left out when signed out.
    rivals:
      rivals === undefined
        ? []
        : readEntries(listOf(rivals, 'The rivals of a summary'), 'The rivals of a summary', (item) => {
            const rival = rivalOf(item);
            const best = bestOf(item);
            return rival === undefined || best === null ? undefined : { ...rival, ...best };
          }),
  };
}
