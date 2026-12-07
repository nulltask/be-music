/** Bindings of the Registry Worker (see `cloudflare.config.ts`). */
export interface Env {
  BUILD_TIMESTAMP?: string;
  BUILD_REVISION?: string;
  DB: D1Database;
  /** Uploads before the scan. */
  STAGING?: R2Bucket;
  /** Private blobs of drafts and releases; the Delivery Worker serves the published ones. */
  ARTIFACTS?: R2Bucket;
  ACCOUNTS?: Pick<Fetcher, 'fetch'>;
  AUTH_ISSUER?: string;
  PUBLIC_ORIGIN?: string;
  OIDC_CLIENT_ID?: string;
  API_AUDIENCE?: string;
  SESSION_SECRET?: string;
  /** The version of the terms uploaders accept; `DEFAULT_TERMS_VERSION` until the operator sets one. */
  TERMS_VERSION?: string;
}
