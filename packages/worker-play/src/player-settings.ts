// The Options dialog document for one browser, and for the signed-in account when there is one.
//
// `__Host-be-music.device` is set with `Set-Cookie`, so it is not script-writable storage. Safari's seven-day cap
// deletes `localStorage` and IndexedDB after seven days of Safari use without a visit; this cookie stays, and the
// next visit reads the document back from R2. The objects are gzip-compressed JSON, and one stored without compression
// reads as well. The bytes share the play bucket with the ffmpeg core, under `player-settings/`, which `/ffmpeg-core/`
// refuses because that route reaches only the core's own files.

import { errorReason } from '@be-music/service-auth-client/error-log';
import type { LOCAL_STORAGE } from '@be-music/app-play/player-storage';
import { IssuerUnavailableError } from '@be-music/service-auth-client';

export const PLAYER_SETTINGS_PATH = '/api/player-settings';
export const LIBRARY_PREFERENCES_PATH = '/api/library-preferences';
/** The guests merged into the account, and under it what each left here, by its subject ({@link handleLinkedGuests}). */
export const LINKED_GUESTS_PATH = '/api/linked-guests';
const DEVICE_COOKIE = '__Host-be-music.device';
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 400;
/**
 * The largest document a player may store: some 9,000 favourites, at the 115 bytes a Registry chart's id takes, which are
 * most of a large one. It keeps a browser that sends something else from filling the bucket. A refusal is final until the
 * player removes something, so Play tells them (`OptionSettingsSync.tooLarge`).
 */
const MAX_BODY_BYTES = 1024 * 1024;
const KEY_PREFIX = 'player-settings';

/**
 * The document the player stores. Field checks happen when the browser reads it back. `0` while the shape is still
 * being defined: any other stamp is unreadable. Its type is the version of the browser copy, so the two change together.
 */
const DOCUMENT_VERSION: (typeof LOCAL_STORAGE)['be-music.option-settings']['document']['version'] = 0;

interface OptionSettingsDocument {
  version: typeof DOCUMENT_VERSION;
  updatedAt: number;
  settings: Record<string, unknown>;
  deleted?: true;
}

function optionSettingsDocument(value: unknown): OptionSettingsDocument | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { version, updatedAt, settings } = value as { version?: unknown; updatedAt?: unknown; settings?: unknown };
  if (version !== DOCUMENT_VERSION || typeof updatedAt !== 'number' || !Number.isFinite(updatedAt) || updatedAt < 0)
    return undefined;
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) return undefined;
  if ((value as { deleted?: unknown }).deleted === true)
    return { version: DOCUMENT_VERSION, updatedAt, settings: {}, deleted: true };
  return { version: DOCUMENT_VERSION, updatedAt, settings: settings as Record<string, unknown> };
}

export interface PlayerSettingsObject {
  etag: string;
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentEncoding?: string };
}

export interface PlayerSettingsBucket {
  get(key: string): Promise<PlayerSettingsObject | null>;
  /** Whether there is an object, without reading it. */
  head(key: string): Promise<unknown>;
  put(
    key: string,
    value: ArrayBuffer | string,
    options?: {
      onlyIf: { etagMatches?: string; etagDoesNotMatch?: string };
      httpMetadata?: { contentType?: string; contentEncoding?: string };
    },
  ): Promise<{ etag: string } | null>;
  delete(key: string): Promise<unknown>;
}

/** Reads, writes, or deletes the document. `subject` is the signed-in account, when the session has one. */
export async function handlePlayerSettings(
  request: Request,
  bucket: PlayerSettingsBucket,
  subject: string | undefined,
  now = Date.now(),
  syncLibrary = true,
): Promise<Response> {
  const device = deviceId(request);
  // The session determines the key. The header only rejects writes from a page opened under a different session.
  const owner = request.headers.get('be-music-library-owner');
  if (owner !== null && owner !== (subject ? 'account-' + encodeURIComponent(subject) : 'guest')) {
    return json({ error: 'session-changed' }, 409, device.id);
  }
  if (new URL(request.url).pathname === LIBRARY_PREFERENCES_PATH) {
    if (!subject || !owner) return json({ error: 'sign-in-required' }, 401, device.id);
    if (!syncLibrary) return json({ error: 'sync-paused' }, 503, device.id);
    return libraryPreferences(request, bucket, accountKey(subject) + '/membership', device.id);
  }
  const paths =
    owner === null
      ? keys(device.id, subject)
      : [subject ? accountKey(subject) + '/library' : deviceKey(device.id) + '/guest'];
  if (request.method === 'GET') {
    let chosen = latest((await snapshots(bucket, paths)).map((entry) => entry.document));
    if (!chosen && owner !== null) {
      // Read the previous settings once, without copying another player's marks from a shared browser.
      const [previous] = await snapshots(bucket, [subject ? accountKey(subject) : deviceKey(device.id)]);
      chosen = previous?.document;
      if (chosen && !subject) delete chosen.settings.favorites;
    }
    return json(chosen ?? null, chosen ? 200 : 204, device.id);
  }
  if (request.method !== 'PUT' && request.method !== 'DELETE') {
    return json({ error: 'method' }, 405, device.id);
  }
  const origin = request.headers.get('origin');
  const target = new URL(request.url).origin;
  if (origin !== target) return json({ error: 'origin' }, 403, device.id);
  const text = await bodyText(request);
  if (text === undefined) return json({ error: 'too-large' }, 413, device.id);
  let body: unknown;
  try {
    body =
      text === '' && request.method === 'DELETE'
        ? { version: DOCUMENT_VERSION, updatedAt: now, settings: {}, deleted: true }
        : JSON.parse(text);
  } catch {
    return json({ error: 'json' }, 400, device.id);
  }
  const incoming = optionSettingsDocument(body);
  if (!incoming) return json({ error: 'document' }, 400, device.id);
  const deletion = request.method === 'DELETE';
  if (!deletion && incoming.deleted) return json({ error: 'document' }, 400, device.id);
  const expected = subject && owner && !deletion ? request.headers.get('be-music-settings-base') : null;
  const stored = await storeNewer(bucket, paths, incoming, deletion, expected);
  if (stored === 'stale') return json({ error: 'stale-settings' }, 409, device.id);
  if (!stored) return json({ error: 'conflict' }, 409, device.id);
  return json(stored, 200, device.id);
}

/**
 * Names the guests that Accounts has merged into the account of the session, and reads (`GET`) or deletes (`DELETE`) the
 * copies of one of them. `linkedGuests` asks Accounts, and nothing else opens a guest's copies: not the cookie of the
 * browser it played in, nor the page's word. The page adds them to the account's and deletes them once the account's
 * are stored (`@be-music/app-play` services/linked-guests.ts). A path of its own, which an earlier Worker does not take
 * for the account's own copy.
 */
export async function handleLinkedGuests(
  request: Request,
  bucket: PlayerSettingsBucket,
  subject: string | undefined,
  linkedGuests: () => Promise<readonly string[] | undefined>,
  syncLibrary = true,
): Promise<Response> {
  const device = deviceId(request);
  if (!subject) return json({ error: 'sign-in-required' }, 401, device.id);
  if (request.headers.get('be-music-library-owner') !== 'account-' + encodeURIComponent(subject))
    return json({ error: 'session-changed' }, 409, device.id);
  const { origin, pathname } = new URL(request.url);
  let guests: readonly string[] | undefined;
  try {
    guests = await linkedGuests();
  } catch (error) {
    if (!(error instanceof IssuerUnavailableError)) throw error;
    console.warn(`Accounts did not name the linked guests: ${errorReason(error)}`);
    return json({ error: 'accounts-unavailable' }, 503, device.id);
  }
  // Accounts no longer takes the session's token, as after a sign-out there.
  if (guests === undefined) return json({ error: 'sign-in-required' }, 401, device.id);
  if (pathname === LINKED_GUESTS_PATH) {
    if (request.method !== 'GET') return json({ error: 'method' }, 405, device.id);
    // The page looks for all of them in the browser, at every visit, and asks here only for those with a copy.
    const kept = await Promise.all(guests.map((id) => hasCopies(bucket, id)));
    return json({ guests, copies: guests.filter((_, index) => kept[index]) }, 200, device.id);
  }
  const guest = guests.find((id) => pathname === `${LINKED_GUESTS_PATH}/${encodeURIComponent(id)}`);
  if (guest === undefined || guest === subject) return json({ error: 'not-linked' }, 403, device.id);
  // Not half of it: the page deletes all of it at once.
  if (!syncLibrary) return json({ error: 'sync-paused' }, 503, device.id);
  const { library, membership, own } = accountCopies(guest);
  if (request.method === 'DELETE') {
    if (request.headers.get('origin') !== origin) return json({ error: 'origin' }, 403, device.id);
    await Promise.all(Object.values(accountCopies(guest)).map((key) => bucket.delete(key)));
    return json(null, 204, device.id);
  }
  if (request.method !== 'GET') return json({ error: 'method' }, 405, device.id);
  const [current, previous] = await snapshots(bucket, [library, own]);
  // Written by a newer version: kept until this one can read it.
  if (current?.etag !== undefined && !current.document) return json({ error: 'unreadable' }, 503, device.id);
  const settings = current?.document ?? previous?.document;
  const preferences = await bucket.get(membership);
  if (!settings && !preferences) return json(null, 204, device.id);
  return json(
    { settings: settings ?? null, membership: preferences ? JSON.parse(await storedText(preferences)) : null },
    200,
    device.id,
  );
}

/** Where each copy of an account is kept: its settings, its library choices, and its settings as first stored. */
function accountCopies(subject: string) {
  const own = accountKey(subject);
  return { library: own + '/library', membership: own + '/membership', own };
}

async function hasCopies(bucket: PlayerSettingsBucket, subject: string): Promise<boolean> {
  const copies = await Promise.all(Object.values(accountCopies(subject)).map((key) => bucket.head(key)));
  return copies.some((copy) => copy !== null);
}

/** The body of a write, or `undefined` when it is larger than {@link MAX_BODY_BYTES}. */
async function bodyText(request: Request): Promise<string | undefined> {
  const bytes = await request.arrayBuffer();
  return bytes.byteLength > MAX_BODY_BYTES ? undefined : new TextDecoder().decode(bytes);
}

interface Snapshot {
  key: string;
  etag?: string;
  document?: OptionSettingsDocument;
}

function keys(id: string, subject: string | undefined): string[] {
  return [deviceKey(id), ...(subject ? [accountKey(subject)] : [])];
}

async function snapshots(bucket: PlayerSettingsBucket, paths: string[]): Promise<Snapshot[]> {
  return Promise.all(
    paths.map(async (key) => {
      const object = await bucket.get(key);
      if (!object) return { key };
      let document: OptionSettingsDocument | undefined;
      try {
        document = optionSettingsDocument(JSON.parse(await storedText(object)));
      } catch {
        /* Replace invalid data conditionally. */
      }
      return { key, etag: object.etag, document };
    }),
  );
}

function latest(documents: Array<OptionSettingsDocument | undefined>): OptionSettingsDocument | undefined {
  return documents.reduce<OptionSettingsDocument | undefined>(
    (best, item) =>
      item && (!best || item.updatedAt > best.updatedAt || (item.updatedAt === best.updatedAt && item.deleted))
        ? item
        : best,
    undefined,
  );
}

/** Conditional writes retry against the observed version; no GET performs a repair write. */
async function storeNewer(
  bucket: PlayerSettingsBucket,
  paths: string[],
  incoming: OptionSettingsDocument,
  deletion: boolean,
  expected: string | null,
): Promise<OptionSettingsDocument | 'stale' | undefined> {
  // A reset retains its revision only, so delayed pre-reset writes cannot recreate deleted values.
  let candidate = incoming;
  for (let attempt = 0; attempt < 8; attempt++) {
    const entries = await snapshots(bucket, paths);
    const current = latest(entries.map((entry) => entry.document));
    // Check again after every conditional write failure. Older clients omit the precondition.
    if (expected !== null && current && expected !== String(current.updatedAt)) return 'stale';
    if (deletion) {
      candidate =
        current?.deleted && current.updatedAt >= candidate.updatedAt
          ? current
          : {
              version: DOCUMENT_VERSION,
              updatedAt: Math.max(candidate.updatedAt, (current?.updatedAt ?? -1) + 1),
              settings: {},
              deleted: true,
            };
    } else if (current && current.updatedAt >= candidate.updatedAt) candidate = current;
    const body = JSON.stringify(candidate);
    let compressed: ArrayBuffer | undefined;
    let conflict = false;
    for (const entry of entries) {
      if (JSON.stringify(entry.document) === body) continue;
      compressed ??= await gzipText(body);
      const written = await bucket.put(entry.key, compressed, {
        onlyIf: entry.etag === undefined ? { etagDoesNotMatch: '*' } : { etagMatches: entry.etag },
        httpMetadata: { contentType: 'application/json', contentEncoding: 'gzip' },
      });
      if (!written) {
        conflict = true;
        break;
      }
    }
    if (!conflict) return candidate;
  }
  return undefined;
}

/** gzip of the JSON stored in R2. */
async function gzipText(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return await new Response(stream).arrayBuffer();
}

async function storedText(object: PlayerSettingsObject): Promise<string> {
  const bytes = new Uint8Array(await object.arrayBuffer());
  const gzip =
    object.httpMetadata?.contentEncoding === 'gzip' || (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b);
  if (!gzip) return new TextDecoder().decode(bytes);
  return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

function deviceKey(id: string): string {
  return `${KEY_PREFIX}/device/${id}`;
}

function accountKey(subject: string): string {
  return `${KEY_PREFIX}/account/${encodeURIComponent(subject)}`;
}

interface Device {
  readonly id: string;
}

function deviceId(request: Request): Device {
  const cookie = request.headers.get('cookie') ?? '';
  const match = new RegExp(`(?:^|;\\s*)${DEVICE_COOKIE}=([^;]+)`).exec(cookie);
  const current = match?.[1];
  if (current && /^[a-f0-9]{32}$/.test(current)) return { id: current };
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return { id: [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('') };
}

function json(body: unknown, status: number, device: string): Response {
  const headers = new Headers({ 'cache-control': 'no-store' });
  if (status !== 204) headers.set('content-type', 'application/json; charset=utf-8');
  headers.append(
    'set-cookie',
    `${DEVICE_COOKIE}=${device}; HttpOnly; Secure; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`,
  );
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

// A separate object keeps an unrelated Options save from restoring a removed library preference.
// Include the revision even for empty sets so a stale write cannot recreate a cleared preference.
async function libraryPreferences(
  request: Request,
  bucket: PlayerSettingsBucket,
  key: string,
  device: string,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'PUT') return json({ error: 'method' }, 405, device);
  if (request.method === 'PUT' && request.headers.get('origin') !== new URL(request.url).origin)
    return json({ error: 'origin' }, 403, device);
  const object = await bucket.get(key);
  const current = object ? JSON.parse(await storedText(object)) : { revision: 0, folders: [], excluded: [] };
  if (request.method === 'GET') return json(current, 200, device);
  const text = await bodyText(request);
  if (text === undefined) return json({ error: 'too-large' }, 413, device);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'json' }, 400, device);
  }
  if (!body || typeof body !== 'object') return json({ error: 'document' }, 400, device);
  const { revision, folders, excluded } = body as Record<string, unknown>;
  if (
    !Number.isSafeInteger(revision) ||
    !Array.isArray(folders) ||
    !Array.isArray(excluded) ||
    !folders.every((id) => typeof id === 'string' && /^(artist|package|team):[0-9a-f-]{36}$/.test(id)) ||
    !excluded.every(
      (id) =>
        typeof id === 'string' &&
        (/^(?:include:)?registry:https?:\/\/[^/?#@\s]+:[0-9a-f-]{36}:[0-9a-f-]{36}$/.test(id) ||
          /^track:https?:\/\/[^/?#@\s]+:[0-9a-f-]{36}$/.test(id)),
    )
  )
    return json({ error: 'document' }, 400, device);
  if (revision !== current.revision) return json(current, 409, device);
  const next = { revision: current.revision + 1, folders: [...new Set(folders)], excluded: [...new Set(excluded)] };
  const written = await bucket.put(key, JSON.stringify(next), {
    onlyIf: object ? { etagMatches: object.etag } : { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json' },
  });
  return written ? json(next, 200, device) : json({ error: 'conflict' }, 409, device);
}
