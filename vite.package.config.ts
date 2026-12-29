import { resolve } from 'node:path';
import type { PackUserConfig } from 'vite-plus/pack';

interface CreatePackageConfigOptions {
  packageDir: string;
  entries: Record<string, string>;
}

function createCLIShebangPlugin() {
  return {
    name: 'be-music-cli-shebang',
    generateBundle(_options: unknown, bundle: Record<string, { type?: string; code?: string }>) {
      const cliChunk = bundle['cli.js'];
      if (
        !cliChunk ||
        cliChunk.type !== 'chunk' ||
        typeof cliChunk.code !== 'string' ||
        cliChunk.code.startsWith('#!')
      ) {
        return;
      }

      // Keep the published CLI executable without carrying a shebang in TS source files.
      cliChunk.code = `#!/usr/bin/env node\n${cliChunk.code}`;
    },
  };
}

/**
 * Builds the shared `pack` block (tsdown via `vp pack`) for a workspace package. Each package's `vite.config.ts` only
 * supplies its entry map; entries resolve against the package directory so the config works from any cwd.
 */
export function createPackageConfig(options: CreatePackageConfigOptions): PackUserConfig {
  const entry = Object.fromEntries(
    Object.entries(options.entries).map(([name, relativePath]) => [name, resolve(options.packageDir, relativePath)]),
  );

  return {
    entry,
    tsconfig: resolve(options.packageDir, 'tsconfig.json'),
    clean: true,
    // `isolatedDeclarations` makes the bundler emit each file's declarations from its own annotations. It is set here
    // because in `tsconfig.json` it would also demand annotations on exports that no entry point reaches.
    dts: { compilerOptions: { isolatedDeclarations: true } },
    fixedExtension: false,
    format: 'esm',
    outDir: 'dist',
    platform: 'node',
    sourcemap: true,
    target: 'node26',
    plugins: Object.hasOwn(entry, 'cli') ? [createCLIShebangPlugin()] : undefined,
  };
}
