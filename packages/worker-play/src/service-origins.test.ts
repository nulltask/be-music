import { describe, expect, test } from 'vite-plus/test';
import { parseServiceOriginsMetaContent } from '@be-music/app-play/service-origins';
import { serviceOriginsMetaHTML } from './service-origins.ts';

describe('serviceOriginsMetaHTML', () => {
  test('names each sibling by its origin', () => {
    const html = serviceOriginsMetaHTML({
      AUTH_ISSUER: 'https://dashboard-preview.someone.workers.dev/api/auth',
      PUBLIC_ORIGIN: 'https://play-preview.someone.workers.dev',
      API_AUDIENCE: 'https://scoreboard-preview.someone.workers.dev',
      REGISTRY_ORIGIN: 'https://registry-preview.someone.workers.dev',
    });
    const content = /content="([^"]*)"/.exec(html)?.[1].replaceAll('&quot;', '"');
    expect(html.startsWith('<meta name="be-music-service-origins" ')).toBe(true);
    expect(parseServiceOriginsMetaContent(content)).toEqual({
      dashboard: 'https://dashboard-preview.someone.workers.dev',
      play: 'https://play-preview.someone.workers.dev',
      scoreboard: 'https://scoreboard-preview.someone.workers.dev',
      registry: 'https://registry-preview.someone.workers.dev',
    });
  });

  test('leaves out a binding that is not a URL', () => {
    const html = serviceOriginsMetaHTML({ AUTH_ISSUER: '', PUBLIC_ORIGIN: 'https://play.example', API_AUDIENCE: 'x' });
    expect(html).toBe(
      '<meta name="be-music-service-origins" content="{&quot;play&quot;:&quot;https://play.example&quot;}">',
    );
  });
});

test('only preview deployments opt into same-origin avatars', () => {
  for (const mode of ['preview', 'production']) {
    const html = serviceOriginsMetaHTML({
      AUTH_ISSUER: 'https://accounts.example/api/auth',
      PUBLIC_ORIGIN: 'https://play.example',
      API_AUDIENCE: 'https://scores.example',
      PLAY_ENVIRONMENT: mode,
    });
    const content = /content="([^"]*)"/.exec(html)?.[1].replaceAll('&quot;', '"');
    expect(parseServiceOriginsMetaContent(content).sameOriginAvatars).toBe(mode === 'preview' ? true : undefined);
  }
});
