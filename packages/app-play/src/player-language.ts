// The language the player shows: `?lang=` first, then the one picked here before, then the browser's, in the same order
// as the service pages. A pick in the header, Options or Help is kept for the next visit.
import { isLocale, resolveLocale } from '@be-music/service-web-theme';
import { setPlayerLang, type PlayerLang } from './player-copy.ts';
import { defaultStorage, type PlayerStorage } from './player-storage.ts';
import { storageKey } from './services/library-owner.ts';

/** `localStorage` key of the language picked in this browser. */
export const PLAYER_LANGUAGE_STORAGE_KEY = 'be-music.lang';

/** Apply a language picked in the header, Options or Help and remember it for the next visit. */
export function applyPlayerLanguage(lang: PlayerLang): void {
  storePlayerLanguage(lang);
  setPlayerLang(lang);
}

/** The query parameter that picks a language, as on the service pages. */
const LANGUAGE_PARAM = 'lang';

/** The language picked before, or nothing when none was or storage is blocked. */
export function readStoredPlayerLanguage(
  storage: Pick<PlayerStorage, 'getItem'> | undefined = defaultStorage(),
): PlayerLang | undefined {
  try {
    const value = storage?.getItem(storageKey(PLAYER_LANGUAGE_STORAGE_KEY));
    return isLocale(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Keeps a picked language for the next visit; blocked storage keeps it for this visit only. */
export function storePlayerLanguage(
  lang: PlayerLang,
  storage: Pick<PlayerStorage, 'setItem'> | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(storageKey(PLAYER_LANGUAGE_STORAGE_KEY), lang);
  } catch {
    // Private mode or a full quota.
  }
}

/** The language a visit starts in without `?lang=`. `languages` are the browser's, most wanted first. */
export function initialPlayerLanguage(stored: PlayerLang | undefined, languages: readonly string[]): PlayerLang {
  return resolveLocale({ cookie: stored, acceptLanguage: languages.join(',') });
}

/**
 * Takes `?lang=` as a pick: the language it names, and the address without it, so a reload keeps a later pick. Nothing
 * when the address names no language the player has.
 */
export function takeLanguageLink(href: string): { lang: PlayerLang; href: string } | undefined {
  const url = new URL(href);
  const lang = url.searchParams.get(LANGUAGE_PARAM);
  if (!isLocale(lang)) return undefined;
  url.searchParams.delete(LANGUAGE_PARAM);
  return { lang, href: url.href };
}

/** Settles the language this page starts in, keeping the one `?lang=` picked and taking it out of the address. */
export function startPlayerLanguage(): PlayerLang {
  const picked = takeLanguageLink(window.location.href);
  if (picked !== undefined) {
    storePlayerLanguage(picked.lang);
    window.history.replaceState(window.history.state, '', picked.href);
    return picked.lang;
  }
  return initialPlayerLanguage(readStoredPlayerLanguage(), navigator.languages);
}
