import { describe, expect, test } from 'vite-plus/test';
import { headAssetsOf, isPage, languageOf, navigationPath, sameHeadAssets, followsInPlace } from './navigation-path.ts';

const HERE = 'https://registry.example/studio/tracks?q=a';
const link = (url: string, extra: Partial<Parameters<typeof navigationPath>[0]> = {}) =>
  navigationPath({ url, target: '', ...extra }, HERE);

describe('navigationPath', () => {
  test('opens the Registry pages in place, with their query and fragment', () => {
    expect(link('/drafts/1')).toBe('/drafts/1');
    expect(link('https://registry.example/tracks?q=b&cursor=c')).toBe('/tracks?q=b&cursor=c');
    expect(link('/studio/packages#new-package-dialog')).toBe('/studio/packages#new-package-dialog');
    expect(link('/studio/tracks')).toBe('/studio/tracks');
  });

  test('leaves other sites, browsing contexts and downloads to the browser', () => {
    expect(link('https://play.example/')).toBeUndefined();
    expect(link('/drafts/1', { target: '_blank' })).toBeUndefined();
    expect(link('/drafts/1', { target: '_self' })).toBe('/drafts/1');
    expect(link('/drafts/1/archive.zip', { download: true })).toBeUndefined();
    expect(link('/drafts/1', { fullLoad: true })).toBeUndefined();
  });

  test('leaves paths that are not pages to the browser', () => {
    expect(link('/api/auth/manage')).toBeUndefined();
    expect(link('/api')).toBeUndefined();
    expect(link('/v0/drafts/1')).toBeUndefined();
    expect(link('/assets/client.js')).toBeUndefined();
    expect(link('/apis')).toBe('/apis');
  });

  test('leaves a fragment of the page in view to the browser', () => {
    expect(link('#settings')).toBeUndefined();
    expect(link('/studio/tracks?q=a#settings')).toBeUndefined();
    expect(link('/studio/tracks?q=b#settings')).toBe('/studio/tracks?q=b#settings');
  });

  test('takes no URL it cannot read', () => {
    expect(link('http://[')).toBeUndefined();
  });
});

describe('isPage', () => {
  test('takes HTML only', () => {
    expect(isPage('text/html; charset=utf-8')).toBe(true);
    expect(isPage('TEXT/HTML')).toBe(true);
    expect(isPage('text/html-sandboxed')).toBe(false);
    expect(isPage('application/json')).toBe(false);
    expect(isPage('application/zip')).toBe(false);
    expect(isPage(null)).toBe(false);
  });
});

describe('languageOf', () => {
  test("reads the page's language", () => {
    expect(languageOf('<!doctype html>\n<html lang="ja" class="scroll-pt-32"><head>')).toBe('ja');
    expect(languageOf("<html class='a' lang='en'>")).toBe('en');
    expect(languageOf('<html lang=en-GB>')).toBe('en-GB');
  });

  test('takes nothing from a page that declares no language', () => {
    expect(languageOf('<html><head><meta lang="ja">')).toBeUndefined();
    expect(languageOf('')).toBeUndefined();
  });
});

describe('headAssetsOf', () => {
  const page = (css: string, script = '/assets/client.1.js') =>
    `<!doctype html><html lang="ja"><head><meta charset="utf-8" /><title>a</title>` +
    `<link rel="stylesheet" href="${css}" /><!--lit--><script src=${script} defer></script></head>` +
    `<body><link rel="stylesheet" href="/in-body.css" /><script src="/in-body.js"></script></body></html>`;

  test("reads the stylesheets and scripts the page's head loads, in order", () => {
    expect(headAssetsOf(page('/assets/service.a.css'))).toEqual(['/assets/service.a.css', '/assets/client.1.js']);
    expect(headAssetsOf("<head><link href='/x.css' rel='stylesheet'><link rel=icon href=/i.png></head>")).toEqual([
      '/x.css',
    ]);
    expect(headAssetsOf('<p>no head</p>')).toEqual([]);
  });

  test('tells a page whose stylesheet or script changed since the page in view loaded', () => {
    expect(sameHeadAssets(page('/assets/service.a.css'), page('/assets/service.a.css'))).toBe(true);
    expect(sameHeadAssets(page('/assets/service.b.css'), page('/assets/service.a.css'))).toBe(false);
    expect(sameHeadAssets(page('/assets/service.a.css', '/assets/client.2.js'), page('/assets/service.a.css'))).toBe(
      false,
    );
  });
});

describe('followsInPlace', () => {
  const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  test('takes a plain click', () => {
    expect(followsInPlace(plain)).toBe(true);
  });
  test('leaves clicks that open the link elsewhere to the browser', () => {
    expect(followsInPlace({ ...plain, metaKey: true })).toBe(false);
    expect(followsInPlace({ ...plain, ctrlKey: true })).toBe(false);
    expect(followsInPlace({ ...plain, shiftKey: true })).toBe(false);
    expect(followsInPlace({ ...plain, button: 1 })).toBe(false);
  });
});
