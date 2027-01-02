import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import config from '../cloudflare.config.ts';
import { serveStaticFile } from './static-files.ts';

vi.mock('../../../scripts/cloudflare/env.ts', () => ({
  cloudflareAccountId: () => '0'.repeat(32),
  serviceHosts: () => ({
    customDomains: true,
    hosts: {
      dashboard: 'example.com',
      play: 'play.example.com',
      scoreboard: 'scores.example.com',
      registry: 'registry.example.com',
    },
  }),
}));

const FILES: Record<string, string> = {
  '/': '<!doctype html><title>Be-Music Play</title>',
  '/embed/': '<!doctype html><title>Embed</title>',
  '/assets/main-abc.js': 'export {};',
};

let asked: Request[] = [];
/** Static Assets without a fallback: the file of a path, or a 404. */
const assets = {
  fetch: async (input: RequestInfo | URL): Promise<Response> => {
    const request = input as Request;
    asked.push(request);
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
    const file = FILES[new URL(request.url).pathname];
    return file === undefined ? new Response(null, { status: 404 }) : new Response(file);
  },
} as unknown as Fetcher;
const serve = (path: string, init?: RequestInit) =>
  serveStaticFile(new Request(`https://play.example.com${path}`, init), assets);

beforeEach(() => {
  asked = [];
});

describe('serveStaticFile', () => {
  test('answers a file the build does not have with a 404, not with the page', async () => {
    for (const path of ['/assets/main-of-an-earlier-build.js', '/assets/gone.css', '/favicon.ico', '/icons/gone.png']) {
      const response = await serve(path);
      expect(response.status, path).toBe(404);
      expect(await response.text(), path).toBe('');
    }
  });

  test('answers every other page of the player with its one page', async () => {
    for (const path of ['/', '/anything', '/a/b?music=x', '/gone.html']) {
      const response = await serve(path);
      expect(response.status, path).toBe(200);
      expect(await response.text(), path).toBe(FILES['/']);
    }
    expect(await (await serve('/embed/')).text()).toBe(FILES['/embed/']);
  });

  test('asks for the page with what the browser said about its copy', async () => {
    await serve('/anything?music=x', { headers: { 'if-none-match': '"a"' } });
    const page = asked.at(-1)!;
    expect(page.url).toBe('https://play.example.com/');
    expect(page.headers.get('if-none-match')).toBe('"a"');
  });

  test('passes files and refused methods on', async () => {
    expect(await (await serve('/assets/main-abc.js')).text()).toBe('export {};');
    expect((await serve('/anything', { method: 'POST' })).status).toBe(405);
    expect(asked).toHaveLength(2);
  });

  // With the fallback of Static Assets a missing file is never a 404, and the function has nothing to go by.
  // Only the web fonts skip the Worker: scripts and pages need its cross-origin isolation headers.
  test.each(['preview', 'production'])('%s leaves a miss to the Worker', (mode) => {
    const { worker } = config({ mode, isPreview: mode === 'preview' });
    expect(worker).toHaveProperty('assets', { runWorkerFirst: ['/*', '!/assets/*.woff2'] });
  });
});
