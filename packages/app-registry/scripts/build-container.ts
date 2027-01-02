// Bundles the conversion Container's Node commands with their dependencies: container/analyze-chart.ts,
// container/compress-soundfont.ts and container/render-preview.ts, each into the .mjs of its name, which the Dockerfile copies into the image. `prepare`,
// `dev` and the deploys run it; on its own:
//   pnpm --filter @be-music/app-registry run build:container
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const containerDir = resolve(import.meta.dirname, '../container');

for (const name of ['analyze-chart', 'compress-soundfont', 'render-preview']) {
  const outfile = join(containerDir, `${name}.mjs`);
  await build({
    entryPoints: [join(containerDir, `${name}.ts`)],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    // Workspace packages resolve to their TypeScript sources, so no package needs to be built first.
    conditions: ['source'],
    target: 'node26',
    // The sound decoders' worker support is CommonJS that requires Node modules, which an ES module has no `require` for.
    banner: {
      js: "import { createRequire as bundleRequire } from 'node:module';\nconst require = bundleRequire(import.meta.url);",
    },
    legalComments: 'inline',
  });
  console.log(`wrote ${outfile}`);
}
