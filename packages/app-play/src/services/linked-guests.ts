// What a guest left when Accounts merged it into the account of the page. The Scoreboard moves the plays it has; the
// plays still waiting here, and what the player collected as the guest, are Play's to move. Which guests those are comes
// from Accounts alone, through the Worker: a guest who merely used this browser before is not among them. They stay
// linked to the account for good, so each visit looks again. That also takes what another tab stored for the guest after
// the merge, what an earlier visit could not finish, and what the guest synced from another device. With nothing left it
// changes nothing. A guest's copy goes once the account has what was in it.
import {
  parseOptionSettingsDocument,
  type OptionSettingsDocument,
  type RawOptionSettings,
} from '../option-settings.ts';
import { optionSettingsSync, type OptionSettingsSync } from '../option-settings-sync.ts';
import {
  defaultStorage,
  isFromNewerPlayer,
  LOCAL_STORAGE,
  type PlayerStorage,
  type StorageKey,
  type StorageName,
  type StoredKey,
  type StoragePrefix,
} from '../player-storage.ts';
import { flushSharedStores, SharedStore } from '../shared-store.ts';
import {
  accountOwner,
  currentLibraryOwner,
  OPTION_SETTINGS_STORAGE_KEY,
  storageKey,
  valuesOf,
  type AccountDatabase,
  type OwnedValue,
} from './library-owner.ts';
import { LibraryMembership, withGuestMembership } from './library-membership.ts';
import { takeOverRecentPlays } from './recent-plays.ts';
import { parseKeptRegistryCharts, parseWithdrawnCharts } from './registry-kept-charts.ts';
import { withGuestDiscovery } from './registry-offer.ts';
import { moveOutbox } from './scoreboard-outbox-database.ts';
import { parseTableChartPicks } from './table-chart-picks.ts';

/** `LINKED_GUESTS_PATH` of worker-play. */
export const LINKED_GUESTS_PATH = '/api/linked-guests';
const REQUEST_TIMEOUT_MS = 5000;
/** How long a page's start waits. What takes longer comes in behind it, as another tab's changes do. */
const START_WAIT_MS = 10_000;

/** The values that hold what the player collected. */
type AddedName = {
  [Name in StorageName]: (typeof LOCAL_STORAGE)[Name] extends { guest: 'add' } ? Name : never;
}[StorageName];

/** The text to store for the account, whose own is `account`, with what `guest` adds. What both have stays the account's. */
const ADD: Readonly<Record<AddedName, (account: string | null, guest: string) => string>> = {
  'be-music.table-chart-picks': (account, guest) =>
    JSON.stringify(Object.fromEntries([...parseTableChartPicks(guest), ...parseTableChartPicks(account)])),
  'be-music.library-membership': (account, guest) => withGuestMembership(account, JSON.parse(guest)),
  'be-music.kept-registry-charts': (account, guest) =>
    JSON.stringify(
      parseKeptRegistryCharts(JSON.stringify([...parseKeptRegistryCharts(guest), ...parseKeptRegistryCharts(account)])),
    ),
  'be-music.withdrawn-registry-charts': (account, guest) =>
    JSON.stringify(Object.fromEntries([...parseWithdrawnCharts(guest), ...parseWithdrawnCharts(account)])),
  'be-music.discovery:': withGuestDiscovery,
};

/** What the server keeps of a guest. */
interface GuestCopy {
  readonly settings?: OptionSettingsDocument;
  readonly membership?: unknown;
}

interface LinkedGuestDeps {
  readonly storage: PlayerStorage | undefined;
  readonly fetch: typeof fetch;
  readonly settings: Pick<OptionSettingsSync, 'takeOverGuests'>;
  /** Sends the account's library choices; answers whether the server has them. */
  readonly syncMembership: () => Promise<boolean>;
  readonly movePlays: (from: string, to: string) => Promise<void>;
  /** Moves what each database of the guest `from` holds. */
  readonly databases: Readonly<Record<AccountDatabase, (from: string) => Promise<void>>>;
  readonly warn: (message: string, error: unknown) => void;
}

const defaultDeps = (): LinkedGuestDeps => ({
  storage: defaultStorage(),
  fetch: globalThis.fetch.bind(globalThis),
  settings: optionSettingsSync,
  syncMembership: async () => {
    const membership = new LibraryMembership(() => undefined);
    await membership.sync();
    // The page makes its own from what is stored.
    flushSharedStores();
    return !membership.pending;
  },
  movePlays: moveOutbox,
  databases: { 'be-music-recent-plays': takeOverRecentPlays },
  warn: (message, error) => console.warn(message, error),
});

/**
 * Gives the page's account what the guests merged into it left, before the page reads any of it and after the account's
 * settings are in (`OptionSettingsSync.reconcile`). Never rejects: what fails stays with the guest for the next visit.
 */
export async function takeOverLinkedGuests(deps: Partial<LinkedGuestDeps> = {}): Promise<void> {
  const account = currentLibraryOwner();
  if (!account?.startsWith('account-')) return;
  const all = { ...defaultDeps(), ...deps };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, START_WAIT_MS);
  });
  const work = (async () => {
    const guests = await readLinkedGuests(account, all).catch((error: unknown) => {
      all.warn('The guests merged into the account could not be read', error);
      return [];
    });
    for (const guest of guests) {
      if (accountOwner(guest.subject) !== account) await takeOverGuest(guest, account, all);
    }
  })();
  await Promise.race([work, waited]);
  clearTimeout(timer);
}

async function takeOverGuest(linked: LinkedGuest, account: string, deps: LinkedGuestDeps): Promise<void> {
  const guest = accountOwner(linked.subject);
  /** Runs one part. The others do not depend on it. */
  const part = async (what: string, action: () => Promise<void>): Promise<void> => {
    try {
      await action();
    } catch (error) {
      deps.warn(`${what} of a guest could not be moved to the account`, error);
    }
  };
  await Promise.all([
    part('The waiting plays', () => deps.movePlays(guest, account)),
    ...Object.entries(deps.databases).map(([name, move]) => part(`The database ${name}`, () => move(guest))),
    part('The library', () => takeOverLibrary(linked, account, deps)),
  ]);
}

async function takeOverLibrary(
  { subject, hasCopy }: LinkedGuest,
  account: string,
  deps: LinkedGuestDeps,
): Promise<void> {
  const { storage } = deps;
  // Blocked storage has none of it, and could not hold what the server has.
  if (storage === undefined) return;
  const values = valuesOf(accountOwner(subject), storage);
  // Without the server's copy the one here still moves, and the next visit asks again.
  const copy: GuestCopy | undefined = hasCopy
    ? await readGuestCopy(subject, account, deps).catch((error: unknown) => {
        deps.warn('The server’s copy of a guest could not be read', error);
        return undefined;
      })
    : {};
  const here = guestDocument(values, storage);
  const documents = [here, copy?.settings].filter((document) => document !== undefined);
  const taken = documents.length === 0 ? { here: true, there: true } : await deps.settings.takeOverGuests(documents);
  // The rest stands for the favourites and the sources, so it waits with them.
  if (!taken.here || currentLibraryOwner() !== account) return;
  await Promise.all(values.map((value) => moveValue(value, storage)));
  if (copy === undefined) return;
  if (copy.membership !== undefined) {
    await store(storage, storageKey('be-music.library-membership'), (account) =>
      withGuestMembership(account, copy.membership),
    );
    if (!(await deps.syncMembership())) return;
  }
  if (taken.there && (copy.settings !== undefined || copy.membership !== undefined))
    await request(guestPath(subject), account, deps, 'DELETE');
}

/** Gives the account a value of the guest's as the registry says, and removes the guest's once it is stored. */
async function moveValue({ name, detail, key }: OwnedValue, storage: PlayerStorage): Promise<void> {
  const text = storage.getItem(key);
  if (text === null || isNewer(name, text)) return;
  const stored: StoredKey = LOCAL_STORAGE[name];
  const merge = stored.scope === 'account' ? stored.guest : 'drop';
  const own = storageKey(name as StoragePrefix, detail);
  if (merge === 'add') await store(storage, own, (account) => ADD[name as AddedName](account, text));
  else if (merge === 'keep') await store(storage, own, (account) => account ?? text);
  storage.removeItem(key);
}

/** Makes `edit` to the text stored under `key`, in turn with the other tabs. Rejects where storage did not take it. */
async function store(storage: PlayerStorage, key: StorageKey, edit: (text: string | null) => string): Promise<void> {
  let value = storage.getItem(key);
  // What cannot be read fails here, with nothing left to write.
  if (edit(value) === value) return;
  const shared = new SharedStore({
    key,
    storage: () => storage,
    read: (text) => {
      value = text;
    },
    write: () => value!,
  });
  shared.change(() => {
    value = edit(value);
  });
  shared.save();
  await new Promise<void>((resolve) => shared.whenSaved(resolve));
  if (storage.getItem(key) !== value) throw new Error(`the browser did not store ${key}`);
}

function isNewer(name: StorageName, text: string): boolean {
  const { document } = LOCAL_STORAGE[name];
  return document !== 'none' && isFromNewerPlayer(text, document);
}

/** The guest's settings in this browser. Its lists have keys of their own, which are written first. */
function guestDocument(values: readonly OwnedValue[], storage: PlayerStorage): OptionSettingsDocument | undefined {
  const textOf = (name: StorageName): string | null => {
    const key: StorageKey | undefined = values.find((value) => value.name === name)?.key;
    return key === undefined ? null : storage.getItem(key);
  };
  const document = parseOptionSettingsDocument(textOf(OPTION_SETTINGS_STORAGE_KEY));
  const lists: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(LIST_FIELDS) as [StorageName, keyof RawOptionSettings][]) {
    try {
      const list: unknown = JSON.parse(textOf(name) ?? 'null');
      if (typeof list === 'object' && list !== null) lists[field] = list;
    } catch {
      // The document has the list as well.
    }
  }
  if (document === undefined && Object.keys(lists).length === 0) return undefined;
  return { version: 0, updatedAt: document?.updatedAt ?? 0, settings: { ...document?.settings, ...lists } };
}

/** The setting each list of the Options document has a key of its own for. */
type ListName = {
  [Name in StorageName]: (typeof LOCAL_STORAGE)[Name] extends { guest: 'settings' } ? Name : never;
}[StorageName];
const LIST_FIELDS: Readonly<Record<Exclude<ListName, typeof OPTION_SETTINGS_STORAGE_KEY>, keyof RawOptionSettings>> = {
  'be-music.favorites': 'favorites',
  'be-music.course-table-urls': 'courseTableURLs',
  'be-music.course-table-removed-defaults': 'removedDefaultCourseTableURLs',
  'be-music.bemuse-server-urls': 'bemuseServerURLs',
  'be-music.external-sources': 'externalSources',
};

/** A guest merged into the account. */
interface LinkedGuest {
  readonly subject: string;
  /** Whether the server keeps something of theirs. */
  readonly hasCopy: boolean;
}

/** The guests Accounts has merged into the account. Throws where the server does not say. */
async function readLinkedGuests(account: string, deps: LinkedGuestDeps): Promise<readonly LinkedGuest[]> {
  const answer = (await (await request('', account, deps, 'GET')).json()) as { guests?: unknown; copies?: unknown };
  const { guests, copies } = answer;
  if (!Array.isArray(guests) || !Array.isArray(copies)) throw new Error('the answer names no guests');
  return guests
    .filter((guest): guest is string => typeof guest === 'string' && guest !== '')
    .map((subject) => ({ subject, hasCopy: copies.includes(subject) }));
}

const guestPath = (subject: string): string => `/${encodeURIComponent(subject)}`;

/** What the server has of the guest. Throws where it does not say. */
async function readGuestCopy(subject: string, account: string, deps: LinkedGuestDeps): Promise<GuestCopy> {
  const response = await request(guestPath(subject), account, deps, 'GET');
  if (response.status === 204) return {};
  const { settings, membership } = (await response.json()) as { settings?: unknown; membership?: unknown };
  const document = parseOptionSettingsDocument(JSON.stringify(settings ?? null));
  if (settings && document === undefined) throw new Error('a newer version stored it');
  return {
    ...(document === undefined ? {} : { settings: document }),
    ...(membership ? { membership } : {}),
  };
}

/** Asks `path` under {@link LINKED_GUESTS_PATH}, for the page's account alone. */
async function request(
  path: string,
  account: string,
  { fetch: doFetch }: LinkedGuestDeps,
  method: 'GET' | 'DELETE',
): Promise<Response> {
  const response = await doFetch(LINKED_GUESTS_PATH + path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'be-music-library-owner': account },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}
