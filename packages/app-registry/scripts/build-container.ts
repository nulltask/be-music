// Bundles the conversion Container's SoundFont command (container/compress-soundfont.ts) with its dependencies into
// container/compress-soundfont.mjs, which the Dockerfile copies into the image. `prepare`, `dev` and the deploys run
// it; on its own:
//   pnpm --filter @be-music/app-registry run build:container
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const containerDir = resolve(import.meta.dirname, '../container');
const outfile = join(containerDir, 'compress-soundfont.mjs');

await build({
  entryPoints: [join(containerDir, 'compress-soundfont.ts')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  // Workspace packages resolve to their TypeScript sources, so no package needs to be built first.
  conditions: ['source'],
  target: 'node26',
  legalComments: 'inline',
});
console.log(`wrote ${outfile}`);
