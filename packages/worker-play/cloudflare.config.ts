import { bindings, defineConfig } from 'cf/config';
import { cloudflareAccountId, serviceHosts } from '../../scripts/cloudflare/env.ts';

/**
 * The Player Worker, one configuration per environment (docs/services.md section 2): the default mode is production
 * (`play`, from `main`), `cf deploy --mode preview` the preview (`play-preview`, from `devel`). The preview binds the preview Scoreboard, never production data.
 * The assets are the SPA `@be-music/app-play` builds; vite.config.ts copies its `dist`.
 */
export default defineConfig(({ mode }) => {
  if (mode === 'coverage') {
    return {
      accountId: cloudflareAccountId(),
      worker: {
        name: 'test-coverage',
        compatibilityDate: '2026-11-21',
        workersDev: true,
        previewUrls: false,
      },
    };
  }
  const preview = mode === 'preview';
  const suffix = preview ? '-preview' : '';
  // Each service's host: on `SITE_DOMAIN` (`be-music.app` for the official deployment) or on workers.dev
  // (`WORKERS_DEV_SUBDOMAIN`), scripts/cloudflare/env.ts.
  const { customDomains, hosts } = serviceHosts(preview);
  return {
    // The operator's Cloudflare account. Pinned, so a session signed in to another account cannot deploy here.
    accountId: cloudflareAccountId(),
    worker: {
      name: `play${suffix}`,
      compatibilityDate: '2026-06-02',
      compatibilityFlags: ['global_fetch_strictly_public'],
      entrypoint: './src/index.ts',
      domains: customDomains ? [hosts.play] : [],
      // On a custom domain the preview is reached only there, behind Cloudflare Access; `workers.dev` and version
      // preview URLs would bypass it (docs/services.md section 2). Without one, workers.dev is the only way in.
      ...(customDomains ? (preview ? { workersDev: false } : {}) : { workersDev: true }),
      ...(preview ? { previewUrls: false } : {}),
      // Errors and 5xx responses become Workers Issues (docs/services.md section 7).
      observability: { enabled: true, issues: { enabled: true } },
      // Static Assets host the built SPA. They answer a path they do not have with a 404, and the Worker answers the
      // pages among those with the player's one page (src/static-files.ts), so a missing file stays a 404.
      // Requests pass through the Worker for automatic Accounts SSO. The FFmpeg and URL proxy routes ensure
      // the oversized ffmpeg core streams from R2 and URL auto-load archives bypass browser CORS, and send the
      // Scoreboard's API to it through the Service Binding.
      // The web fonts alone skip the Worker: they need none of its headers, and the service worker fetches over two
      // hundred of them on the first visit, each of which would be a billed request.
      assets: {
        runWorkerFirst: ['/*', '!/assets/*.woff2'],
      },
      env: {
        ASSETS: bindings.assets(),
        AUTH_ISSUER: bindings.text(`https://${hosts.dashboard}/api/auth`),
        PUBLIC_ORIGIN: bindings.text(`https://${hosts.play}`),
        OIDC_CLIENT_ID: bindings.text('play'),
        LIBRARY_PREFERENCES_SYNC: bindings.text(process.env.LIBRARY_PREFERENCES_SYNC === 'off' ? 'off' : 'on'),
        // The site whose cookie carries the shared sign-in state (docs/adr/0050-shared-sign-in-state.md). workers.dev
        // hosts are separate sites, so they keep each host's own sign-in.
        ...(customDomains ? { SHARED_SIGN_IN_DOMAIN: bindings.text(hosts.dashboard) } : {}),
        API_AUDIENCE: bindings.text(`https://${hosts.scoreboard}`),
        // The Registry whose catalogs the Library reads (written into the page, src/service-origins.ts).
        REGISTRY_ORIGIN: bindings.text(`https://${hosts.registry}`),
        // Titles the page and the manifest `Be-Music Play (Preview)` on any host (src/app-environment.ts).
        PLAY_ENVIRONMENT: bindings.text(preview ? 'preview' : 'production'),
        SESSION_SECRET: bindings.secret(),
        // Holds `ffmpeg-core.wasm` (~31 MB, over the 25 MiB Static Assets per-file limit) and its `ffmpeg-core.js`
        // loader, one folder per version. The deploy workflow uploads them (`cf:r2:sync` in app-play).
        FFMPEG_CORE: bindings.r2({ name: `play${suffix}` }),
        // The Scoreboard API of the same environment; authenticated calls use an access token.
        SCOREBOARD: bindings.worker({ worker: `scoreboard${suffix}` }),
        // Accounts (in the Dashboard Worker, ADR 0039). Sign-in reaches the issuer through it, not the public
        // network, so it works while the preview hosts are behind Cloudflare Access.
        ACCOUNTS: bindings.worker({ worker: `dashboard${suffix}` }),
      },
    },
  };
});
