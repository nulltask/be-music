import { cloudflareAccountId, d1DatabaseId, serviceHosts, workerPlacement } from '../../scripts/cloudflare/env.ts';
import { getBuildInfo } from '../../scripts/release/build-info.ts';
import { HOURLY_CRON, NOTIFICATIONS_CRON } from './src/crons.ts';
import { bindings, defineConfig, exports, triggers } from 'cf/config';

/**
 * Scoreboard Worker, one complete configuration per environment (docs/services.md section 2): the default mode is
 * production (`scoreboard`, from `main`), `cf deploy --mode preview` the preview (`scoreboard-preview`, from `devel`).
 *
 * It owns public profiles and scores. Accounts owns authentication separately; this Worker accepts its own host-only
 * OIDC session or an Accounts access token bound to this API. The Player and Dashboard call it through bindings.
 */
export default defineConfig(({ mode }) => {
  const buildInfo = getBuildInfo(import.meta.dirname);
  const preview = mode === 'preview';
  const suffix = preview ? '-preview' : '';
  // Each service's host: on `SITE_DOMAIN` (`be-music.app` for the official deployment) or on workers.dev
  // (`WORKERS_DEV_SUBDOMAIN`), scripts/cloudflare/env.ts.
  const { customDomains, hosts } = serviceHosts(preview);
  const placement = workerPlacement();
  // Created with `cf d1 create` (primary location APAC).
  const databaseId = d1DatabaseId(preview ? 'SCOREBOARD_D1_PREVIEW_ID' : 'SCOREBOARD_D1_PRODUCTION_ID');
  return {
    // The operator's Cloudflare account. Pinned, so a session signed in to another account cannot deploy here.
    accountId: cloudflareAccountId(),
    worker: {
      name: `scoreboard${suffix}`,
      compatibilityDate: '2026-10-01',
      compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
      // Bundled by the Cloudflare Vite plugin (vite.config.ts).
      entrypoint: './src/index.ts',
      domains: customDomains ? [hosts.scoreboard] : [],
      workersDev: !customDomains,
      previewUrls: false,
      // Errors and 5xx responses become Workers Issues (docs/services.md section 7).
      observability: { enabled: true, issues: { enabled: true } },
      // Run next to D1 rather than next to the visitor: a page makes several queries, each a round trip to the
      // database, while the other Workers reach this one once per request through a Service Binding. Pin it to the cloud
      // region of the databases' primaries with `WORKER_PLACEMENT_REGION` (`served_by_colo` in D1's query metadata
      // tells where they are; the official deployment's are in Tokyo, `aws:ap-northeast-1`). Smart Placement alone
      // never moved it at this traffic.
      ...(placement ? { placement } : {}),
      // Hourly: ask BMS Search which work new and stale charts belong to (src/chartsets/refresh.ts).
      triggers: [triggers.scheduled({ schedule: HOURLY_CRON }), triggers.scheduled({ schedule: NOTIFICATIONS_CRON })],
      exports: {
        // The Registry asks for the chart fingerprints of Course stages it does not host (src/charts-entrypoint.ts).
        ScoreboardCharts: exports.worker(),
      },
      env: {
        BUILD_TIMESTAMP: bindings.text(buildInfo.builtAt),
        BUILD_REVISION: bindings.text(buildInfo.revision),
        DB: bindings.d1({ name: `scoreboard${suffix}`, id: databaseId }),
        // Service-owned binary data; avatars are served by Accounts on the Dashboard host.
        BLOBS: bindings.r2({ name: `scoreboard${suffix}` }),
        SUBMIT_LIMITER: bindings.rateLimit({ namespace: preview ? '2001' : '1001', simple: { limit: 10, period: 60 } }),
        // The web player's chart lists: scrolling reads a page at a time, so far more often than it submits.
        LIST_LIMITER: bindings.rateLimit({ namespace: preview ? '2002' : '1002', simple: { limit: 120, period: 60 } }),
        RIVAL_LIMIT: bindings.text('100'),
        // Accounts runs in the Dashboard Worker (ADR 0039). Sign-in and token verification reach the issuer through it,
        // not the public network, so they work while the preview hosts are behind Cloudflare Access.
        ACCOUNTS: bindings.worker({ worker: `dashboard${suffix}` }),
        // The player's subscriptions live in the Registry; this Worker vouches for the signed-in Account (src/library.ts).
        // Chart and course pages also ask it where to get a chart, and the Registry's tables are read through it
        // (docs/adr/0055-registry-scoreboard-bindings.md).
        REGISTRY: bindings.worker({ worker: `registry${suffix}`, exportName: 'RegistryLibrary' }),
        AUTH_ISSUER: bindings.text(`https://${hosts.dashboard}/api/auth`),
        PUBLIC_ORIGIN: bindings.text(`https://${hosts.scoreboard}`),
        OIDC_CLIENT_ID: bindings.text('scoreboard'),
        // The site whose cookie carries the shared sign-in state (docs/adr/0050-shared-sign-in-state.md). workers.dev
        // hosts are separate sites, so they keep each host's own sign-in.
        ...(customDomains ? { SHARED_SIGN_IN_DOMAIN: bindings.text(hosts.dashboard) } : {}),
        API_AUDIENCE: bindings.text(`https://${hosts.scoreboard}`),
        // The header's Play link and the footer. On workers.dev the hosts share no parent domain to derive it from.
        PLAY_ORIGIN: bindings.text(`https://${hosts.play}/`),
        // The links to the Registry's tracks, Courses and tables, for the same reason.
        REGISTRY_ORIGIN: bindings.text(`https://${hosts.registry}/`),
        // cf requires every declared secret on deploy. MODERATOR_SUBS is an optional Worker secret:
        // deployments retain it when configured, and loadViewer grants no moderator access without it.
        SESSION_SECRET: bindings.secret(),
      },
    },
  };
});
