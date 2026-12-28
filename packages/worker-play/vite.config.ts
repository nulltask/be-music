import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import { type Plugin, defineConfig } from 'vite-plus';

/**
 * Leaves out of the uploaded assets what `.assetsignore` in the copied directory lists. `@be-music/app-play`'s `build:cf`
 * writes one naming `ffmpeg-core/`, which is over the Static Assets per-file limit and served from R2 instead. Each line
 * names a file or directory under the output; `.assetsignore` itself goes too.
 */
function assetsIgnore(): Plugin {
  return {
    name: 'be-music:assets-ignore',
    applyToEnvironment: (environment) => environment.name === 'client',
    writeBundle(options) {
      const outDir = options.dir;
      if (outDir === undefined) return;
      const listFile = join(outDir, '.assetsignore');
      if (!existsSync(listFile)) return;
      const entries = readFileSync(listFile, 'utf8')
        .split('\n')
        .map((line) => line.trim().replace(/\/$/, ''))
        .filter((line) => line !== '' && !line.startsWith('#'));
      for (const entry of [...entries, '.assetsignore']) rmSync(join(outDir, entry), { recursive: true, force: true });
    },
  };
}

/**
 * Builds the Player Worker with the Cloudflare Vite plugin, which `cf build` and `cf deploy` run. The Worker's settings
 * are in `cloudflare.config.ts`. The static assets are the SPA `@be-music/app-play` builds (`build:cf`), copied as this
 * project's public directory; the `coverage` mode publishes the HTML coverage report instead.
 */
export default defineConfig(({ mode }) => ({
  publicDir:
    mode === 'coverage'
      ? resolve(import.meta.dirname, '../../tmp/coverage-site')
      : resolve(import.meta.dirname, '../app-play/dist'),
  plugins: [cloudflare(), assetsIgnore()],
}));
