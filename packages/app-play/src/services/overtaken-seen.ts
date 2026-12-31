// Which of the charts a rival passed the player on the player has seen, kept across visits: the latest passing the
// Overtaken folder listed when it was last opened, per account and judge ruleset. Later ones are marked NEW.
import { SharedMap, type SharedStorage } from '../shared-store.ts';
import { storageKey } from './library-owner.ts';

/** `localStorage` key of the latest passings seen. */
export const OVERTAKEN_SEEN_STORAGE_KEY = 'be-music.overtaken-seen';

/** Stored times by `handle ruleset`; anything malformed is left out. */
export function parseOvertakenSeen(raw: string | null | undefined): Map<string, number> {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return new Map();
    return new Map(Object.entries(value).filter((seen): seen is [string, number] => Number.isFinite(seen[1])));
  } catch {
    return new Map();
  }
}

/** The latest passings seen, by the Scoreboard's clock, in every tab; blocked storage keeps them for this visit only. */
export class OvertakenSeen {
  private readonly seen: SharedMap<number>;

  public constructor(storage: () => SharedStorage | undefined = () => globalThis.localStorage) {
    this.seen = new SharedMap({
      key: storageKey(OVERTAKEN_SEEN_STORAGE_KEY),
      storage,
      parse: parseOvertakenSeen,
      serialize: (seen) => JSON.stringify(Object.fromEntries(seen)),
    });
  }

  /** The folder was opened with `latest` its latest passing, 0 for none: what was seen before, if it was ever opened. */
  public open(handle: string, ruleset: string, latest: number): number | undefined {
    const key = `${handle} ${ruleset}`;
    const before = this.seen.current.get(key);
    if (before === undefined || latest > before) {
      this.seen.change((seen) => seen.set(key, Math.max(latest, seen.get(key) ?? 0)));
    }
    return before;
  }
}
