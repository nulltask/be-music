import { describe, expect, it } from 'vite-plus/test';
import { checkManifestURL, isHTTPSOrigin } from './manifest-url.ts';

describe('checkManifestURL', () => {
  it.each([
    'files/a.ogg',
    '../x/y.json',
    '/releases/x',
    'HTTPS://usercontent.be-music.app/a',
    'https://usercontent.be-music.app/a%20b?x=1#y',
  ])('accepts %j', (url) => {
    expect(checkManifestURL(url)).toBeUndefined();
  });

  it.each([
    ['', 'empty'],
    ['a b', 'whitespace'],
    ['a\\b', 'backslash'],
    ['http://example.com/', 'scheme'],
    ['data:text/plain,x', 'scheme'],
    ['javascript:alert(1)', 'scheme'],
    ['file:///etc/passwd', 'scheme'],
    ['//example.com/x', 'scheme-relative'],
    ['https://user:pass@example.com/', 'credentials'],
    ['https://user@example.com/', 'credentials'],
    ['https://[::1', 'invalid'],
  ])('refuses %j as %s', (url, problem) => {
    expect(checkManifestURL(url)).toBe(problem);
  });
});

describe('isHTTPSOrigin', () => {
  it('accepts only a bare HTTPS origin', () => {
    expect(isHTTPSOrigin('https://registry.be-music.app')).toBe(true);
    expect(isHTTPSOrigin('https://localhost:8787')).toBe(true);
    expect(isHTTPSOrigin('https://registry.be-music.app/')).toBe(false);
    expect(isHTTPSOrigin('https://registry.be-music.app/v0')).toBe(false);
    expect(isHTTPSOrigin('https://Registry.be-music.app')).toBe(false);
    expect(isHTTPSOrigin('http://registry.be-music.app')).toBe(false);
    expect(isHTTPSOrigin('registry.be-music.app')).toBe(false);
  });
});
