import type { RegistryLibraryBinding } from './library.ts';

/** Bindings of the Scoreboard Worker (see `cloudflare.config.ts`). */
export interface Env {
  /** These switches affect HTML pages only. The APIs remain available. */
  SHOW_EVENTS?: string;
  SHOW_COURSE_RUNS?: string;
  /** Offers the import of LR2 and beatoraja reference scores and shows them on chart pages when set to `true`. */
  SHOW_REFERENCE_SCORES?: string;
  SHOW_TABLE_PROGRESS?: string;
  /** Opt in to the external chart API and the hosted API documentation. */
  ENABLE_PUBLIC_API?: string;
  BUILD_TIMESTAMP?: string;
  BUILD_REVISION?: string;
  AUTH_ISSUER?: string;
  PUBLIC_ORIGIN?: string;
  /** The web player's origin, for the header's Play link and the footer. Unset, it follows this host (`playerAppHref`). */
  PLAY_ORIGIN?: string;
  OIDC_CLIENT_ID?: string;
  /** The site domain of the shared sign-in state (`@be-music/service-auth-client/shared-sign-in`). */
  SHARED_SIGN_IN_DOMAIN?: string;
  SESSION_SECRET?: string;
  API_AUDIENCE?: string;
  DB: D1Database;
  ACCOUNTS?: Pick<Fetcher, 'fetch'>;
  /**
   * The Registry's `RegistryLibrary` entrypoint: the player's library goes through it (src/library.ts), and the chart
   * and course pages ask it where to get a chart (ADR 0055). Without it those pages leave the Registry out.
   */
  REGISTRY?: RegistryLibraryBinding;
  /** The Registry's origin, for the links to it. Unset, it follows this host (`registryOrigin` in src/registry.ts). */
  REGISTRY_ORIGIN?: string;
  /** Replays, chart documents and share-card images. Accounts owns avatars. */
  BLOBS: R2Bucket;
  /** Submissions per user or device and minute. Absent in tests and local runs that do not configure it. */
  SUBMIT_LIMITER?: RateLimit;
  /**
   * Reads of the web player's chart lists, per user (or address, signed out) and minute: apart from the submissions, so
   * browsing never uses them up. Absent in tests and local runs that do not configure it.
   */
  LIST_LIMITER?: RateLimit;
  MODERATOR_SUBS?: string;
  /**
   * The key pushes are signed with (`@be-music/service-notifications`, docs/services.md section 8). Unset, notifications
   * only appear under the bell.
   */
  VAPID_KEY?: string;
  RIVAL_LIMIT?: string;
  BETTER_AUTH_SECRET: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /**
   * The legacy in-Worker Better Auth origin, used only for localhost development and tests. Unset (local runs, tests),
   * each request's own origin is used, as before the services were split.
   */
  AUTH_ORIGIN?: string;
  /** Parent domain the session cookies are shared on (`be-music.app`). Unset, cookies stay on the request's host. */
  COOKIE_DOMAIN?: string;
  /** Cookie name prefix; the preview sets its own so production's parent-domain cookies never collide with it. */
  COOKIE_PREFIX?: string;
  /** Comma-separated origins allowed to call Better Auth and run passkey ceremonies, besides `AUTH_ORIGIN`. */
  TRUSTED_ORIGINS?: string;
  /** Passkey relying party ID (`be-music.app`). Unset, the auth origin's hostname. */
  PASSKEY_RP_ID?: string;
}
