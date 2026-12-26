// Which of the charts a rival passed the player on the player has seen, kept across visits: the latest passing the
// Overtaken folder listed when it was last opened, per account and judge ruleset. Later ones are marked NEW.

import { renameLegacyRuleset } from '@be-music/player-engine/ruleset';

/** `localStorage` key of the latest passings seen. */
export const OVERTAKEN_SEEN_STORAGE_KEY = 'be-music.overtaken-seen';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Stored times by `handle ruleset`; anything malformed is left out. */
export function parseOvertakenSeen(raw: string | null | undefined): Map<string, number> {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return new Map();
    return new Map(
      Object.entries(value)
        .filter((seen): seen is [string, number] => Number.isFinite(seen[1]))
        .map(([key, latest]) => {
          const at = key.lastIndexOf(' ') + 1;
          return [key.slice(0, at) + renameLegacyRuleset(key.slice(at)), latest];
        }),
    );
  } catch {
    return new Map();
  }
}

/** The latest passings seen, by the Scoreboard's clock; blocked storage keeps them for this visit only. */
export class OvertakenSeen {
  private readonly seen: Map<string, number>;
  private readonly storage: () => Store | undefined;

  public constructor(storage: () => Store | undefined = () => globalThis.localStorage) {
    this.storage = storage;
    this.seen = parseOvertakenSeen(this.attempt((store) => store.getItem(OVERTAKEN_SEEN_STORAGE_KEY)));
  }

  /** The folder was opened with `latest` its latest passing, 0 for none: what was seen before, if it was ever opened. */
  public open(handle: string, ruleset: string, latest: number): number | undefined {
    const key = `${handle} ${ruleset}`;
    const before = this.seen.get(key);
    if (before === undefined || latest > before) {
      this.seen.set(key, latest);
      this.attempt((store) => store.setItem(OVERTAKEN_SEEN_STORAGE_KEY, JSON.stringify(Object.fromEntries(this.seen))));
    }
    return before;
  }

  private attempt<T>(use: (store: Store) => T): T | undefined {
    try {
      const store = this.storage();
      return store === undefined ? undefined : use(store);
    } catch {
      return undefined; // Private mode or a full quota.
    }
  }
}
