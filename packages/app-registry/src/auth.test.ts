import { describe, expect, it } from 'vite-plus/test';
import { fetchAccountProfile, localDeveloper } from './auth.ts';
import type { Env } from './env.ts';

describe('localDeveloper', () => {
  const env = { DEV_ACCOUNT_SUB: 'local-dev' };

  it('signs in the developer on a loopback host', () => {
    for (const url of ['http://localhost:8788/', 'http://127.0.0.1:8788/v1/drafts', 'http://[::1]:8788/admin']) {
      expect(localDeveloper(new Request(url), env)).toEqual({ sub: 'local-dev', anonymous: false });
    }
  });

  it('signs in nobody on any other host', () => {
    for (const url of [
      'https://registry.be-music.app/',
      'https://localhost.example.com/',
      'http://192.168.0.2:8788/',
    ]) {
      expect(localDeveloper(new Request(url), env)).toBeNull();
    }
  });

  it('signs in nobody without the variable', () => {
    const request = new Request('http://localhost:8788/');
    expect(localDeveloper(request, {})).toBeNull();
    expect(localDeveloper(request, { DEV_ACCOUNT_SUB: '  ' })).toBeNull();
  });
});

describe('fetchAccountProfile', () => {
  it('answers for the local developer without Accounts', async () => {
    const env = { DEV_ACCOUNT_SUB: 'local-dev' } as Env;
    expect(await fetchAccountProfile(env, 'local-dev')).toEqual({
      handle: 'local-dev',
      displayName: 'Local developer',
    });
    await expect(fetchAccountProfile(env, 'someone-else')).rejects.toMatchObject({ status: 503 });
  });
});
