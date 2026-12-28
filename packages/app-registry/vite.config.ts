import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite-plus';
import { workspaceSources } from '../../scripts/cloudflare/vite.ts';

/**
 * Builds the Registry Worker and its conversion Container with the Cloudflare Vite plugin, which `cf dev`, `cf build` and
 * `cf deploy` run. Their settings are in `cloudflare.config.ts`.
 */
export default defineConfig({
  plugins: [cloudflare(), workspaceSources()],
});
