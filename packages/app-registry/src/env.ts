/** Bindings of the Registry Worker (see `cloudflare.config.ts`). */
export interface Env {
  /** Opt in to the course, dan certification and difficulty table pages. */
  SHOW_COURSES_AND_TABLES?: string;
  /** Opt in to the registration archive pages and controls. */
  SHOW_REGISTRATION_ARCHIVE?: string;
  BUILD_TIMESTAMP?: string;
  BUILD_REVISION?: string;
  DB: D1Database;
  /** Uploads before the scan. */
  STAGING?: R2Bucket;
  /** Private blobs of drafts and releases; the Delivery Worker serves the published ones. */
  ARTIFACTS?: R2Bucket;
  ACCOUNTS?: Pick<Fetcher, 'fetch'>;
  /** Preparations that run at once in all, a positive integer (`src/prepare/slots.ts`); 4 when unset. */
  PREPARES_IN_TOTAL?: string;
  /** Preparations of one Publisher that run at once, a positive integer (`src/prepare/slots.ts`); 2 when unset. */
  PREPARES_PER_PUBLISHER?: string;
  /** `preview` keeps every response out of search engines (`X-Robots-Tag`, docs/services.md section 2.1). */
  REGISTRY_ENVIRONMENT?: string;
  AUTH_ISSUER?: string;
  PUBLIC_ORIGIN?: string;
  /** Public event packages, by comma-separated package ID. */
  DISCOVERY_EVENT_PACKAGES?: string;
  /**
   * The HTTPS origin that serves published files (docs/registry-spec.md section 4.6), routed to the delivery handler
   * of this Worker. Unset, the Registry's own host serves them under `/releases/`.
   */
  USER_CONTENT_ORIGIN?: string;
  OIDC_CLIENT_ID?: string;
  /** The site domain of the shared sign-in state (`@be-music/service-auth-client/shared-sign-in`). */
  SHARED_SIGN_IN_DOMAIN?: string;
  API_AUDIENCE?: string;
  SESSION_SECRET?: string;
  /**
   * The conversion Container's Durable Objects (`src/convert/converter-object.ts` or `src/convert/container.ts`, as
   * `cloudflare.config.ts` chooses); without it nothing is converted.
   */
  CONVERTER?: import('./convert/converter.ts').ConverterNamespace;
  /**
   * The video Container's Durable Objects (`src/convert/video-converter-object.ts` or `src/convert/video-container.ts`);
   * without it no video is converted.
   */
  VIDEO_CONVERTER?: import('./convert/converter.ts').VideoConverterNamespace;
  /** The relays of R2 calls (`src/storage/relay.ts`); without them a job makes every R2 call itself. */
  BLOB_RELAY?: import('./storage/relay.ts').BlobRelayNamespace;
  /** The Workflow that runs jobs (`src/jobs/workflow.ts`); without it a job runs in the Worker that queued it. */
  JOB_WORKFLOW?: Workflow<import('./jobs/workflow.ts').JobWorkflowParams>;
  /** The Accounts (OIDC `sub`, comma-separated) that moderate reports and take Releases down. */
  MODERATOR_SUBS?: string;
  /**
   * The key pushes are signed with (`@be-music/service-notifications`, docs/services.md section 8). Unset, notifications
   * only appear under the bell. `cloudflare.config.ts` does not declare it, as a deploy needs every secret it declares.
   */
  VAPID_KEY?: string;
  /**
   * The Scoreboard's `ScoreboardCharts` entrypoint: the chart fingerprints of charts the Registry does not host, for
   * Course stages (docs/registry-spec.md section 3.7), and the chartsets and play counts the public pages show (ADR
   * 0055). Without it only the Registry's own charts are found, and the pages show neither.
   */
  SCOREBOARD?: import('./courses/resolve.ts').ScoreboardChartsBinding;
  /** The Scoreboard's origin, for the links to its pages. Unset, it follows this host (`src/http/scoreboard-origin.ts`). */
  SCOREBOARD_ORIGIN?: string;
  /**
   * Rate limits (docs/registry-spec.md section 10, `src/http/rate-limit.ts`): upload sessions, publications, reports and
   * searches per Account or, signed out, per address. Unbound, nothing is limited.
   */
  UPLOAD_LIMITER?: RateLimit;
  PUBLISH_LIMITER?: RateLimit;
  REPORT_LIMITER?: RateLimit;
  SEARCH_LIMITER?: RateLimit;
  DRAFT_LIMITER?: RateLimit;
  RETRY_LIMITER?: RateLimit;
  /**
   * Local development only (`.dev.vars`, never `cloudflare.config.ts`): the Account every request to a loopback host
   * is signed in as, so the author pages work without Accounts running (`localDeveloper` in `src/auth.ts`).
   */
  DEV_ACCOUNT_SUB?: string;
  /** The version of the terms uploaders accept; `DEFAULT_TERMS_VERSION` until the operator sets one. */
  TERMS_VERSION?: string;
}
