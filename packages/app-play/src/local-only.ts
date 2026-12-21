// A separate device preference: deciding whether to contact the account service cannot require a session.
import { LOCAL_ONLY_KEY } from './services/library-owner.ts';
export const localOnly = (() => {
  try {
    return globalThis.localStorage?.getItem(LOCAL_ONLY_KEY) === '1';
  } catch {
    return false;
  }
})();

if (localOnly && typeof document !== 'undefined') {
  // Also cover requests from dependencies that captured fetch before the player started.
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = `connect-src blob: data: ${location.origin}/assets/; img-src blob: data: 'self'; media-src blob: data: 'self'; font-src data: 'self'`;
  document.head.append(policy);
}
