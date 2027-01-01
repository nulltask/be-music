// The registry of what the player keeps in the browser: every `localStorage` key, IndexedDB database and cache, with what
// it holds, whose it is and its version. A stored value is named only through it (`storageKey` and `openPlayerDatabase`
// of `services/library-owner.ts`, `CacheName` below), so a new one says all three here first. No UI dependencies.

/**
 * Whose a stored value is: the account's, kept apart for each owner of this browser (`services/library-owner.ts`), or
 * the device's, which every account on it shares.
 */
export type StorageScope = 'account' | 'device';

/** The version a stored document is stamped with (docs/versioning.md). */
export interface DocumentVersion {
  readonly version: number;
  /** The first stable version. A number below it, {@link version} apart, was in use before versions started at 0. */
  readonly firstStable: number;
}

/**
 * What becomes of a guest's value once Accounts has merged the guest into the account (`services/linked-guests.ts`):
 *
 * - `'add'`: it holds what the player collected, which joins the account's.
 * - `'keep'`: a single choice. The account's stays, and the guest's is used where the account has none.
 * - `'settings'`: the Options document, or a list it holds as well. The lists join the account's, and the options are
 *   used where the account has no document.
 * - `'drop'`: how far the guest's document was synced, which says nothing of the account's.
 */
export type GuestMerge = 'add' | 'keep' | 'settings' | 'drop';

/** What the registry says of a `localStorage` key. */
export type StoredKey = {
  readonly holds: string;
  /** `'none'` for a value without a stamp, whose reader checks its shape alone. */
  readonly document: DocumentVersion | 'none';
} & ({ readonly scope: 'device' } | { readonly scope: 'account'; readonly guest: GuestMerge });

/** A name that ends in `:` stands for one key per thing, which what follows it names. */
type StoredKeys<Scope extends StorageScope = StorageScope> = Readonly<
  Record<`be-music.${string}`, StoredKey & { readonly scope: Scope }>
>;

/**
 * The keys that hold options and nothing else, all of the device. "Reset settings" removes these, and takes the options
 * out of the Options document (`resetStoredOptions`). It touches no other key.
 */
export const OPTION_STORAGE_KEYS = {
  'be-music.volumes': { holds: 'Volumes', scope: 'device', document: 'none' },
  'be-music.play-in-silent-mode': {
    holds: 'Play sound with the device in silent mode',
    scope: 'device',
    document: 'none',
  },
  'be-music.renderer': { holds: 'Renderer', scope: 'device', document: 'none' },
  'be-music.render-resolution': { holds: 'Render resolution', scope: 'device', document: 'none' },
  'be-music.skin-effects': { holds: 'Skin effects', scope: 'device', document: 'none' },
  'be-music.play-layout': { holds: 'Play layout', scope: 'device', document: 'none' },
  'be-music.worker-count': { holds: 'Background worker count', scope: 'device', document: 'none' },
  'be-music.play-tempo': { holds: 'Tempo settings', scope: 'device', document: 'none' },
  'be-music.replay-view': { holds: 'Replay view settings', scope: 'device', document: 'none' },
  'be-music.hi-speed': { holds: 'Initial hi-speed for the next play', scope: 'device', document: 'none' },
  'be-music.built-in-skin': { holds: 'The built-in skin', scope: 'device', document: 'none' },
  'be-music.recording-format': { holds: 'Recording format', scope: 'device', document: 'none' },
  'be-music.compressor-tuning': { holds: 'Audio compressor tuning', scope: 'device', document: 'none' },
  'be-music.skin-settings': { holds: 'Skin settings', scope: 'device', document: { version: 0, firstStable: 2 } },
  'be-music.lr2-skin-config': {
    holds: 'What you picked for each LR2 skin: options, files and offsets',
    scope: 'device',
    document: { version: 0, firstStable: 2 },
  },
  'be-music.bga-camera': { holds: 'The camera shown in the BGA frame', scope: 'device', document: 'none' },
} as const satisfies StoredKeys<'device'>;

export type OptionStorageKey = keyof typeof OPTION_STORAGE_KEYS;

/** The other keys, which a settings reset keeps: the library, the favourites, the records and what the player has seen. */
export const DATA_STORAGE_KEYS = {
  // It holds the lists of the library and the favourites as well, so a reset takes the options out of it.
  'be-music.option-settings': {
    holds: 'Every Options dialog setting',
    scope: 'account',
    guest: 'settings',
    document: { version: 0, firstStable: 2 },
  },
  'be-music.settings-acknowledged': {
    holds: 'The settings as the server last acknowledged them',
    scope: 'account',
    guest: 'drop',
    document: { version: 0, firstStable: 2 },
  },
  'be-music.settings-reset-pending': {
    holds: 'Settings reset pending server sync',
    scope: 'account',
    guest: 'drop',
    document: { version: 0, firstStable: 2 },
  },
  'be-music.local-only': {
    holds: 'Whether this browser stays local, without an account or the online catalogs',
    scope: 'device',
    document: 'none',
  },
  'be-music.lang': { holds: 'The language picked in the header or Help', scope: 'device', document: 'none' },
  'be-music.chart-best-records': {
    holds: 'Best records of each chart, per judge ruleset',
    scope: 'device',
    document: { version: 0, firstStable: 4 },
  },
  'be-music.dan-ranks': {
    holds: 'The dan ranks you passed',
    scope: 'device',
    document: { version: 0, firstStable: 1 },
  },
  'be-music.player-totals': {
    holds: 'How many plays, clears and judgments you have made, and how long you have played',
    scope: 'device',
    document: { version: 0, firstStable: 1 },
  },
  'be-music.favorites': {
    holds: 'The tracks, charts and courses you marked as favorites',
    scope: 'account',
    guest: 'settings',
    document: 'none',
  },
  'be-music.chart-level-edits': {
    holds: 'The difficulty and level you gave a chart',
    scope: 'device',
    document: 'none',
  },
  'be-music.table-chart-picks': {
    holds: 'The chart you picked for each entry of a difficulty table',
    scope: 'account',
    guest: 'add',
    document: 'none',
  },
  'be-music.course-table-urls': {
    holds: 'Difficulty tables whose courses are imported on load',
    scope: 'account',
    guest: 'settings',
    document: 'none',
  },
  'be-music.course-table-removed-defaults': {
    holds: 'The former default difficulty tables your list lacks',
    scope: 'account',
    guest: 'settings',
    document: 'none',
  },
  'be-music.bemuse-server-urls': {
    holds: 'The Bemuse servers you registered',
    scope: 'account',
    guest: 'settings',
    document: 'none',
  },
  'be-music.external-sources': {
    holds: 'The external catalogs and manifests you registered',
    scope: 'account',
    guest: 'settings',
    document: 'none',
  },
  'be-music.library-membership': {
    holds: 'What you left out of the library, and the folders you subscribed to',
    scope: 'account',
    guest: 'add',
    document: 'none',
  },
  'be-music.kept-registry-charts': {
    holds: 'Registry charts you favorited or played, so they stay listed',
    scope: 'account',
    guest: 'add',
    document: 'none',
  },
  'be-music.withdrawn-registry-charts': {
    holds: 'Kept Registry charts whose release is no longer delivered',
    scope: 'account',
    guest: 'add',
    document: 'none',
  },
  'be-music.bemuse-chunk-cache': {
    holds: 'The Bemuse song files kept on this device',
    scope: 'device',
    document: 'none',
  },
  'be-music.bemuse-proxied-origins': {
    holds: 'Bemuse servers reached through the proxy',
    scope: 'device',
    document: 'none',
  },
  'be-music.select-position': {
    holds: 'Last position on the select screen, restored on your next visit',
    scope: 'account',
    guest: 'keep',
    document: 'none',
  },
  'be-music.overtaken-seen': {
    holds: 'The latest rival record the Overtaken folder showed, to mark newer ones NEW',
    scope: 'device',
    document: 'none',
  },
  'be-music.silent-mode-hint-seen': { holds: 'The silent-mode hint was shown', scope: 'device', document: 'none' },
  'be-music.start-account-state': {
    holds: 'The account state the start card last showed, to shape its loading placeholder',
    scope: 'device',
    document: 'none',
  },
  'be-music.source-added:': {
    holds: 'When you added a source, by a hash of its URL',
    scope: 'account',
    guest: 'keep',
    document: 'none',
  },
  'be-music.discovery:': {
    holds: 'What you chose of a Registry’s offer, by its origin',
    scope: 'account',
    guest: 'add',
    document: 'none',
  },
} as const satisfies StoredKeys;

/** Every `localStorage` key of the player. */
export const LOCAL_STORAGE = { ...OPTION_STORAGE_KEYS, ...DATA_STORAGE_KEYS };

export type StorageName = keyof typeof LOCAL_STORAGE;
/** A name that needs what it is for behind it. */
export type StoragePrefix = Extract<StorageName, `${string}:`>;

declare const registered: unique symbol;

/** A `localStorage` key as it is stored. Only `storageKey` (`services/library-owner.ts`) makes one, from its name here. */
export type StorageKey = string & { readonly [registered]: 'key' };

/**
 * Whether `text` is a document a newer player wrote, which this one can neither read nor write over: a tab of an earlier
 * build is still open beside it, or a deploy was rolled back. A retired number, in use before versions started at 0, is
 * not newer: its data stays unread, and the next save takes its place.
 */
export function isFromNewerPlayer(text: string | null | undefined, document: DocumentVersion): boolean {
  // A document is written with its version first, and the records are too large to parse for the number alone.
  if (!text || text.startsWith(`{"version":${document.version},`)) return false;
  try {
    const { version } = JSON.parse(text) as { version?: unknown };
    return typeof version === 'number' && version > document.version && version >= document.firstStable;
  } catch {
    return false;
  }
}

/** What the registry says of an IndexedDB database. */
type PlayerDatabase = {
  readonly holds: string;
  /** The version it opens at, raised to add a store. */
  readonly version: number;
  /** What stamps its records: a version, the build, `player-browser` with the version of what it measured, or nothing. */
  readonly records: number | 'build' | 'player-browser' | 'none';
  /** What each of its stores holds. */
  readonly stores: Readonly<Record<string, string>>;
} & (
  | { readonly scope: 'device' }
  // No database holds a single choice.
  | { readonly scope: 'account'; readonly guest: 'add' }
);

/** Every IndexedDB database of the player. */
export const DATABASES = {
  'be-music': {
    holds: 'Courses you made',
    scope: 'device',
    version: 1,
    records: 0,
    stores: { courses: 'Saved courses' },
  },
  'be-music-registry-courses': {
    holds: 'Courses you added from the Be-Music Registry',
    scope: 'device',
    version: 1,
    records: 0,
    stores: { courses: 'Each Course’s kept revision, by its Registry and Course ID' },
  },
  'be-music-recent-plays': {
    holds: 'Charts and courses you played or opened lately',
    scope: 'account',
    guest: 'add',
    version: 1,
    records: 0,
    stores: {
      plays: 'The newest 200 charts, with the title, artist, key mode and level each row showed',
      courses: 'The newest 200 courses, with their stages and rules',
    },
  },
  'be-music-replays': {
    holds: 'Replay history and slots',
    scope: 'device',
    version: 2,
    records: 0,
    stores: {
      replaySlots: 'Replay history and slot selections',
      replaySlotData: 'Replay files, gzip-compressed',
      meta: 'Storage revision',
    },
  },
  'be-music-charts': {
    holds: 'Parsed charts, so a folder dropped again loads faster',
    scope: 'device',
    version: 1,
    records: 'build',
    stores: {
      parsedCharts: 'Each chart’s parse result, by the SHA-256 of its file',
      meta: 'The build that parsed them',
    },
  },
  'be-music-scoreboard-outbox': {
    holds: 'Plays waiting to be submitted to the Scoreboard, and the bests it has',
    scope: 'device',
    version: 2,
    records: 0,
    stores: {
      plays: 'Each play as it is submitted: its replay and chart documents',
      bests: 'The best EX-SCORE the Scoreboard has taken, by account, ruleset, ranking and chart',
    },
  },
  'be-music-loudness': {
    holds: 'Loudness measurements, so a chart is analyzed once for loudness normalization',
    scope: 'device',
    version: 1,
    records: 'player-browser',
    stores: { measurements: 'Each chart mix’s loudness and true peak, by a hash of its sounds and samples' },
  },
  'be-music-folders': {
    holds: 'Folders you opened or dropped, to open them again on the next visit',
    scope: 'device',
    version: 1,
    records: 'none',
    stores: { folders: 'The remembered folders' },
  },
  'be-music-folder-snapshots': {
    holds: 'Cached folder contents for faster chart listings',
    scope: 'device',
    version: 1,
    records: 0,
    stores: {
      folders: 'The folders that have a snapshot',
      snapshots: 'Each folder’s file listing, and the size, modification time and parse key of its chart files',
    },
  },
} as const satisfies Readonly<Record<`be-music${string}`, PlayerDatabase>>;

export type DatabaseName = keyof typeof DATABASES;

/** What the registry says of a cache of Cache Storage. */
interface PlayerCache {
  readonly holds: string;
  readonly scope: 'device';
  /** What follows the name: a number, the version of the build or package that fills the cache, or nothing. */
  readonly version: number | 'build' | 'none';
}

/** Every cache of the player. What a cache of another version held is fetched again. */
export const CACHES = {
  'be-music-play-shell-': { holds: 'The page and its assets', scope: 'device', version: 'build' },
  'be-music-play-ffmpeg-core-': { holds: 'The ffmpeg.wasm core', scope: 'device', version: 'build' },
  'be-music-play-fonts-v': { holds: 'The UI fonts', scope: 'device', version: 0 },
  'be-music-play-soundfont-v': { holds: 'The default SoundFont', scope: 'device', version: 0 },
  'be-music-remote-v': { holds: 'Files read from other sites', scope: 'device', version: 0 },
  'be-music-bemuse-chunks': { holds: 'Bemuse song files', scope: 'device', version: 'none' },
} as const satisfies Readonly<Record<`be-music-${string}`, PlayerCache>>;

type CacheNameOf<Name extends string, Version> = Version extends number
  ? `${Name}${Version}`
  : Version extends 'build'
    ? `${Name}${string}`
    : Name;

/** The name a cache is opened by. */
export type CacheName = {
  [N in keyof typeof CACHES]: CacheNameOf<N, (typeof CACHES)[N]['version']>;
}[keyof typeof CACHES];

/**
 * Cache Storage as the player uses it: by the names of the registry alone. A type, since the service worker can import no
 * code the page loads as well (`scripts/service-worker-plugin.ts`).
 */
export interface PlayerCaches {
  open(name: CacheName): Promise<Cache>;
}

/**
 * `localStorage` as the player uses it: by the keys of the registry alone. Tests hand in a stub, and blocked storage can
 * throw.
 */
export interface PlayerStorage {
  getItem(key: StorageKey): string | null;
  setItem(key: StorageKey, value: string): void;
  removeItem(key: StorageKey): void;
  readonly length: number;
  key(index: number): string | null;
}

export function defaultStorage(): PlayerStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** Removes the keys that hold options alone; returns how many there were. */
export function clearOptionKeys(storage: PlayerStorage | undefined): number {
  let removed = 0;
  // A key of the device is stored under its name.
  for (const key of Object.keys(OPTION_STORAGE_KEYS) as StorageKey[]) {
    try {
      if (!storage || storage.getItem(key) === null) continue;
      storage.removeItem(key);
      removed++;
    } catch {
      // Keep going: one blocked key shouldn't stop the rest.
    }
  }
  return removed;
}
