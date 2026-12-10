import { describe, expect, it } from 'vite-plus/test';
import {
  embedModeOfAutoPlay,
  embedResumeSeconds,
  embedStageTapPauses,
  embedWaitsToDownload,
  parseEmbedTrack,
  resolveEmbedReleaseURL,
} from './track-url.ts';

const PAGE = 'https://play.be-music.app/embed/';

describe('parseEmbedTrack', () => {
  it('fetches another origin through the proxy and names the archive after the path', () => {
    expect(parseEmbedTrack(`${PAGE}?track=${encodeURIComponent('https://example.com/packs/My%20Song.zip')}`)).toEqual({
      kind: 'archive',
      url: 'https://example.com/packs/My%20Song.zip',
      fetchURL: 'https://play.be-music.app/__url-load-proxy?url=https%3A%2F%2Fexample.com%2Fpacks%2FMy%2520Song.zip',
      fileName: 'My Song.zip',
      mode: 'preview',
    });
  });

  it('fetches this origin directly, resolving a relative URL against the page', () => {
    expect(parseEmbedTrack(`${PAGE}?track=/tracks/demo.zip`)).toMatchObject({
      url: 'https://play.be-music.app/tracks/demo.zip',
      fetchURL: 'https://play.be-music.app/tracks/demo.zip',
      fileName: 'demo.zip',
    });
  });

  it('names an archive without a .zip path as one, so the loader opens it', () => {
    expect(parseEmbedTrack(`${PAGE}?track=https://example.com/download?id=3`)).toMatchObject({
      fileName: 'download.zip',
    });
  });

  it('reads the chart to play on its own from ?chart=', () => {
    expect(parseEmbedTrack(`${PAGE}?track=/tracks/demo.zip&chart=codebmp.bms`)?.chart).toBe('codebmp.bms');
    expect(parseEmbedTrack(`${PAGE}?track=/tracks/demo.zip&chart=%20`)).not.toHaveProperty('chart');
    expect(parseEmbedTrack(`${PAGE}?track=/tracks/demo.zip`)).not.toHaveProperty('chart');
  });

  it('reads ?mode=play as a manual play and anything else as the AUTO preview', () => {
    expect(parseEmbedTrack(`${PAGE}?track=/tracks/demo.zip&mode=play`)?.mode).toBe('play');
    expect(parseEmbedTrack(`${PAGE}?track=/tracks/demo.zip&mode=%20PLAY%20`)?.mode).toBe('play');
    expect(parseEmbedTrack(`${PAGE}?track=/tracks/demo.zip&mode=preview`)?.mode).toBe('preview');
    expect(parseEmbedTrack(`${PAGE}?track=/tracks/demo.zip&mode=auto`)?.mode).toBe('preview');
    expect(parseEmbedTrack(`${PAGE}?track=/tracks/demo.zip`)?.mode).toBe('preview');
  });

  it('waits for a tap before downloading on a phone or tablet, or when the browser saves data', () => {
    expect(embedWaitsToDownload({ touchFirst: true }, undefined)).toBe(true);
    expect(embedWaitsToDownload({ touchFirst: false }, true)).toBe(true);
    expect(embedWaitsToDownload({ touchFirst: false }, false)).toBe(false);
    expect(embedWaitsToDownload({ touchFirst: false }, undefined)).toBe(false);
  });

  it("turns the AUTO checkbox into the AUTO preview or the viewer's play", () => {
    expect(embedModeOfAutoPlay(true)).toBe('preview');
    expect(embedModeOfAutoPlay(false)).toBe('play');
  });

  it('resumes a started play where it was, and starts one not yet started from the top', () => {
    expect(embedResumeSeconds(true, 42.5)).toBe(42.5);
    expect(embedResumeSeconds(false, 42.5)).toBeUndefined();
    expect(embedResumeSeconds(true, 0)).toBeUndefined();
    expect(embedResumeSeconds(true, -1)).toBeUndefined();
    expect(embedResumeSeconds(true, Number.NaN)).toBeUndefined();
    expect(embedResumeSeconds(true, undefined)).toBeUndefined();
  });

  it("lets a tap on the stage pause the AUTO preview but not the viewer's own play", () => {
    expect(embedStageTapPauses('preview')).toBe(true);
    expect(embedStageTapPauses('play')).toBe(false);
  });

  it('reads course file and course name selectors, preserving chart selection when both are supplied', () => {
    expect(
      parseEmbedTrack(`${PAGE}?track=/pack.zip&course=%20courses%2Fdan.lr2crs%20&courseName=Dan&chart=a.bms`),
    ).toMatchObject({ course: 'courses/dan.lr2crs', courseName: 'Dan', chart: 'a.bms' });
    expect(parseEmbedTrack(`${PAGE}?track=/pack.zip&course=%20&courseName=Dan`)).not.toHaveProperty('course');
    expect(parseEmbedTrack(`${PAGE}?track=/pack.zip&courseName=Dan`)).not.toHaveProperty('courseName');
    expect(parseEmbedTrack(`${PAGE}?track=/pack.zip&course=dan.json&courseName=%20`)).not.toHaveProperty('courseName');
  });

  it('reads a Registry release from ?release=, a release ID resolving against the Registry', () => {
    const id = '0190f3a4-5b6c-7d8e-9f01-23456789abcd';
    expect(parseEmbedTrack(`${PAGE}?release=${id}&mode=play`, 'https://registry.preview.be-music.app')).toEqual({
      kind: 'release',
      manifestURL: `https://registry.preview.be-music.app/v0/releases/${id}/manifest`,
      mode: 'play',
    });
    expect(parseEmbedTrack(`${PAGE}?release=${id.toUpperCase()}`)).toMatchObject({
      manifestURL: `https://registry.be-music.app/v0/releases/${id}/manifest`,
    });
    const manifest = 'https://registry.be-music.app/v0/distributions/d/releases/2/manifest';
    expect(parseEmbedTrack(`${PAGE}?release=${encodeURIComponent(manifest)}&chart=a.bms`)).toMatchObject({
      kind: 'release',
      manifestURL: manifest,
      chart: 'a.bms',
    });
  });

  it('prefers ?track= to ?release=, and refuses a release URL that is neither HTTPS nor on the page origin', () => {
    expect(parseEmbedTrack(`${PAGE}?track=/a.zip&release=https://example.com/m.json`)?.kind).toBe('archive');
    expect(resolveEmbedReleaseURL('/local/manifest.json', PAGE, 'https://registry.be-music.app')).toBe(
      'https://play.be-music.app/local/manifest.json',
    );
    expect(resolveEmbedReleaseURL('http://example.com/m.json', PAGE, 'https://registry.be-music.app')).toBeUndefined();
    expect(resolveEmbedReleaseURL('javascript:alert(1)', PAGE, 'https://registry.be-music.app')).toBeUndefined();
    expect(parseEmbedTrack(`${PAGE}?release=`)).toBeUndefined();
  });

  it('reads a Registry catalog from ?catalog=, or a Package by its ID from ?package=', () => {
    const id = '0190f3a4-5b6c-7d8e-9f01-23456789abcd';
    expect(parseEmbedTrack(`${PAGE}?package=${id.toUpperCase()}`, 'https://registry.preview.be-music.app')).toEqual({
      kind: 'catalog',
      catalogURL: `https://registry.preview.be-music.app/v0/catalogs/package/${id}`,
      mode: 'preview',
    });
    const catalog = 'https://registry.be-music.app/preview/packages/token/catalog.json';
    expect(parseEmbedTrack(`${PAGE}?catalog=${encodeURIComponent(catalog)}&package=${id}&mode=play`)).toEqual({
      kind: 'catalog',
      catalogURL: catalog,
      mode: 'play',
    });
    expect(parseEmbedTrack(`${PAGE}?release=${id}&package=${id}`)?.kind).toBe('release');
    expect(parseEmbedTrack(`${PAGE}?package=not-an-id`)).toBeUndefined();
  });

  it('reads a Package from ?compilation=, its name before', () => {
    const id = '0190f3a4-5b6c-7d8e-9f01-23456789abcd';
    expect(parseEmbedTrack(`${PAGE}?compilation=${id}`, 'https://registry.example')).toEqual({
      kind: 'catalog',
      catalogURL: `https://registry.example/v0/catalogs/package/${id}`,
      mode: 'preview',
    });
    expect(parseEmbedTrack(`${PAGE}?catalog=http://example.com/catalog.json`)).toBeUndefined();
  });

  it('refuses a missing track and URLs the embed cannot fetch', () => {
    expect(parseEmbedTrack(PAGE)).toBeUndefined();
    expect(parseEmbedTrack(`${PAGE}?track=javascript:alert(1)`)).toBeUndefined();
    expect(parseEmbedTrack(`${PAGE}?track=http://example.com/a.zip`)).toBeUndefined();
  });
});
