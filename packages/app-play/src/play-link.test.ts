import { describe, expect, test } from 'vite-plus/test';
import { parsePlayLink, parsePlayLinkContext, withoutPlayLink } from './play-link.ts';

const registry = 'https://registry.be-music.app';
const release = '018bcfe5-6800-7000-8000-00000000000A';
const chart = '018bcfe5-6800-7000-8000-000000000001';

describe('parsePlayLink', () => {
  test('reads a release ID on the Registry, its chart and the page it came from', () => {
    const href = `https://play.be-music.app/?release=${release}&chart=${chart}&from=package:${release}`;
    expect(parsePlayLink(href, registry)).toEqual({
      manifestURL: `${registry}/v0/releases/${release.toLowerCase()}/manifest`,
      chartId: chart,
      from: { kind: 'package', id: release.toLowerCase() },
    });
  });

  test('reads a manifest URL as given, as an external catalog release', () => {
    const manifest = 'https://example.com/r/manifest.json';
    expect(parsePlayLink(`https://play.be-music.app/?release=${encodeURIComponent(manifest)}`, registry)).toEqual({
      manifestURL: manifest,
    });
  });

  test('is nothing without a release, or for one the player may not read', () => {
    expect(parsePlayLink('https://play.be-music.app/?chart=x', registry)).toBeUndefined();
    expect(parsePlayLink('https://play.be-music.app/?release=http://example.com/m.json', registry)).toBeUndefined();
  });
});

describe('parsePlayLinkContext', () => {
  test('reads a Package, a creator and a difficulty table level', () => {
    expect(parsePlayLinkContext(`creator:${release}`)).toEqual({ kind: 'creator', id: release.toLowerCase() });
    expect(parsePlayLinkContext('table:insane:★12')).toEqual({ kind: 'table', id: 'insane', level: '★12' });
    expect(parsePlayLinkContext('table:insane')).toEqual({ kind: 'table', id: 'insane' });
  });

  test('ignores a page it does not know', () => {
    expect(parsePlayLinkContext('package:not-an-id')).toBeUndefined();
    expect(parsePlayLinkContext('search:x')).toBeUndefined();
    expect(parsePlayLinkContext(null)).toBeUndefined();
  });
});

describe('withoutPlayLink', () => {
  test("takes the link's parameters out and keeps the others", () => {
    expect(
      withoutPlayLink(
        `https://play.be-music.app/?release=${release}&chart=${chart}&from=x&course=y&resolution=0.5#top`,
      ),
    ).toBe('https://play.be-music.app/?resolution=0.5#top');
  });
});
