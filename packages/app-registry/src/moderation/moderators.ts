import type { Env } from '../env.ts';

/** The Accounts (OIDC `sub`) that moderate this Registry, from `MODERATOR_SUBS` (comma-separated). */
export function moderatorsOf(env: Env): ReadonlySet<string> {
  return new Set(
    (env.MODERATOR_SUBS ?? '')
      .split(',')
      .map((sub) => sub.trim())
      .filter((sub) => sub !== ''),
  );
}
