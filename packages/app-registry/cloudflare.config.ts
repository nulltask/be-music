import {
  cloudflareAccountId,
  d1DatabaseId,
  isDevCommand,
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
 * It owns publishers (Artists and Teams), drafts, uploads and releases (docs/registry-spec.md sections 7 to 9).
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
  // `cf dev` (the `dev` script's port): the pages check form posts against this origin, and manifests name it.
  const dev = isDevCommand();
  const publicOrigin = dev ? 'http://localhost:8788' : `https://${hosts.registry}`;
  // Published files on a host of their own (docs/adr/0048-user-content-subdomain.md), routed to this Worker's delivery
  // handler; without `USER_CONTENT_DOMAIN`, or on workers.dev, the Registry's host serves them at /releases/.
  const contentHost = customDomains ? userContentHost(preview) : undefined;
  // FFmpeg for media conversion (docs/registry-spec.md section 9.1): no public entry, no network, a few small
  // instances, each driven by one `ConverterContainer` Durable Object (src/convert/container.ts).
  const converter = defineContainer({
    name: `registry-converter${suffix}`,
    image: { dockerfile: './container/Dockerfile' },
    instanceType: 'basic',
    maxInstances: 16,
  });
  // The same image on a larger instance for BGA videos (section 5.3), which take minutes of a whole core and a disk
  // that holds the source and the result. It reads and writes R2 through its Durable Object
  // (src/convert/video-container.ts), so it has no network either.
  const videoConverter = defineContainer({
    name: `registry-video-converter${suffix}`,
    image: { dockerfile: './container/Dockerfile' },
    instanceType: 'standard-2',
    maxInstances: 2,
  });
  // The two above are on Cloudflare's deprecated default scheduling policy, and an application keeps the policy it was
  // created with. These replace them under the Durable Object policy, with Durable Object classes of their own, which
  // give the image, the instance size and the labels as they start a Container (src/convert/scheduled-container.ts).
  // The old set stays to go back to until it is removed (docs/registry-operations.md section 2.4).
  const converterObject = defineContainer({
    name: `registry-converter-object${suffix}`,
    schedulingPolicy: 'durable-object',
    images: { converter: { dockerfile: './container/Dockerfile' } },
  });
  const videoConverterObject = defineContainer({
    name: `registry-video-converter-object${suffix}`,
    schedulingPolicy: 'durable-object',
    images: { converter: { dockerfile: './container/Dockerfile' } },
  });
  // Which set converts: the new one. `false` goes back to the old one everywhere, `preview || dev` in production only.
  const objectScheduling: boolean = true;
  return {
    accountId: cloudflareAccountId(),
    containers: [converter, videoConverter, converterObject, videoConverterObject],
    worker: {
      name: workerName,
      compatibilityDate: '2026-10-01',
      compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
      // Bundled by the Cloudflare Vite plugin (vite.config.ts).
      entrypoint: './src/index.ts',
      domains: customDomains ? [hosts.registry, ...(contentHost === undefined ? [] : [contentHost])] : [],
      workersDev: !customDomains,
      previewUrls: false,
      // Errors and 5xx responses become Workers Issues (docs/services.md section 7).
      observability: { enabled: true, issues: { enabled: true } },
      // A preparation runs as one invocation (a Workflow step) and reads, stores and converts every file of the
      // package, so a package of a thousand files makes several thousand R2, D1 and converter calls; the default
      // subrequest limit stopped one midway. Paid plans allow up to 10 million.
      // The ZIP of a Package of many gigabytes passes through one invocation too, which the default 30 seconds of CPU
      // time could cut short; five minutes is the most a request may have.
      limits: { subrequests: 1_000_000, cpuMs: 300_000 },
      // Next to D1, as the Scoreboard: an API call makes several queries (`WORKER_PLACEMENT_REGION`).
      ...(placement ? { placement } : {}),
      exports: {
        ConverterContainer: exports.durableObject({ storage: 'sqlite', container: converter }),
        VideoConverterContainer: exports.durableObject({ storage: 'sqlite', container: videoConverter }),
        ConverterObject: exports.durableObject({ storage: 'sqlite', container: converterObject }),
        VideoConverterObject: exports.durableObject({ storage: 'sqlite', container: videoConverterObject }),
        // Relays of a job's R2 calls, each with its own connections to R2 (src/storage/relay.ts); they keep no state.
        BlobRelayObject: exports.durableObject({ storage: 'sqlite' }),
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
        // Course stages over charts the Registry does not host find their chart fingerprints in the Scoreboard, and the
        // public pages its chartsets and play counts (src/scoreboard/, docs/adr/0055-registry-scoreboard-bindings.md).
        SCOREBOARD: bindings.worker({ worker: `scoreboard${suffix}`, exportName: 'ScoreboardCharts' }),
        // The links to the Scoreboard's pages. On workers.dev the hosts share no parent domain to derive it from.
        SCOREBOARD_ORIGIN: bindings.text(`https://${hosts.scoreboard}/`),
        AUTH_ISSUER: bindings.text(`https://${hosts.dashboard}/api/auth`),
        // Preparations at once, in all and per Publisher (src/prepare/slots.ts, docs/registry-operations.md section 2).
        PREPARES_IN_TOTAL: bindings.text('4'),
        PREPARES_PER_PUBLISHER: bindings.text('2'),
        // The preview answers with `X-Robots-Tag: noindex` (src/app.ts): parts of it are open to anyone.
        REGISTRY_ENVIRONMENT: bindings.text(preview ? 'preview' : 'production'),
        PUBLIC_ORIGIN: bindings.text(publicOrigin),
        DISCOVERY_EVENT_PACKAGES: bindings.text(process.env.DISCOVERY_EVENT_PACKAGES ?? ''),
        ...(contentHost === undefined ? {} : { USER_CONTENT_ORIGIN: bindings.text(`https://${contentHost}`) }),
        OIDC_CLIENT_ID: bindings.text('registry'),
        // The site whose cookie carries the shared sign-in state (docs/adr/0050-shared-sign-in-state.md). workers.dev
        // hosts are separate sites, so they keep each host's own sign-in.
        ...(customDomains ? { SHARED_SIGN_IN_DOMAIN: bindings.text(hosts.dashboard) } : {}),
        API_AUDIENCE: bindings.text(publicOrigin),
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
        // Local sign-in (`.dev.vars`, src/auth.ts `localDeveloper`): declared for `cf dev` only, so a deployed Worker
        // never has the variable.
        ...(dev ? { DEV_ACCOUNT_SUB: bindings.secret() } : {}),
        // The moderators' Account IDs (comma-separated), a secret like the session secret (README, "Setup").
        MODERATOR_SUBS: bindings.secret(),
        CONVERTER: bindings.durableObject({
          worker: workerName,
          exportName: objectScheduling ? 'ConverterObject' : 'ConverterContainer',
        }),
        VIDEO_CONVERTER: bindings.durableObject({
          worker: workerName,
          exportName: objectScheduling ? 'VideoConverterObject' : 'VideoConverterContainer',
        }),
        BLOB_RELAY: bindings.durableObject({ worker: workerName, exportName: 'BlobRelayObject' }),
        JOB_WORKFLOW: bindings.workflow({
          name: `registry-jobs${suffix}`,
          worker: workerName,
          exportName: 'JobWorkflow',
        }),
      },
    },
  };
});
