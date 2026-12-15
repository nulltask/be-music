import tailwindcss from '@tailwindcss/vite';
import { getBuildInfo } from '../../scripts/release/build-info.ts';
import { acknowledgementsPlugins } from './scripts/acknowledgements.ts';
import { buildBasecoat } from './scripts/build-basecoat.ts';
import { serviceWorkerPlugin } from './scripts/service-worker-plugin.ts';
import { resolveBeMusicCacheDir } from '../audio-sample/src/cache-dir.ts';
import { DEFAULT_SOUND_FONT } from '../audio-synth/src/default-sound-font.ts';
import { retitleHTML, retitleManifest } from './src/app-title.ts';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { defaultClientConditions, defineConfig, type Plugin } from 'vite-plus';

const repositoryDir = resolve(import.meta.dirname, '../..');

const buildInfo = getBuildInfo(repositoryDir);

// `@ffmpeg/core` is a transitive dep of `@be-music/player-browser`, so pnpm doesn't hoist it to the workspace root. Resolve
// via the consumer package's `require` so we always find the real on-disk path regardless of pnpm's virtual-store
// layout. The package's `exports` block doesn't expose `./package.json`, but `.` under `require` points at
// `dist/umd/ffmpeg-core.js` — that gives us the package root via two `dirname` walks, and we want the ESM bundle
// alongside it.
//
// We need ESM (not UMD) because @ffmpeg/ffmpeg's outer worker is created as `type: "module"`: module workers can't
// `importScripts` (the worker catches that and falls back to `await import(coreURL)`), and dynamic- importing the UMD
// bundle yields `{ default: undefined }` because its IIFE assigns to a module-local `var` rather than to
// `module.exports` in a way the dynamic import can see. The ESM core exports `default` properly.
//
// We deliberately use the single-threaded build (`@ffmpeg/core`) rather than the multi-threaded one
// (`@ffmpeg/core-mt`). `core-mt` 0.12.x has a long-standing wasm bug where libx264's indirect calls hit `RuntimeError:
// function signature mismatch` inside the pthread workers (libx264 + SIMD + pthread). Single-threaded encoding is
// slower but actually completes; the typical BMS BGA is a few minutes, which transcodes in ~tens of seconds even
// single-threaded.
const playerBrowserRequire = createRequire(resolve(repositoryDir, 'packages/player-browser/package.json'));
const ffmpegCorePackageRoot = dirname(dirname(dirname(playerBrowserRequire.resolve('@ffmpeg/core'))));
const ffmpegCoreESMDir = resolve(ffmpegCorePackageRoot, 'dist/esm');
const ffmpegCoreVersion = (
  JSON.parse(readFileSync(resolve(ffmpegCorePackageRoot, 'package.json'), 'utf8')) as { version: string }
).version;
const URL_LOAD_PROXY_PATH = '/__url-load-proxy';
// The same User-Agent the deployed proxy sends (`packages/worker-play/src/url-load-proxy.ts`), so the dev server meets
// a host that refuses a request without one, or keys on it, the way production does.
const URL_LOAD_PROXY_USER_AGENT = 'Be-Music URL proxy (+https://play.be-music.app)';

// src/theme.css imports the Basecoat subset; write it before Tailwind reads the stylesheet.
buildBasecoat();

const appPackageJSON = resolve(import.meta.dirname, 'package.json');
const playerBrowserPackageJSON = resolve(repositoryDir, 'packages/player-browser/package.json');
const acknowledgements = acknowledgementsPlugins({
  roots: [appPackageJSON, playerBrowserPackageJSON],
  // On the page without being bundled modules: the stylesheet's frameworks (pulled in through CSS `@import`) and the
  // ffmpeg core the player serves as files (`ffmpegCorePlugin`).
  extraPackages: [
    { name: 'tailwindcss', from: appPackageJSON },
    { name: 'basecoat-css', from: appPackageJSON },
    { name: '@ffmpeg/core', from: playerBrowserPackageJSON },
  ],
  overridesDir: resolve(import.meta.dirname, 'licenses'),
  // The default SoundFont of KaleidBeat `.bmd` charts, which the player downloads when a chart needs it.
  assets: [
    {
      name: 'GeneralUser GS',
      version: '2.0.3',
      license: 'GeneralUser GS License v2.0',
      author: 'S. Christian Collins',
      homepage: 'https://www.schristiancollins.com/generaluser',
      repository: 'https://github.com/mrbumpy409/GeneralUser-GS',
      licenseFile: resolve(repositoryDir, DEFAULT_SOUND_FONT.license),
    },
  ],
});

/**
 * Stages the single-threaded ffmpeg.wasm core (ESM bundle) under `/ffmpeg-core/` so the runtime can load it via stable
 * URLs.
 *
 * @ffmpeg/ffmpeg's load() takes explicit `coreURL` / `wasmURL`
 * arguments, but we want a stable known path that survives Vite's
 * pre-bundle / asset-fingerprinting and pnpm's virtual-store
 * layout. Vite's `?url` resolves through `package.json`'s `exports`
 * field, which only routes the package main — so we serve the
 * files from `node_modules` ourselves.
 *
 * - **Dev**: a `configureServer` middleware streams the files straight off disk on every request. Cheap; runs on every
 *   dev-server boot without a copy step.
 * - **Build**: `generateBundle` emits the same files as `dist/ffmpeg-core/...` so production deploys pick them up
 *   alongside the rest of the bundle.
 */
function ffmpegCorePlugin(sourceDir: string): Plugin {
  const files = [
    { name: 'ffmpeg-core.js', mime: 'application/javascript; charset=utf-8' },
    { name: 'ffmpeg-core.wasm', mime: 'application/wasm' },
  ] as const;
  return {
    name: 'be-music:ffmpeg-core',
    apply: () => true,
    configureServer(server) {
      server.middlewares.use('/ffmpeg-core', (req, res, next) => {
        const url = req.url ?? '/';
        const match = files.find((file) => url === `/${file.name}` || url.startsWith(`/${file.name}?`));
        if (!match) {
          next();
          return;
        }
        readFile(resolve(sourceDir, match.name)).then(
          (data) => {
            res.setHeader('Content-Type', match.mime);
            // Keep the CORP header so the wasm/worker fetch succeeds under any future `require-corp` policy.
            res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            res.end(data);
          },
          (error) => {
            // eslint-disable-next-line no-console
            console.error('[ffmpeg-core] failed to read', match.name, error);
            res.statusCode = 500;
            res.end('failed to read ffmpeg core asset');
          },
        );
      });
    },
    async generateBundle() {
      for (const file of files) {
        const data = await readFile(resolve(sourceDir, file.name));
        this.emitFile({
          type: 'asset',
          fileName: `ffmpeg-core/${file.name}`,
          source: data,
        });
      }
    },
  };
}

/**
 * Serves the default SoundFont of KaleidBeat `.bmd` charts at `DEFAULT_SOUND_FONT.servedPath` on the dev server. A
 * deployment reads it from R2 (`packages/worker-play/src/bucket-files.ts`), and it is neither in the repository nor in
 * the build, so the dev server looks where the terminal player keeps it: the file `BE_MUSIC_SOUNDFONT` names, or
 * the copy in Be-Music's cache folder, which the terminal player or the offline renderer downloads on first use.
 * Without either the request is a 404 and the synthesizer sounds stay silent.
 */
function soundFontDevPlugin(): Plugin {
  return {
    name: 'be-music:soundfont',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(DEFAULT_SOUND_FONT.servedPath, (_req, res) => {
        const file =
          process.env.BE_MUSIC_SOUNDFONT || resolve(resolveBeMusicCacheDir(), 'soundfont', DEFAULT_SOUND_FONT.fileName);
        readFile(file).then(
          (data) => {
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
            res.end(data);
          },
          () => {
            // eslint-disable-next-line no-console
            console.warn(`[soundfont] ${file} is missing: set BE_MUSIC_SOUNDFONT to a SoundFont file.`);
            res.statusCode = 404;
            res.end('the default SoundFont is not on this machine');
          },
        );
      });
    },
  };
}

/**
 * Titles the dev server's player `Be-Music Play (Development)`: the page, and the web app manifest an installed dev
 * player takes its window title from. A build keeps the production title; the preview Worker retitles it as it serves
 * (`packages/app-play/src/app-title.ts`).
 */
function developmentTitlePlugin(): Plugin {
  const manifestPath = resolve(import.meta.dirname, 'public/manifest.webmanifest');
  return {
    name: 'be-music:development-title',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/manifest.webmanifest', (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        readFile(manifestPath, 'utf8').then(
          (manifest) => {
            res.setHeader('Content-Type', 'application/manifest+json');
            res.setHeader('Cache-Control', 'no-cache');
            res.end(req.method === 'HEAD' ? undefined : retitleManifest(manifest, 'development'));
          },
          (error: unknown) => next(error),
        );
      });
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        // The embed page is not installable and keeps its own title.
        return context.path.startsWith('/embed/') ? html : retitleHTML(html, 'development');
      },
    },
  };
}

function resolveURLLoadProxyTarget(rawURL: string | null): URL {
  if (!rawURL) {
    throw new Error('missing url query parameter');
  }
  const target = new URL(rawURL);
  if (target.protocol !== 'https:') {
    throw new Error('only https proxy targets are allowed');
  }
  if (target.username || target.password) {
    throw new Error('proxy target credentials are not allowed');
  }
  return target;
}

function urlLoadProxyPlugin(): Plugin {
  return {
    name: 'be-music:url-load-proxy',
    configureServer(server) {
      server.middlewares.use(URL_LOAD_PROXY_PATH, (req, res) => {
        void (async () => {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.statusCode = 405;
            res.setHeader('Allow', 'GET, HEAD');
            res.end('Method Not Allowed');
            return;
          }

          let target: URL;
          try {
            const requestURL = new URL(req.url ?? '/', 'http://localhost');
            target = resolveURLLoadProxyTarget(requestURL.searchParams.get('url'));
          } catch (error) {
            res.statusCode = 400;
            res.end(error instanceof Error ? error.message : 'invalid proxy target');
            return;
          }

          let upstream: Response;
          try {
            upstream = await fetch(target, {
              method: req.method === 'HEAD' ? 'HEAD' : 'GET',
              headers: { 'user-agent': URL_LOAD_PROXY_USER_AGENT },
              redirect: 'follow',
            });
          } catch (error) {
            res.statusCode = 502;
            res.end(`failed to fetch ${target.href}: ${error instanceof Error ? error.message : String(error)}`);
            return;
          }

          res.statusCode = upstream.status;
          res.statusMessage = upstream.statusText;
          res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          const data = Buffer.from(await upstream.arrayBuffer());
          res.setHeader('Content-Length', String(data.byteLength));
          res.end(data);
        })();
      });
    },
  };
}

export default defineConfig({
  plugins: [
    tailwindcss(),
    ffmpegCorePlugin(ffmpegCoreESMDir),
    soundFontDevPlugin(),
    urlLoadProxyPlugin(),
    developmentTitlePlugin(),
    // The Help's Acknowledgements list, from what the build bundles (`scripts/acknowledgements.ts`).
    acknowledgements.main,
    // `/sw.js`, the installable player's offline shell, with the precache list of this build.
    serviceWorkerPlugin({
      entry: resolve(import.meta.dirname, 'src/service-worker/service-worker.ts'),
      excludedPages: ['embed/index.html'],
      ffmpegCoreVersion,
    }),
  ],
  worker: {
    plugins: () => [acknowledgements.worker()],
  },
  // The player, and the preview the embed page (`/embed/?track=…`) shows inside an iframe.
  build: {
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        embed: resolve(import.meta.dirname, 'embed/index.html'),
      },
    },
  },
  define: {
    __BE_MUSIC_BUILD_TIME__: JSON.stringify(buildInfo.builtAt),
    __BE_MUSIC_BUILD_REVISION__: JSON.stringify(buildInfo.revision),
    __BE_MUSIC_BUILD__: JSON.stringify(buildInfo.revision === 'unknown' ? '' : buildInfo.revision.slice(0, 8)),
  },
  // Workspace packages resolve to their TypeScript sources through the `source` condition in each `package.json`
  // `exports`, the same way as the root config. They are linked rather than installed, so the dependency optimizer
  // leaves them alone. Browser imports stay on browser-safe entry points: Node-facing code in `@be-music/shared-utils` /
  // `@be-music/chart-audio-renderer` / `@be-music/player-engine` sits behind subpath exports or lazy dynamic imports.
  resolve: {
    conditions: ['source', ...defaultClientConditions],
  },
  optimizeDeps: {
    exclude: [
      // ffmpeg.wasm (BGA-video transcode fallback) ships a Worker its `FFmpeg` class spawns via `new Worker(new
      // URL("./worker.js", import.meta.url))`. Vite's pre-bundler would rewrite the package into
      // `.vite/deps/@ffmpeg_ffmpeg.js`, which makes that relative `./worker.js` URL miss because the worker file
      // doesn't get copied alongside the rewritten entry. Excluding the package keeps Vite serving it straight out of
      // `node_modules`, where the worker file lives next to the entry and the runtime URL resolves cleanly.
      '@ffmpeg/ffmpeg',
      '@ffmpeg/util',
    ],
  },
  server: {
    fs: {
      allow: [repositoryDir],
    },
    // Cross-origin isolation headers, the same as the deployed `play` Worker sends
    // (`worker-play/src/cross-origin-isolation.ts`): they give the page finer input timestamps and `SharedArrayBuffer`.
    // `credentialless` lets cross-origin resources without a `Cross-Origin-Resource-Policy` header (Google Fonts,
    // avatars on the providers' CDNs) load without cookies instead of being blocked.
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
    // The deployed Worker forwards `/api/*` to the Scoreboard Worker; in development it goes to a
    // local one (`pnpm --filter @be-music/app-scoreboard run dev`, port 8787 unless SCOREBOARD_DEV_ORIGIN says
    // otherwise). The Host header is kept, so the Scoreboard sees this dev origin like it sees the real one.
    proxy: Object.fromEntries(
      ['/api'].map((prefix) => [
        prefix,
        { target: process.env.SCOREBOARD_DEV_ORIGIN ?? 'http://localhost:8787', changeOrigin: false },
      ]),
    ),
  },
});
