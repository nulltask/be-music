import type { Plugin } from 'vite-plus';

/**
 * Resolves the workspace packages to their TypeScript sources in the Worker environments, as everywhere else in the
 * repository: each package's `exports` lists a `source` condition, and its `dist` is not built before a Worker is.
 * The Cloudflare Vite plugin sets the Workers runtime conditions on those environments; this adds `source` to them.
 */
export function workspaceSources(): Plugin {
  return {
    name: 'be-music:workspace-sources',
    configEnvironment(name) {
      if (name === 'client') return;
      return { resolve: { conditions: ['source'] } };
    },
  };
}
