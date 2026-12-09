import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite-plus';
import { workspaceSources } from '../../scripts/cloudflare/vite.ts';

/**
 * Builds the Scoreboard Worker with the Cloudflare Vite plugin, which `cf dev`, `cf build` and `cf deploy` run. Its
 * settings are in `cloudflare.config.ts`.
 */
export default defineConfig({
  plugins: [cloudflare(), workspaceSources()],
});
