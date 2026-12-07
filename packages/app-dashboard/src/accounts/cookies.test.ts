import { describe, expect, test } from 'vite-plus/test';
import { accountsCookieOptions, hostOnlySetCookie, withHostOnlyCookies } from './cookies.ts';

describe('accountsCookieOptions', () => {
  test('prefixes every cookie with __Host- over HTTPS', () => {
    expect(accountsCookieOptions('https://be-music.app')).toEqual({
      cookiePrefix: '__Host-be-music-accounts',
      useSecureCookies: false,
      defaultCookieAttributes: { secure: true },
    });
  });

  test('keeps the bare prefix over plain HTTP, where a Secure cookie cannot be set', () => {
    expect(accountsCookieOptions('http://localhost:8787')).toEqual({
      cookiePrefix: 'be-music-accounts',
      useSecureCookies: false,
      defaultCookieAttributes: { secure: false },
    });
  });
});

describe('hostOnlySetCookie', () => {
  test('gives a __Host- cookie Path=/ and no Domain', () => {
    expect(
      hostOnlySetCookie('__Host-a.b=1; Max-Age=600; Path=/api/auth/oauth2/end-session/confirm; HttpOnly; Secure'),
    ).toBe('__Host-a.b=1; Path=/; Max-Age=600; HttpOnly; Secure');
    expect(hostOnlySetCookie('__Host-a=1; Domain=be-music.app; path=/x; Secure')).toBe('__Host-a=1; Path=/; Secure');
    expect(hostOnlySetCookie('__Host-a=1; Secure')).toBe('__Host-a=1; Path=/; Secure');
  });

  test('leaves a valid __Host- cookie as it means, and other cookies untouched', () => {
    expect(hostOnlySetCookie('__Host-a=1; Path=/; Secure; SameSite=Lax')).toBe(
      '__Host-a=1; Path=/; Secure; SameSite=Lax',
    );
    expect(hostOnlySetCookie('lang=ja; Path=/account; Domain=example.com')).toBe(
      'lang=ja; Path=/account; Domain=example.com',
    );
  });
});

describe('withHostOnlyCookies', () => {
  test('rewrites only the cookies that need it and keeps the response', async () => {
    const headers = new Headers({ 'content-type': 'text/html' });
    headers.append('set-cookie', '__Host-a=1; Path=/confirm; Secure');
    headers.append('set-cookie', 'lang=ja; Path=/account');
    const response = withHostOnlyCookies(new Response('body', { status: 201, headers }));
    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toBe('text/html');
    expect(response.headers.getSetCookie()).toEqual(['__Host-a=1; Path=/; Secure', 'lang=ja; Path=/account']);
    expect(await response.text()).toBe('body');
  });

  test('returns the same response when nothing changes', () => {
    const response = new Response(null, { headers: { 'set-cookie': '__Host-a=1; Path=/; Secure' } });
    expect(withHostOnlyCookies(response)).toBe(response);
  });
});
