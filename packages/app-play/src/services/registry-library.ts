// The player's Library of Be-Music Registry subscriptions (docs/registry-spec.md §3.5). Subscriptions live in the
// Registry with the Account; the player reaches them through the Scoreboard on its own origin
// (`/api/v0/library/subscriptions`), which forwards each call with the signed-in Account. A subscription names a
// public catalog (BMS Library Catalog v0) the player pages through; each entry is a release manifest the library loads
// as it loads `?release=` (`registry-releases.ts`): the charts now, every other file when a play opens it.
import type { CourseDefinition, CourseKind } from '@be-music/player-engine/course';
import {
  validateBMSLibraryCatalog,
  type BlobDescriptor,
  type BMSLibraryCatalogV0,
  type CatalogEntry,
} from '@be-music/registry-schema';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { ensureSession, readSession, renewSession } from '../session-renewal.ts';
import { currentLibraryOwner, UNVERIFIED_OWNER } from './library-owner.ts';
import type { Fetch } from './bemuse-fetch.ts';

export const SUBSCRIPTION_TYPES = ['artist', 'team', 'package', 'track', 'chart'] as const;
export type SubscriptionType = (typeof SUBSCRIPTION_TYPES)[number];

/** A subscription as the Scoreboard passes it on from the Registry. */
export interface LibrarySubscription {
  type: SubscriptionType;
  id: string;
  name: string | null;
  catalogURL: string;
  subscribedAt: string;
}

/** Where the player keeps the Account's subscriptions: the Scoreboard API on this origin. */
export const LIBRARY_SUBSCRIPTIONS_PATH = '/api/v0/library/subscriptions';
/** Why a target is in the library, on the player's origin (the Scoreboard forwards it to the Registry). */
export const LIBRARY_CONTAINS_PATH = '/api/v0/library/contains';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What an add link may add besides subscriptions: a Course, or a difficulty table (§3.7). */
export const LIST_TYPES = ['course', 'table'] as const;
export type ListType = (typeof LIST_TYPES)[number];

/** What an add link asks for: `/library/add?type=…&id=…` (§3.5, §3.7). */
export interface LibraryAddRequest {
  type: SubscriptionType | ListType;
  id: string;
}

/** A subscription the add link asks for. */
export interface SubscriptionRequest extends LibraryAddRequest {
  type: SubscriptionType;
}

export const isSubscriptionRequest = (request: LibraryAddRequest): request is SubscriptionRequest =>
  (SUBSCRIPTION_TYPES as readonly string[]).includes(request.type);

/** The add request of a page URL, or `undefined` when the page is not `/library/add` with a valid target. */
export function parseLibraryAddURL(href: string): LibraryAddRequest | undefined {
  const url = new URL(href);
  if (url.pathname !== '/library/add') return undefined;
  const named = url.searchParams.get('type') ?? '';
  // A Package was called a Compilation when the first add links were written.
  const type = named === 'compilation' ? 'package' : named;
  return addRequestOf(type, url.searchParams.get('id'));
}

/** The request for a target of `type` with `id`, when both can name one. */
function addRequestOf(type: unknown, id: unknown): LibraryAddRequest | undefined {
  const types: readonly unknown[] = [...SUBSCRIPTION_TYPES, ...LIST_TYPES];
  if (!types.includes(type) || typeof id !== 'string' || !UUID.test(id)) return undefined;
  return { type: type as LibraryAddRequest['type'], id };
}

/** The add link of a target, as the Registry's public pages write it. */
export const libraryAddPath = (request: LibraryAddRequest) => `/library/add?type=${request.type}&id=${request.id}`;

/** Why the subscriptions could not be read or changed: signed out, a guest, unknown target, or anything else. */
export type LibraryFailure = 'sign-in-required' | 'account-required' | 'not-found' | 'unavailable';

export type LibraryAnswer<T> = { ok: true; value: T } | { ok: false; failure: LibraryFailure };

function failureOf(status: number): LibraryFailure {
  if (status === 401) return 'sign-in-required';
  if (status === 403) return 'account-required';
  if (status === 404) return 'not-found';
  return 'unavailable';
}

/**
 * Calls the Scoreboard's library API. A session lasts ten minutes, so a page left open longer renews it when the call is
 * refused (`session-renewal.ts`) and calls again: an ended session is not a player who signed out.
 */
async function call<T>(
  doFetch: Fetch,
  path: string,
  method: string,
  read: (response: Response) => Promise<T>,
  revision?: number,
): Promise<LibraryAnswer<T>> {
  try {
    // Absolute, so a fetch that is not the browser's (a test's, a worker's) reads it the same way.
    const url = new URL(path, globalThis.location?.href ?? 'http://localhost/').href;
    const owner = currentLibraryOwner();
    if (owner === UNVERIFIED_OWNER) return { ok: false, failure: 'unavailable' };
    const request = () =>
      doFetch(url, {
        method,
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          ...(owner ? { 'be-music-library-owner': owner } : {}),
          ...(revision === undefined ? {} : { 'be-music-subscription-revision': String(revision) }),
        },
      });
    let response = await request();
    if (response.status === 401 && (await ensureSession(doFetch as typeof fetch, renewSession))) {
      response = await request();
    }
    if (!response.ok) return { ok: false, failure: failureOf(response.status) };
    return { ok: true, value: await read(response) };
  } catch {
    return { ok: false, failure: 'unavailable' };
  }
}

/** The Account's subscriptions, oldest first. */
export function fetchSubscriptions(doFetch: Fetch = fetch): Promise<LibraryAnswer<LibrarySubscription[]>> {
  return call(doFetch, LIBRARY_SUBSCRIPTIONS_PATH, 'GET', async (response) => {
    const body = (await response.json()) as { items?: LibrarySubscription[] };
    return Array.isArray(body.items) ? body.items : [];
  });
}

/**
 * The subscriptions the library lists from now on: the Account's, or `listed` while they cannot be read. Signed out,
 * there are none; someone still signed in to Accounts whose session could not be renewed keeps `listed`.
 */
export async function subscriptionsToList(
  listed: LibrarySubscription[],
  doFetch: Fetch = fetch,
): Promise<LibrarySubscription[]> {
  const answer = await fetchSubscriptions(doFetch);
  if (answer.ok) return answer.value;
  if (answer.failure === 'unavailable') return listed;
  if (answer.failure !== 'sign-in-required') return [];
  const session = await readSession(doFetch as typeof fetch).catch(() => undefined);
  return session === undefined || session.renewable ? listed : [];
}

/** A subscription that brings a target into the library, with its target's current name. */
export interface LibraryReason {
  kind: SubscriptionType;
  id: string;
  name: string;
}

/** Why `request` is in the Account's library: each subscription that brings it there, oldest first (ADR 0061). */
export function fetchLibraryReasons(
  request: SubscriptionRequest,
  doFetch: Fetch = fetch,
): Promise<LibraryAnswer<LibraryReason[]>> {
  const query = new URLSearchParams({ type: request.type, id: request.id });
  return call(doFetch, `${LIBRARY_CONTAINS_PATH}?${query}`, 'GET', async (response) => {
    const body = (await response.json()) as { reasons?: unknown };
    if (!Array.isArray(body.reasons)) return [];
    return body.reasons.filter(
      (reason): reason is LibraryReason =>
        typeof reason === 'object' &&
        reason !== null &&
        (SUBSCRIPTION_TYPES as readonly unknown[]).includes((reason as LibraryReason).kind) &&
        typeof (reason as LibraryReason).id === 'string' &&
        typeof (reason as LibraryReason).name === 'string',
    );
  });
}

/** The reasons other than `request`'s own subscription: what keeps it in the library once that one is removed. */
export const otherLibraryReasons = (reasons: readonly LibraryReason[], request: SubscriptionRequest): LibraryReason[] =>
  reasons.filter((reason) => reason.kind !== request.type || reason.id !== request.id);

function validTarget(request: SubscriptionRequest): boolean {
  return (
    SUBSCRIPTION_TYPES.includes(request.type) && typeof request.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(request.id)
  );
}

// Serialize opposite actions on one subscription, including the renewal and retry of an expired session.
const pendingChanges = new Map<string, Promise<unknown>>();
async function changeSubscription<T>(
  request: SubscriptionRequest,
  doFetch: Fetch,
  method: 'PUT' | 'DELETE',
  read: (response: Response) => Promise<T>,
): Promise<LibraryAnswer<T>> {
  if (!validTarget(request)) return { ok: false, failure: 'unavailable' };
  const path = `${LIBRARY_SUBSCRIPTIONS_PATH}/${request.type}/${request.id}`;
  const key = 'be-music:' + currentLibraryOwner() + ':' + path;
  const apply = async (): Promise<LibraryAnswer<T>> => {
    const snapshot = await call(
      doFetch,
      path,
      'GET',
      async (response) => ((await response.json()) as { revision: number }).revision,
    );
    if (!snapshot.ok) return snapshot;
    if (!Number.isSafeInteger(snapshot.value) || snapshot.value < 0) return { ok: false, failure: 'unavailable' };
    return call(doFetch, path, method, read, snapshot.value);
  };
  const locks = globalThis.navigator?.locks;
  if (locks) {
    try {
      return await locks.request(key, apply);
    } catch {
      return { ok: false, failure: 'unavailable' };
    }
  }
  const pending = (pendingChanges.get(key) ?? Promise.resolve()).then(apply);
  pendingChanges.set(key, pending);
  try {
    return await pending;
  } finally {
    if (pendingChanges.get(key) === pending) pendingChanges.delete(key);
  }
}

/** Subscribes; subscribing again is harmless and returns the same subscription. */
export function putSubscription(
  request: SubscriptionRequest,
  doFetch: Fetch = fetch,
): Promise<LibraryAnswer<LibrarySubscription>> {
  return changeSubscription(
    request,
    doFetch,
    'PUT',
    async (response) => (await response.json()) as LibrarySubscription,
  );
}

/** Unsubscribes. History, records and charts reached through other subscriptions stay. */
export function deleteSubscription(request: SubscriptionRequest, doFetch: Fetch = fetch): Promise<LibraryAnswer<null>> {
  return changeSubscription(request, doFetch, 'DELETE', async () => null);
}

/** The native catalog URL of a target on the Registry at `registryOrigin`. */
export const catalogURLOf = (registryOrigin: string, request: SubscriptionRequest) => {
  if (!validTarget(request)) throw new Error('Invalid catalog target.');
  return new URL(`/v0/catalogs/${request.type}/${request.id}`, registryOrigin).href;
};

/** Bounds a catalog walk even when a server pages by response size. */
const MAX_CATALOG_PAGES = 200;

function catalogMedia(blob: BlobDescriptor | undefined, pageURL: string): BlobDescriptor | undefined {
  return blob === undefined ? undefined : { ...blob, url: new URL(blob.url, pageURL).href };
}

/** `entry` with its manifest and media URLs resolved against the page that listed it. */
export function absoluteCatalogEntry(entry: CatalogEntry, pageURL: string): CatalogEntry {
  return {
    ...entry,
    manifestURL: new URL(entry.manifestURL, pageURL).href,
    charts: entry.charts?.map((chart) =>
      chart.presentation === undefined
        ? chart
        : {
            ...chart,
            presentation: {
              preview: catalogMedia(chart.presentation.preview, pageURL),
              banner: catalogMedia(chart.presentation.banner, pageURL),
            },
          },
    ),
  };
}

interface CatalogSnapshot {
  issuer: string;
  target: BMSLibraryCatalogV0['target'];
  revision: number;
  entries: CatalogEntry[];
  etag?: string;
}

class CatalogGone extends Error {}

async function catalogPage(url: string, doFetch: Fetch, firstPage: boolean, signal?: AbortSignal, etag?: string) {
  const response = await doFetch(url, {
    credentials: 'omit',
    ...(signal === undefined ? {} : { signal }),
    ...(etag === undefined ? {} : { headers: { 'if-none-match': etag } }),
  });
  if (firstPage && (response.status === 404 || response.status === 410)) {
    throw new CatalogGone(`catalog ${url}: HTTP ${response.status}`);
  }
  if (response.status === 409 || response.status === 304) return response.status;
  if (!response.ok) throw new Error(`catalog ${url}: HTTP ${response.status}`);
  const result = validateBMSLibraryCatalog(await response.json());
  if (!result.ok) throw new Error(`catalog ${url}: ${result.issues[0]?.message ?? 'invalid'}`);
  return { catalog: result.catalog, etag: response.headers.get('etag') ?? undefined };
}

/**
 * Every entry of a catalog, page by page (§3.6). The pages of one walk come from one snapshot; when the snapshot
 * changes midway (409), the walk starts again from the first page, once. An error leaves the caller's earlier entries
 * as they are: it throws rather than answering a partial list.
 */
export async function readCatalog(
  catalogURL: string,
  doFetch: Fetch = fetch,
  signal?: AbortSignal,
  cached?: CatalogSnapshot,
): Promise<CatalogSnapshot> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const entries: CatalogEntry[] = [];
    let url: string | undefined = catalogURL;
    let first: BMSLibraryCatalogV0 | undefined;
    let etag: string | undefined;
    let restarted = false;
    for (let page = 0; url !== undefined; page += 1) {
      if (page >= MAX_CATALOG_PAGES) throw new Error(`catalog ${catalogURL}: too many pages`);
      const response = await catalogPage(
        url,
        doFetch,
        page === 0 && attempt === 0,
        signal,
        page === 0 && attempt === 0 ? cached?.etag : undefined,
      );
      if (response === 304) {
        if (page === 0 && attempt === 0 && cached?.etag !== undefined) return cached;
        throw new Error(`catalog ${catalogURL}: unexpected HTTP 304`);
      }
      if (response === 409) {
        restarted = true;
        break;
      }
      const { catalog: result } = response;
      if (
        first !== undefined &&
        (first.issuer !== result.issuer ||
          first.revision !== result.revision ||
          first.target.type !== result.target.type ||
          first.target.id !== result.target.id ||
          first.editionId !== result.editionId)
      )
        throw new Error(`catalog ${catalogURL}: inconsistent snapshot pages`);
      if (first === undefined) etag = response.etag;
      first ??= result;
      const pageURL = url;
      entries.push(...result.entries.map((entry) => absoluteCatalogEntry(entry, pageURL)));
      const next: URL = new URL(catalogURL);
      if (result.nextCursor !== undefined) next.searchParams.set('cursor', result.nextCursor);
      url = result.nextCursor === undefined ? undefined : next.href;
    }
    if (!restarted && first !== undefined)
      return { issuer: first.issuer, target: first.target, revision: first.revision, entries, etag };
  }
  throw new Error(`catalog ${catalogURL}: changed while it was read`);
}

/** One release the library loads, and the subscriptions that list it (shown as badges and filters, §3.5). */
export interface LibraryRelease {
  entry: CatalogEntry;
  via: string[];
}

/**
 * The releases of every catalog, each once: the same release reached through several subscriptions is loaded once
 * and remembers all of them (§3.5). Different releases of one track stay apart: a Package's fixed release and the
 * Artist's latest are both listed.
 */
export function libraryReleases(
  catalogs: readonly { name: string; entries: readonly CatalogEntry[] }[],
): LibraryRelease[] {
  const byRelease = new Map<string, LibraryRelease>();
  for (const catalog of catalogs) {
    for (const entry of catalog.entries) {
      const known = byRelease.get(entry.releaseId);
      if (known === undefined) byRelease.set(entry.releaseId, { entry, via: [catalog.name] });
      else if (!known.via.includes(catalog.name)) known.via.push(catalog.name);
    }
  }
  return [...byRelease.values()];
}

/** A published Registry Course as `GET /v0/courses/:id` answers it: the parts the player keeps. */
interface RegistryCourseJSON {
  id?: unknown;
  name?: unknown;
  currentRevision?: {
    revision?: unknown;
    courseFingerprint?: unknown;
    definition?: {
      name?: unknown;
      kind?: unknown;
      stages?: { md5?: unknown; sha256?: unknown; title?: unknown; artist?: unknown }[];
      constraints?: unknown;
      trophies?: { name?: unknown; missRate?: unknown; scoreRate?: unknown }[];
      keyMode?: unknown;
      connections?: unknown;
    };
  } | null;
}

const KINDS: readonly CourseKind[] = ['grade', 'expert', 'nonstop'];
const stringOf = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined);

/**
 * The course model of a published Registry Course (§3.7), fixed as the Registry published it (`release`), so its stages
 * and constraints keep the course fingerprint the Scoreboard ranks. `undefined` for anything else.
 */
export function registryCourseDefinition(body: unknown): CourseDefinition | undefined {
  const definition = (body as RegistryCourseJSON | null)?.currentRevision?.definition;
  if (definition === undefined || !KINDS.includes(definition.kind as CourseKind) || !Array.isArray(definition.stages)) {
    return undefined;
  }
  const stages = definition.stages.map((stage) => {
    const md5 = stringOf(stage.md5);
    const sha256 = stringOf(stage.sha256);
    const title = stringOf(stage.title);
    const artist = stringOf(stage.artist);
    return {
      ...(md5 === undefined ? {} : { md5 }),
      ...(sha256 === undefined ? {} : { sha256 }),
      ...(title === undefined ? {} : { title }),
      ...(artist === undefined ? {} : { artist }),
    };
  });
  if (stages.length === 0) return undefined;
  const kind = definition.kind as CourseKind;
  const course: CourseDefinition = {
    name: stringOf(definition.name) ?? stringOf((body as RegistryCourseJSON).name) ?? '',
    kind,
    stages,
    constraints: Array.isArray(definition.constraints)
      ? (definition.constraints.filter((value) => typeof value === 'string') as CourseDefinition['constraints'])
      : [],
    trophies: (Array.isArray(definition.trophies) ? definition.trophies : []).flatMap((trophy) =>
      typeof trophy.name === 'string' && typeof trophy.missRate === 'number' && typeof trophy.scoreRate === 'number'
        ? [{ name: trophy.name, missRate: trophy.missRate, scoreRate: trophy.scoreRate }]
        : [],
    ),
    release: true,
    source: { format: 'beatoraja-json' },
  };
  if (typeof definition.keyMode === 'number') course.keyMode = definition.keyMode;
  if (kind === 'nonstop') {
    course.connections = (Array.isArray(definition.connections) ? definition.connections : []).filter(
      (value) => typeof value === 'string',
    ) as NonNullable<CourseDefinition['connections']>;
  }
  return course;
}

/** A published Registry Course's current revision: what the player keeps of it (select-library spec §7). */
export interface RegistryCourse {
  readonly courseId: string;
  readonly revision: number;
  /** The revision's course fingerprint, which its records and Scoreboard ranking are kept under. */
  readonly courseFingerprint: string;
  /** The Course's name, which a revision's definition may leave out. */
  readonly name: string;
  /** The revision's definition as the Registry published it, which {@link course} is read from. */
  readonly definition: unknown;
  readonly course: CourseDefinition;
}

/** A published Registry Course's current revision as `GET /v0/courses/:id` answers it; `undefined` for anything else. */
export function registryCourseOf(body: unknown): RegistryCourse | undefined {
  const json = body as RegistryCourseJSON | null;
  const courseId = stringOf(json?.id);
  const revision = json?.currentRevision?.revision;
  const courseFingerprint = stringOf(json?.currentRevision?.courseFingerprint);
  const course = registryCourseDefinition(body);
  if (courseId === undefined || typeof revision !== 'number' || courseFingerprint === undefined || !course) {
    return undefined;
  }
  return {
    courseId,
    revision,
    courseFingerprint,
    name: stringOf(json?.name) ?? course.name,
    definition: json!.currentRevision!.definition,
    course,
  };
}

/** A published Registry Course by ID, read without credentials. */
export async function fetchRegistryCourse(
  registryOrigin: string,
  id: string,
  doFetch: Fetch = fetch,
): Promise<LibraryAnswer<RegistryCourse>> {
  try {
    const response = await doFetch(new URL(`/v0/courses/${id}`, registryOrigin).href, { credentials: 'omit' });
    if (!response.ok) return { ok: false, failure: failureOf(response.status === 401 ? 404 : response.status) };
    const course = registryCourseOf(await response.json());
    return course === undefined ? { ok: false, failure: 'not-found' } : { ok: true, value: course };
  } catch {
    return { ok: false, failure: 'unavailable' };
  }
}

/** What the public Registry page at `path` is about, by the ID an add request needs, read without credentials. */
export async function fetchRegistryPage(
  registryOrigin: string,
  path: string,
  doFetch: Fetch = fetch,
): Promise<LibraryAnswer<LibraryAddRequest>> {
  try {
    const url = new URL('/v0/pages/resolve', registryOrigin);
    url.searchParams.set('path', path);
    const response = await doFetch(url.href, { credentials: 'omit' });
    if (!response.ok) return { ok: false, failure: failureOf(response.status) };
    const { type, id } = ((await response.json()) ?? {}) as { type?: unknown; id?: unknown };
    const request = addRequestOf(type, id);
    return request === undefined ? { ok: false, failure: 'not-found' } : { ok: true, value: request };
  } catch {
    return { ok: false, failure: 'unavailable' };
  }
}

/** A published Registry difficulty table by ID: its name and the URL the player imports. */
export async function fetchRegistryTable(
  registryOrigin: string,
  id: string,
  doFetch: Fetch = fetch,
): Promise<LibraryAnswer<{ name: string; tableURL: string }>> {
  try {
    const response = await doFetch(new URL(`/v0/tables/${id}`, registryOrigin).href, { credentials: 'omit' });
    if (!response.ok) return { ok: false, failure: failureOf(response.status === 401 ? 404 : response.status) };
    const body = (await response.json()) as { name?: unknown; symbol?: unknown; tableURL?: unknown };
    const tableURL = stringOf(body.tableURL);
    if (tableURL === undefined) return { ok: false, failure: 'not-found' };
    const name = [stringOf(body.symbol), stringOf(body.name)].filter(Boolean).join(' ');
    return { ok: true, value: { name, tableURL } };
  } catch {
    return { ok: false, failure: 'unavailable' };
  }
}

/** What {@link readCatalog} read of a catalog: kept to read it again from where it was. */
export type LibraryCatalog = Awaited<ReturnType<typeof readCatalog>>;

/** A catalog the library lists: a subscription's, by the name it was added under, or an external one's. */
export interface LibraryCatalogEntries {
  readonly externalURL?: string;
  readonly subscribedAt?: string;
  readonly subscription?: SubscriptionRequest;
  readonly name: string;
  readonly issuer: string;
  readonly source: { readonly type: SubscriptionType; readonly name: string };
  readonly entries: LibraryCatalog['entries'];
}

/** How many catalogs are read at once. */
const CATALOGS_AT_ONCE = 6;

/**
 * Reads the catalogs the library lists, a few at once and each from where `read` left it, and gives the subscriptions'
 * then the external ones. A catalog that cannot be read keeps what it listed before, unless it is gone (404, 410).
 * `contextNames` learns the name of each Package and creator subscribed to, by `package:<id>` / `creator:<id>`, for a
 * play link's `?from=`.
 */
export async function readLibraryCatalogs(input: {
  readonly subscriptions: readonly LibrarySubscription[];
  readonly externalURLs: readonly string[];
  readonly read: Map<string, LibraryCatalog>;
  readonly contextNames: Map<string, string>;
  readonly signal: AbortSignal;
  readonly warn: (message: string, error: unknown) => void;
  readonly fetch?: Fetch;
  /** How an external catalog is read: a limited fetch, since its server is not the player's. */
  readonly externalFetch: Fetch;
}): Promise<LibraryCatalogEntries[]> {
  const { read, signal } = input;
  const visit = async (
    url: string,
    doFetch: Fetch,
    subscription?: LibrarySubscription,
  ): Promise<LibraryCatalogEntries | undefined> => {
    let catalog = read.get(url);
    try {
      const next = await readCatalog(url, doFetch, signal, catalog);
      if (subscription && (subscription.type !== next.target.type || subscription.id !== next.target.id))
        throw new Error('Catalog target differs from the subscription');
      if (
        catalog &&
        (catalog.issuer !== next.issuer ||
          catalog.target.type !== next.target.type ||
          catalog.target.id !== next.target.id)
      )
        throw new Error('Catalog identity changed');
      catalog = next;
      signal.throwIfAborted();
      read.set(url, catalog);
    } catch (error) {
      signal.throwIfAborted();
      input.warn(`Library: ${url} could not be read`, error);
      if (error instanceof CatalogGone) {
        read.delete(url);
        catalog = undefined;
      }
    }
    if (catalog === undefined) return undefined;
    const name = subscription?.name ?? catalog.target.name;
    if (subscription !== undefined && subscription.type !== 'track') {
      input.contextNames.set(`${subscription.type === 'package' ? 'package' : 'creator'}:${subscription.id}`, name);
    }
    return {
      ...(subscription
        ? { subscription: { type: subscription.type, id: subscription.id }, subscribedAt: subscription.subscribedAt }
        : { externalURL: url }),
      name,
      issuer: catalog.issuer,
      source: { type: catalog.target.type, name },
      entries: catalog.entries,
    };
  };
  const visits = [
    ...input.subscriptions.map(
      (subscription) => () => visit(subscription.catalogURL, input.fetch ?? fetch, subscription),
    ),
    ...input.externalURLs.map((url) => () => visit(url, input.externalFetch)),
  ];
  const catalogs = visits.map((): LibraryCatalogEntries | undefined => undefined);
  await runWithConcurrency(visits, CATALOGS_AT_ONCE, async (run, index) => {
    catalogs[index] = await run();
  });
  return catalogs.filter((catalog) => catalog !== undefined);
}

/** Compare complete catalog snapshots without updating the rows under the cursor or publishing a partial page. */
export async function previewCatalogUpdates(
  input: Pick<
    Parameters<typeof readLibraryCatalogs>[0],
    'subscriptions' | 'externalURLs' | 'read' | 'signal' | 'externalFetch' | 'fetch'
  >,
) {
  const before = new Map(input.read);
  const read = new Map(before);
  let failed = 0;
  await readLibraryCatalogs({
    ...input,
    read,
    contextNames: new Map(),
    warn: (_message, error) => {
      if (!(error instanceof CatalogGone)) failed++;
    },
  });
  input.signal.throwIfAborted();
  let changed = 0;
  const urls = new Set([...input.subscriptions.map((item) => item.catalogURL), ...input.externalURLs]);
  for (const url of urls) {
    const previous = before.get(url);
    const next = read.get(url);
    if (previous === next) continue;
    if (
      !previous ||
      !next ||
      previous.revision !== next.revision ||
      previous.entries.length !== next.entries.length ||
      previous.entries.some((entry, index) => {
        const other = next.entries[index];
        return entry.releaseId !== other?.releaseId || entry.manifestDigest !== other.manifestDigest;
      })
    )
      changed++;
  }
  return { changed, total: urls.size, failed };
}
