// A separate device preference: deciding whether to contact the account service cannot require a session.
import type { PlayerStorage } from './player-storage.ts';
import { storageKey } from './services/library-owner.ts';

const LOCAL_ONLY_KEY = 'be-music.local-only';

export const localOnly = (() => {
  try {
    const storage: PlayerStorage | undefined = globalThis.localStorage;
    return storage?.getItem(storageKey(LOCAL_ONLY_KEY)) === '1';
  } catch {
    return false;
  }
})();

/** Keeps the choice for the next time the page opens. Throws where storage refuses it, for the control to say so. */
export function storeLocalOnly(on: boolean): void {
  const storage: PlayerStorage = localStorage;
  storage.setItem(storageKey(LOCAL_ONLY_KEY), on ? '1' : '0');
}

if (localOnly && typeof document !== 'undefined') {
  // Also cover requests from dependencies that captured fetch before the player started.
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = `connect-src blob: data: ${location.origin}/assets/; img-src blob: data: 'self'; media-src blob: data: 'self'; font-src data: 'self'`;
  document.head.append(policy);
}
