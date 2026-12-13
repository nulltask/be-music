import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from '../app.ts';
import type { Env } from '../env.ts';
import { ORIGIN, signInAnonymously, startTestBindings } from '../test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
const app = createApp({ chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));
const html = async (path: string, cookie?: string) =>
  (await fetchApp(path, cookie !== undefined ? { headers: { cookie } } : undefined)).text();

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});

afterAll(async () => {
  await dispose();
});

describe('signing in on the site', () => {
  test('signed out, the header offers the passkey sign-in, and the settings page asks for it', async () => {
    const top = await html('/');
    expect(top).toContain('data-auth-action="sign-in"');
    expect(top).not.toContain('href="/settings"');
    // Sign in opens the dialog. Passkey, Google and Discord each start Accounts; none are marked coming soon.
    expect(top).toContain('data-account-action="open-sign-in"');
    expect(top).toContain('data-account-action="open-sign-up"');
    expect(top).toContain('data-auth-action="sign-in-google"');
    expect(top).toContain('data-auth-action="sign-up-discord"');
    expect(top).not.toContain('Coming soon');
    expect(top).not.toContain('coming soon');
    expect(top).not.toMatch(/data-auth-action="sign-in-google"[^>]*disabled/);
    const settings = await html('/settings');
    expect(settings).toContain('Sign in with a passkey');
    expect(settings).not.toContain('data-profile-form');
  });

  test('reference scores stay local and the Japanese page serves a network-isolated reader', async () => {
    const page = await html('/references?lang=ja');
    expect(page).toContain('参考記録');
    expect(page).toContain('name="robots" content="noindex"');
    const src = /reader="(\/assets\/reference\.[0-9a-f]{12}\.js)"/.exec(page)?.[1];
    expect(src).toBeDefined();
    const worker = await fetchApp(src!);
    expect(worker.status).toBe(200);
    expect(worker.headers.get('content-security-policy')).toBe("connect-src 'none'");
    expect(worker.headers.get('content-type')).toContain('javascript');
  });

  test('the client script is linked and served', async () => {
    const top = await html('/');
    const src = /<script src="(\/assets\/client\.[0-9a-f]{12}\.js)" defer/.exec(top)?.[1];
    expect(src).toBeDefined();
    const script = await fetchApp(src!);
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(script.headers.get('cache-control')).toContain('immutable');
    expect((await script.text()).length).toBeGreaterThan(1000);
  });

  test('signed in, the header shows the account and the settings page its profile', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const me = (await (await fetchApp('/api/v0/me', { headers: { cookie } })).json()) as { handle: string };
    const top = await html('/', cookie);
    expect(top).toContain(`@${me.handle}`);
    expect(top).toContain('href="/settings"');
    expect(top).toContain('data-account-action="sign-out"');
    const settings = await html('/settings', cookie);
    expect(settings).toContain('data-profile-form');
    expect(settings).toContain(`value="${me.handle}"`);
    // An anonymous player is offered a passkey to save the account; it has no upload to remove yet.
    expect(settings).toContain('Add a passkey');
    expect(settings).not.toContain('data-account-action="remove-avatar"');
  });
});
