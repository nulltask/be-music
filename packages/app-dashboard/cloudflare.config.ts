import {
  cloudflareAccountId,
  d1DatabaseId,
  SERVICE_NAMES,
  serviceHosts,
  workerPlacement,
} from '../../scripts/cloudflare/env.ts';
import { getBuildInfo } from '../../scripts/release/build-info.ts';
import { bindings, defineConfig } from 'cf/config';

/**
 * The Dashboard Worker, one configuration per environment (docs/services.md section 2): the default mode is production
 * (`dashboard`, from `main`), `cf deploy --mode preview` the preview (`dashboard-preview`, from `devel`). It is also the
 * Accounts service and the OIDC issuer (`https://<dashboard host>/api/auth`, ADR 0039).
 */
export default defineConfig(({ mode }) => {
  const buildInfo = getBuildInfo(import.meta.dirname);
  const preview = mode === 'preview';
  // Each service's host: on `SITE_DOMAIN` (`be-music.app` for the official deployment) or on workers.dev
  // (`WORKERS_DEV_SUBDOMAIN`), scripts/cloudflare/env.ts.
  const { customDomains, hosts } = serviceHosts(preview);
  const placement = workerPlacement();
  const suffix = preview ? '-preview' : '';
  return {
    // The operator's Cloudflare account. Pinned, so a session signed in to another account cannot deploy here.
    accountId: cloudflareAccountId(),
    worker: {
      name: `dashboard${suffix}`,
      compatibilityDate: '2026-10-19',
      compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
      entrypoint: './src/index.ts',
      domains: customDomains ? [hosts.dashboard] : [],
      workersDev: !customDomains,
      // Version preview URLs would bypass Cloudflare Access on the preview host (docs/services.md section 2.1).
      ...(preview ? { previewUrls: false } : {}),
      // Errors and 5xx responses become Workers Issues (docs/services.md section 7).
      observability: { enabled: true, issues: { enabled: true } },
      // Run next to D1, as the Scoreboard does (`WORKER_PLACEMENT_REGION`): Accounts reads the database on every
      // sign-in, session and token check.
      ...(placement ? { placement } : {}),
      env: {
        BUILD_TIMESTAMP: bindings.text(buildInfo.builtAt),
        BUILD_REVISION: bindings.text(buildInfo.revision),
        SHOW_DONATE_LINK: bindings.text('false'),
        DB: bindings.d1({
          name: `dashboard${suffix}`,
          id: d1DatabaseId(preview ? 'DASHBOARD_D1_PREVIEW_ID' : 'DASHBOARD_D1_PRODUCTION_ID'),
        }),
        // Avatars. The bucket keeps its Accounts name (docs/services.md section 2).
        BLOBS: bindings.r2({ name: `accounts${suffix}` }),
        AUTH_ORIGIN: bindings.text(`https://${hosts.dashboard}`),
        PASSKEY_RP_ID: bindings.text(hosts.dashboard),
        // The site whose cookie carries the shared sign-in state (docs/adr/0050-shared-sign-in-state.md). workers.dev
        // hosts are separate sites, so they keep each host's own sign-in.
        ...(customDomains ? { SHARED_SIGN_IN_DOMAIN: bindings.text(hosts.dashboard) } : {}),
        API_AUDIENCE: bindings.text(`https://${hosts.scoreboard}`),
        // The Registry's own audience: `API_AUDIENCE` in packages/app-registry/cloudflare.config.ts.
        REGISTRY_API_AUDIENCE: bindings.text(`https://${hosts.registry}`),
        OIDC_CLIENTS: bindings.text(
          JSON.stringify(
            Object.fromEntries(
              SERVICE_NAMES.filter((name) => name !== 'dashboard').map((name) => [name, `https://${hosts[name]}`]),
            ),
          ),
        ),
        PLAY_ORIGIN: bindings.text(`https://${hosts.play}/`),
        SCOREBOARD_ORIGIN: bindings.text(`https://${hosts.scoreboard}/`),
        DONATE_ORIGIN: bindings.text(`https://${hosts.donate}/`),
        REGISTRY_ORIGIN: bindings.text(`https://${hosts.registry}/`),
        BETTER_AUTH_SECRET: bindings.secret(),
        DISCORD_CLIENT_ID: bindings.secret(),
        DISCORD_CLIENT_SECRET: bindings.secret(),
        GOOGLE_CLIENT_ID: bindings.secret(),
        GOOGLE_CLIENT_SECRET: bindings.secret(),
      },
    },
  };
});
