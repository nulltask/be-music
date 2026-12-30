// Storage data shared by settings services and the Options dialog; no UI dependencies.

/** Prefix every `localStorage` key the player writes starts with. */
export const PLAYER_STORAGE_PREFIX = 'be-music.';

type PlayerKeys = Readonly<Record<`be-music.${string}`, string>>;

/**
 * The `localStorage` keys that hold options and nothing else, with what each holds. "Reset settings" removes these, and
 * takes the options out of the Options document (`resetStoredOptions`). It touches no other key, so one that is on
 * neither list is safe, and an option kept outside the document fails the type check until its key is here.
 */
export const OPTION_STORAGE_KEYS = {
  'be-music.volumes': 'Volumes',
  'be-music.play-in-silent-mode': 'Play sound with the device in silent mode',
  'be-music.renderer': 'Renderer',
  'be-music.render-resolution': 'Render resolution',
  'be-music.skin-effects': 'Skin effects',
  'be-music.play-layout': 'Play layout',
  'be-music.worker-count': 'Background worker count',
  'be-music.play-tempo': 'Tempo settings',
  'be-music.replay-view': 'Replay view settings',
  'be-music.hi-speed': 'Initial hi-speed for the next play',
  'be-music.built-in-skin': 'The built-in skin',
  'be-music.recording-format': 'Recording format',
  'be-music.compressor-tuning': 'Audio compressor tuning',
  'be-music.skin-settings': 'Skin settings',
  'be-music.lr2-skin-config': 'What you picked for each LR2 skin: options, files and offsets',
  'be-music.bga-camera': 'The camera shown in the BGA frame',
} as const satisfies PlayerKeys;

export type OptionStorageKey = keyof typeof OPTION_STORAGE_KEYS;

/** The other keys, which a settings reset keeps: the library, the favourites, the records and what the player has seen. */
export const DATA_STORAGE_KEYS = {
  // It holds the lists of the library and the favourites as well, so a reset takes the options out of it.
  'be-music.option-settings': 'Every Options dialog setting',
  'be-music.settings-acknowledged': 'The settings as the server last acknowledged them',
  'be-music.settings-reset-pending': 'Settings reset pending server sync',
  'be-music.local-only': 'Whether this browser stays local, without an account or the online catalogs',
  'be-music.lang': 'The language picked in the header or Help',
  'be-music.chart-best-records': 'Best records of each chart, per judge ruleset',
  'be-music.dan-ranks': 'The dan ranks you passed',
  'be-music.player-totals': 'How many plays, clears and judgments you have made, and how long you have played',
  'be-music.favorites': 'The tracks, charts and courses you marked as favorites',
  'be-music.chart-level-edits': 'The difficulty and level you gave a chart',
  'be-music.table-chart-picks': 'The chart you picked for each entry of a difficulty table',
  'be-music.course-table-urls': 'Difficulty tables whose courses are imported on load',
  'be-music.course-table-removed-defaults': 'The well-known difficulty tables you removed',
  'be-music.bemuse-server-urls': 'The Bemuse servers you registered',
  'be-music.external-sources': 'The external catalogs and manifests you registered',
  'be-music.library-membership': 'What you left out of the library, and the folders you subscribed to',
  'be-music.kept-registry-charts': 'Registry charts you favorited or played, so they stay listed',
  'be-music.withdrawn-registry-charts': 'Kept Registry charts whose release is no longer delivered',
  'be-music.bemuse-chunk-cache': 'The Bemuse song files kept on this device',
  'be-music.bemuse-proxied-origins': 'Bemuse servers reached through the proxy',
  'be-music.select-position': 'Last position on the select screen, restored on your next visit',
  'be-music.overtaken-seen': 'The latest rival record the Overtaken folder showed, to mark newer ones NEW',
  'be-music.silent-mode-hint-seen': 'The silent-mode hint was shown',
  'be-music.start-account-state': 'The account state the start card last showed, to shape its loading placeholder',
} as const satisfies PlayerKeys;

/** Minimal storage surface, so tests can hand in a stub and blocked storage can throw. */
export interface PlayerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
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
  for (const key of Object.keys(OPTION_STORAGE_KEYS)) {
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
