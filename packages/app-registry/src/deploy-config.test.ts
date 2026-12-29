import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import config from '../cloudflare.config.ts';

const command = vi.hoisted(() => ({ dev: false }));

vi.mock('../../../scripts/cloudflare/env.ts', () => ({
  cloudflareAccountId: () => '0'.repeat(32),
  d1DatabaseId: () => '10ca1000-0000-4000-8000-000000000000',
  isDevCommand: () => command.dev,
  serviceHosts: () => ({
    customDomains: true,
    hosts: {
      dashboard: 'example.com',
      play: 'play.example.com',
      scoreboard: 'scoreboard.example.com',
      registry: 'registry.example.com',
      donate: 'donate.example.com',
    },
  }),
  userContentHost: () => undefined,
  workerPlacement: () => undefined,
}));

const configOf = (mode: string) => config({ mode, isPreview: mode === 'preview' });

beforeEach(() => {
  command.dev = false;
});

describe('the conversion Containers', () => {
  test('production converts in the applications of the default policy, the preview in the new ones', () => {
    const production = configOf('production').worker.env;
    expect(production.CONVERTER.exportName).toBe('ConverterContainer');
    expect(production.VIDEO_CONVERTER.exportName).toBe('VideoConverterContainer');
    const preview = configOf('preview').worker.env;
    expect(preview.CONVERTER.exportName).toBe('ConverterObject');
    expect(preview.VIDEO_CONVERTER.exportName).toBe('VideoConverterObject');
  });

  test('cf dev converts in the new ones', () => {
    command.dev = true;
    const { env } = configOf('production').worker;
    expect(env.CONVERTER.exportName).toBe('ConverterObject');
    expect(env.VIDEO_CONVERTER.exportName).toBe('VideoConverterObject');
  });

  // An application cannot change its policy: the deployment fails after the Worker is live.
  test.each([
    ['production', ''],
    ['preview', '-preview'],
  ])('%s keeps the old applications as they were created, beside the new ones', (mode, suffix) => {
    const { containers } = configOf(mode);
    expect(
      containers.map((container) => [
        container.name,
        'schedulingPolicy' in container ? container.schedulingPolicy : undefined,
      ]),
    ).toEqual([
      [`registry-converter${suffix}`, undefined],
      [`registry-video-converter${suffix}`, undefined],
      [`registry-converter-object${suffix}`, 'durable-object'],
      [`registry-video-converter-object${suffix}`, 'durable-object'],
    ]);
  });
});
