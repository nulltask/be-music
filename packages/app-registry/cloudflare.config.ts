import {
  cloudflareAccountId,
  d1DatabaseId,
  serviceHosts,
  userContentHost,
  workerPlacement,
} from '../../scripts/cloudflare/env.ts';
import { getBuildInfo } from '../../scripts/release/build-info.ts';
import { bindings, defineConfig, defineContainer, exports, triggers } from 'cf/config';

/**
 * Registry Worker, one complete configuration per environment (docs/services.md section 2): the default mode is
 * production (`registry`, from `main`), `cf deploy --mode preview` the preview (`registry-preview`, from `devel`).
 *
 * It owns publishers (Artists and Organizations), drafts, uploads and releases (docs/registry-spec.md sections 7 to 9).
 * Accounts owns authentication; like the Scoreboard, this Worker accepts its own host-only OIDC session or an Accounts
 * access token bound to this API.
 */
export default defineConfig(({ mode }) => {
  const buildInfo = getBuildInfo(import.meta.dirname);
  const preview = mode === 'preview';
  const suffix = preview ? '-preview' : '';
  const { customDomains, hosts } = serviceHosts(preview);
  const placement = workerPlacement();
  // Created with `cf d1 create` (primary location APAC).
  const databaseId = d1DatabaseId(preview ? 'REGISTRY_D1_PREVIEW_ID' : 'REGISTRY_D1_PRODUCTION_ID');
  const workerName = `registry${suffix}`;
  // Published files on a registrable domain of their own (docs/services.md section 4), routed to this Worker's
  // delivery handler; without `USER_CONTENT_DOMAIN`, or on workers.dev, the Registry's host serves them at /releases/.
  const contentHost = customDomains ? userContentHost(preview) : undefined;
  // FFmpeg for media conversion (docs/registry-spec.md section 9.1): no public entry, no network, a few small
  // instances, each driven by one `ConverterContainer` Durable Object (src/convert/container.ts).
  const converter = defineContainer({
    name: `registry-converter${suffix}`,
    image: { dockerfile: './container/Dockerfile' },
    instanceType: 'basic',
    maxInstances: 4,
  });
  return {
    accountId: cloudflareAccountId(),
    containers: [converter],
    worker: {
      name: workerName,
      compatibilityDate: '2026-10-01',
      compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
      // Bundled by Vite+ (`build:worker`, vite.worker.config.ts) from src/index.ts.
      entrypoint: './dist/worker.js',
      domains: customDomains ? [hosts.registry, ...(contentHost === undefined ? [] : [contentHost])] : [],
      workersDev: !customDomains,
      previewUrls: false,
      observability: { enabled: true },
      // Next to D1, as the Scoreboard: an API call makes several queries (`WORKER_PLACEMENT_REGION`).
      ...(placement ? { placement } : {}),
      exports: {
        ConverterContainer: exports.durableObject({ storage: 'sqlite', container: converter }),
        // One instance per job run (src/jobs/workflow.ts); the job keeps its attempts in D1.
        JobWorkflow: exports.workflow({ name: `registry-jobs${suffix}` }),
        // Subscriptions for the Scoreboard, which signs players in on the player's origin (src/library/entrypoint.ts).
        RegistryLibrary: exports.worker(),
      },
      // Every minute: jobs whose start after the request did not finish (src/jobs/dispatch.ts).
      triggers: [triggers.scheduled({ schedule: '* * * * *' })],
      env: {
        BUILD_TIMESTAMP: bindings.text(buildInfo.builtAt),
        BUILD_REVISION: bindings.text(buildInfo.revision),
        DB: bindings.d1({ name: `registry${suffix}`, id: databaseId }),
        // Uploads before the scan, and the private blobs releases are made of (docs/registry-spec.md section 9.1).
        STAGING: bindings.r2({ name: `registry-staging${suffix}` }),
        ARTIFACTS: bindings.r2({ name: `registry-artifacts${suffix}` }),
        // Accounts runs in the Dashboard Worker (ADR 0039): sign-in, token verification and the public profiles an
        // Artist projects are reached through the binding, not the public network.
        ACCOUNTS: bindings.worker({ worker: `dashboard${suffix}` }),
        // Course stages over charts the Registry does not host find their chart fingerprints in the Scoreboard.
        SCOREBOARD: bindings.worker({ worker: `scoreboard${suffix}`, exportName: 'ScoreboardCharts' }),
        AUTH_ISSUER: bindings.text(`https://${hosts.dashboard}/api/auth`),
        PUBLIC_ORIGIN: bindings.text(`https://${hosts.registry}`),
        ...(contentHost === undefined ? {} : { USER_CONTENT_ORIGIN: bindings.text(`https://${contentHost}`) }),
        OIDC_CLIENT_ID: bindings.text('registry'),
        API_AUDIENCE: bindings.text(`https://${hosts.registry}`),
        SESSION_SECRET: bindings.secret(),
        // Rate limits per Account or address (docs/registry-spec.md section 10, src/http/rate-limit.ts). A draft opens
        // one upload session per file, so its limit allows a large package to upload in minutes.
        UPLOAD_LIMITER: bindings.rateLimit({
          namespace: preview ? '2101' : '1101',
          simple: { limit: 300, period: 60 },
        }),
        PUBLISH_LIMITER: bindings.rateLimit({
          namespace: preview ? '2102' : '1102',
          simple: { limit: 10, period: 60 },
        }),
        REPORT_LIMITER: bindings.rateLimit({ namespace: preview ? '2103' : '1103', simple: { limit: 5, period: 60 } }),
        SEARCH_LIMITER: bindings.rateLimit({
          namespace: preview ? '2104' : '1104',
          simple: { limit: 120, period: 60 },
        }),
        DRAFT_LIMITER: bindings.rateLimit({ namespace: preview ? '2105' : '1105', simple: { limit: 30, period: 60 } }),
        RETRY_LIMITER: bindings.rateLimit({ namespace: preview ? '2106' : '1106', simple: { limit: 10, period: 60 } }),
        // The moderators' Account IDs (comma-separated), set with `cf secret put` like the session secret.
        MODERATOR_SUBS: bindings.secret(),
        CONVERTER: bindings.durableObject({ worker: workerName, exportName: 'ConverterContainer' }),
        JOB_WORKFLOW: bindings.workflow({
          name: `registry-jobs${suffix}`,
          worker: workerName,
          exportName: 'JobWorkflow',
        }),
      },
    },
  };
});
