import { describe, expect, it } from 'vite-plus/test';
import {
  isDevCommand,
  isLocalCloudflareCommand,
  LOCAL_D1_DATABASE_ID,
  LOCAL_SITE_DOMAIN,
  resolveCloudflareEnv,
  resolvePlacement,
  resolveServiceHosts,
  resolveUserContentHost,
} from './env.ts';

describe('isLocalCloudflareCommand', () => {
  it('treats cf dev and --local runs as local', () => {
    expect(isLocalCloudflareCommand(['dev'])).toBe(true);
    expect(isLocalCloudflareCommand(['--local', '--persist-to', '.cloudflare/state'])).toBe(true);
  });

  it('treats builds, deploys and remote migrations as remote', () => {
    expect(isLocalCloudflareCommand(['build', '--mode', 'preview'])).toBe(false);
    expect(isLocalCloudflareCommand(['deploy'])).toBe(false);
    expect(isLocalCloudflareCommand([])).toBe(false);
  });
});

describe('isDevCommand', () => {
  it('is true only for `cf dev`', () => {
    expect(isDevCommand(['dev', '--port', '8788'])).toBe(true);
    expect(isDevCommand(['deploy', '--mode', 'preview'])).toBe(false);
    expect(isDevCommand(['d1', 'migrations', 'apply', 'dev'])).toBe(false);
    expect(isDevCommand([])).toBe(false);
  });
});

describe('resolveCloudflareEnv', () => {
  it('returns the trimmed value from the environment', () => {
    expect(resolveCloudflareEnv('X_ID', { X_ID: ' abc \n' }, ['deploy'], undefined)).toBe('abc');
    expect(resolveCloudflareEnv('X_ID', { X_ID: 'abc' }, ['dev'], LOCAL_D1_DATABASE_ID)).toBe('abc');
  });

  it('falls back to the local value only for local commands', () => {
    expect(resolveCloudflareEnv('X_ID', {}, ['dev'], LOCAL_D1_DATABASE_ID)).toBe(LOCAL_D1_DATABASE_ID);
    expect(resolveCloudflareEnv('X_ID', { X_ID: '' }, ['--local'], undefined)).toBeUndefined();
  });

  it('fails a remote command without the value', () => {
    expect(() => resolveCloudflareEnv('X_ID', {}, ['build', '--mode', 'preview'], undefined)).toThrow(
      'X_ID is not set',
    );
    expect(() => resolveCloudflareEnv('X_ID', { X_ID: '  ' }, [], LOCAL_D1_DATABASE_ID)).toThrow('X_ID is not set');
  });
});

describe('resolveServiceHosts', () => {
  it('puts the Dashboard on the domain and every other service on a subdomain, the preview under preview.', () => {
    expect(resolveServiceHosts({ SITE_DOMAIN: 'Example.com ' }, ['deploy'], false)).toEqual({
      customDomains: true,
      hosts: {
        dashboard: 'example.com',
        play: 'play.example.com',
        scoreboard: 'scoreboard.example.com',
        registry: 'registry.example.com',
        donate: 'donate.example.com',
      },
    });
    expect(resolveServiceHosts({ SITE_DOMAIN: 'example.com' }, ['deploy'], true).hosts).toEqual({
      dashboard: 'preview.example.com',
      play: 'play.preview.example.com',
      scoreboard: 'scoreboard.preview.example.com',
      registry: 'registry.preview.example.com',
      donate: 'donate.preview.example.com',
    });
  });

  it('runs each Worker on workers.dev without a domain of its own', () => {
    expect(resolveServiceHosts({ WORKERS_DEV_SUBDOMAIN: 'Someone' }, ['deploy'], false)).toEqual({
      customDomains: false,
      hosts: {
        dashboard: 'dashboard.someone.workers.dev',
        play: 'play.someone.workers.dev',
        scoreboard: 'scoreboard.someone.workers.dev',
        registry: 'registry.someone.workers.dev',
        donate: 'donate.someone.workers.dev',
      },
    });
    expect(resolveServiceHosts({ WORKERS_DEV_SUBDOMAIN: 'someone' }, ['deploy'], true).hosts.play).toBe(
      'play-preview.someone.workers.dev',
    );
  });

  it('prefers the domain when both are set', () => {
    const hosts = resolveServiceHosts({ SITE_DOMAIN: 'example.com', WORKERS_DEV_SUBDOMAIN: 'someone' }, [], false);
    expect(hosts.customDomains).toBe(true);
  });

  it('links the official deployment only for local commands', () => {
    expect(resolveServiceHosts({}, ['dev'], false)).toEqual({
      customDomains: false,
      hosts: {
        dashboard: LOCAL_SITE_DOMAIN,
        play: `play.${LOCAL_SITE_DOMAIN}`,
        scoreboard: `scoreboard.${LOCAL_SITE_DOMAIN}`,
        registry: `registry.${LOCAL_SITE_DOMAIN}`,
        donate: `donate.${LOCAL_SITE_DOMAIN}`,
      },
    });
    expect(resolveServiceHosts({}, ['dev'], true).hosts.play).toBe(`play.preview.${LOCAL_SITE_DOMAIN}`);
    expect(() => resolveServiceHosts({}, ['deploy'], false)).toThrow('Set SITE_DOMAIN');
  });

  it('refuses anything but a bare domain name or a workers.dev subdomain', () => {
    for (const value of ['https://example.com', 'example.com/', '*.example.com', 'exa mple.com', '-example.com']) {
      expect(() => resolveServiceHosts({ SITE_DOMAIN: value }, ['deploy'], false)).toThrow('SITE_DOMAIN must be');
    }
    for (const value of ['someone.workers.dev', 'some_one', '-someone']) {
      expect(() => resolveServiceHosts({ WORKERS_DEV_SUBDOMAIN: value }, ['deploy'], false)).toThrow(
        'WORKERS_DEV_SUBDOMAIN must be',
      );
    }
  });
});

describe('resolvePlacement', () => {
  it('pins to the given cloud region', () => {
    expect(resolvePlacement({ WORKER_PLACEMENT_REGION: ' aws:ap-northeast-1 ' })).toEqual({
      region: 'aws:ap-northeast-1',
    });
    expect(resolvePlacement({ WORKER_PLACEMENT_REGION: 'gcp:asia-northeast1' })).toEqual({
      region: 'gcp:asia-northeast1',
    });
  });

  it('leaves the Workers unplaced when unset', () => {
    expect(resolvePlacement({})).toBeUndefined();
    expect(resolvePlacement({ WORKER_PLACEMENT_REGION: '  ' })).toBeUndefined();
  });

  it('refuses a value that is not a cloud region', () => {
    expect(() => resolvePlacement({ WORKER_PLACEMENT_REGION: 'ap-northeast-1' })).toThrow('WORKER_PLACEMENT_REGION');
    expect(() => resolvePlacement({ WORKER_PLACEMENT_REGION: 'smart' })).toThrow('WORKER_PLACEMENT_REGION');
  });
});

describe('resolveUserContentHost', () => {
  const site = { SITE_DOMAIN: 'be-music.app' };

  it('serves files on a subdomain of the site, the preview under the preview site', () => {
    const env = { ...site, USER_CONTENT_DOMAIN: ' UserContent.Be-Music.app ' };
    expect(resolveUserContentHost(env, false)).toBe('usercontent.be-music.app');
    expect(resolveUserContentHost(env, true)).toBe('usercontent.preview.be-music.app');
    expect(resolveUserContentHost({ ...site, USER_CONTENT_DOMAIN: 'a.usercontent.be-music.app' }, true)).toBe(
      'a.usercontent.preview.be-music.app',
    );
  });

  it('serves files on a domain apart from the site, the preview under preview.', () => {
    expect(resolveUserContentHost({ USER_CONTENT_DOMAIN: ' Files.Example ' }, false)).toBe('files.example');
    expect(resolveUserContentHost({ USER_CONTENT_DOMAIN: 'files.example' }, true)).toBe('preview.files.example');
    expect(resolveUserContentHost({ ...site, USER_CONTENT_DOMAIN: 'files.example' }, true)).toBe(
      'preview.files.example',
    );
  });

  it('leaves the files on the Registry host when unset', () => {
    expect(resolveUserContentHost({}, false)).toBeUndefined();
  });

  it('refuses the site domain, a parent of it and malformed names', () => {
    expect(() => resolveUserContentHost({ ...site, USER_CONTENT_DOMAIN: 'be-music.app' }, false)).toThrow(/of its own/);
    expect(() =>
      resolveUserContentHost({ SITE_DOMAIN: 'a.example.com', USER_CONTENT_DOMAIN: 'example.com' }, false),
    ).toThrow(/of its own/);
    expect(() => resolveUserContentHost({ USER_CONTENT_DOMAIN: 'https://x.example' }, false)).toThrow(/bare host/);
  });

  it("refuses a service's host and a host under the preview site", () => {
    for (const host of [
      'registry.be-music.app',
      'play.be-music.app',
      'usercontent.registry.be-music.app',
      'preview.be-music.app',
      'usercontent.preview.be-music.app',
    ]) {
      expect(() => resolveUserContentHost({ ...site, USER_CONTENT_DOMAIN: host }, false)).toThrow(/service's host/);
    }
  });
});
