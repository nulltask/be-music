import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import { DEFAULT_ADD_ON_POLICY } from '../db/schema.ts';
import { browseText } from './browse-text.ts';
import { guideBody } from './guide-pages.ts';
import { registrationOptions } from './draft-pages.ts';
import { pageText } from './text.ts';

const guide = (locale: 'en' | 'ja', intakePaused = false) => renderHTML(guideBody(locale, { intakePaused }));

describe('the guide for authors', () => {
  test('has the same sections and items in both languages', () => {
    const shape = (locale: 'en' | 'ja') =>
      [...guide(locale).matchAll(/<(h[1-3]|dt|dd|li)\b/g)].map((match) => match[1]);
    expect(shape('ja')).toEqual(shape('en'));
    expect(shape('en').filter((tag) => tag === 'h2')).toHaveLength(5);
  });

  test('links Studio only while it accepts new tracks', () => {
    expect(guide('en')).toContain('href="/studio"');
    expect(guide('en')).not.toContain('data-intake-paused');
    expect(guide('en', true)).not.toContain('href="/studio"');
    expect(guide('en', true)).toContain('data-intake-paused');
    expect(guide('en', true)).toContain('href="/terms"');
  });

  test('states the limits the uploads are held to', () => {
    expect(guide('en')).toContain('up to 2 GB per track, and 512 MB per file');
    expect(guide('en')).toContain('up to 10,000 files and 200 charts');
  });

  // The guide names what a registration starts with; a changed default has to change it too.
  test('names the initial settings the registration form starts with', () => {
    const form = renderHTML(registrationOptions(pageText('ja'), 'ja'));
    const checked = (value: string) => new RegExp(`value="?${value}"?[^>]*\\schecked`).test(form);
    expect(checked('public')).toBe(true);
    expect(checked('originalDownload')).toBe(true);
    expect(checked('bemuseDistribution')).toBe(false);
    expect(checked('yes')).toBe(false);
    const initial = [...guide('ja').matchAll(/初期設定：([^<]+)</g)].map((match) => match[1]);
    expect(initial).toEqual([
      '公開',
      '許可する',
      '許可しない',
      browseText('ja').addOns.policies[DEFAULT_ADD_ON_POLICY],
      '許可しない',
    ]);
  });
});
