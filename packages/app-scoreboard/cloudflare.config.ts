import { cloudflareAccountId, d1DatabaseId } from '../../scripts/cloudflare/env.ts';
import { getBuildInfo } from '../../scripts/release/build-info.ts';
import { bindings, defineConfig, triggers } from 'cf/config';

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
  // `be-music.app` for production, `preview.be-music.app` for the preview.
  const site = preview ? 'preview.be-music.app' : 'be-music.app';
  // Created with `cf d1 create` (primary location APAC).
  const databaseId = d1DatabaseId(preview ? 'SCOREBOARD_D1_PREVIEW_ID' : 'SCOREBOARD_D1_PRODUCTION_ID');
  return {
    // The Be-Music Cloudflare account. Pinned, so a session signed in to another account cannot deploy here.
    accountId: cloudflareAccountId(),
    worker: {
      name: `scoreboard${suffix}`,
      compatibilityDate: '2026-10-01',
      compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
      // Bundled by Vite+ (`build:worker`, vite.worker.config.ts) from src/index.ts.
      entrypoint: './dist/worker.js',
      domains: [`scoreboard.${site}`],
      workersDev: false,
      previewUrls: false,
      observability: { enabled: true },
      // Run next to D1 rather than next to the visitor: a page makes several queries, each a round trip to the
      // database, while the other Workers reach this one once per request through a Service Binding. The production
      // primary is in Tokyo and the preview's in Hong Kong (`served_by_colo: NRT` / `HKG` in D1's query metadata), so
      // the Worker is pinned to the cloud region there; Smart Placement alone never moved it at this traffic.
      placement: { region: preview ? 'aws:ap-east-1' : 'aws:ap-northeast-1' },
      // Hourly: ask BMS Search which work new and stale charts belong to (src/chartsets/refresh.ts).
      triggers: [triggers.scheduled({ schedule: '17 * * * *' })],
      env: {
        BUILD_TIMESTAMP: bindings.text(buildInfo.builtAt),
        BUILD_REVISION: bindings.text(buildInfo.revision),
        DB: bindings.d1({ name: `scoreboard${suffix}`, id: databaseId }),
        // Service-owned binary data; avatars are served by Accounts on the Dashboard host.
        BLOBS: bindings.r2({ name: `scoreboard${suffix}` }),
        SUBMIT_LIMITER: bindings.rateLimit({ namespace: preview ? '2001' : '1001', simple: { limit: 10, period: 60 } }),
        RIVAL_LIMIT: bindings.text('100'),
        // Accounts runs in the Dashboard Worker (ADR 0039). Sign-in and token verification reach the issuer through it,
        // not the public network, so they work while the preview hosts are behind Cloudflare Access.
        ACCOUNTS: bindings.worker({ worker: `dashboard${suffix}` }),
        AUTH_ISSUER: bindings.text(`https://${site}/api/auth`),
        PUBLIC_ORIGIN: bindings.text(`https://scoreboard.${site}`),
        OIDC_CLIENT_ID: bindings.text('scoreboard'),
        API_AUDIENCE: bindings.text(`https://scoreboard.${site}`),
        SESSION_SECRET: bindings.secret(),
      },
    },
  };
});
