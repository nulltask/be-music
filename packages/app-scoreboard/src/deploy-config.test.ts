import { expect, test, vi } from 'vite-plus/test';
import config from '../cloudflare.config.ts';

vi.mock('../../../scripts/cloudflare/env.ts', () => ({
  cloudflareAccountId: () => '0'.repeat(32),
  d1DatabaseId: () => '10ca1000-0000-4000-8000-000000000000',
  serviceHosts: () => ({
    customDomains: true,
    hosts: { dashboard: 'accounts.example.com', scoreboard: 'scores.example.com', play: 'play.example.com' },
  }),
  workerPlacement: () => undefined,
}));

// cf deploy requires every declared secret, even if the Worker handles its absence at runtime.
test.each(['preview', 'production'])('%s deploys without a moderator list but requires a session secret', (mode) => {
  const { worker } = config({ mode, isPreview: mode === 'preview' });
  expect(worker.env.SESSION_SECRET.type).toBe('secret');
  expect(worker.env).not.toHaveProperty('MODERATOR_SUBS');
});
