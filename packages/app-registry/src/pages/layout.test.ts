import { expect, test } from 'vite-plus/test';
import { html } from '@be-music/service-web-theme/server';
import { authorSectionOf, renderPage } from './layout.ts';

test.each([
  ['/tracks', '/studio/tracks', '/teams/band/tracks/x', '/drafts/x'],
  ['/packages', '/studio/packages', '/packages/x', '/packages/x/edit'],
  ['/courses', '/studio/courses', '/courses/x', '/courses/x/edit'],
  ['/difficulty-tables', '/studio/tables', '/tables/x/', '/tables/x/edit'],
])('switches between %s and %s from lists and detail pages', (published, registrations, detail, edit) => {
  for (const path of [published, registrations, detail, edit]) {
    const mine = path === registrations || path === edit;
    const current = mine ? registrations : published;
    const page = renderPage(
      { locale: 'ja', showCoursesAndTables: true, requestURL: `https://registry.be-music.app${path}` },
      '',
      html``,
    );
    const scope = page.split('data-registry-scope')[1]!.split('</nav>')[0]!.replace(/\s+/g, ' ');
    expect(scope).toContain('探す');
    expect(scope).toContain('Studio');
    expect(scope).toContain('lucide-compass');
    expect(scope).toContain('lucide-panels-top-left');
    // Inside Studio, its scope link leads back to its overview.
    expect(scope).toContain(`href="${mine ? '/studio' : current}" aria-current="true"`);
    expect(scope).toContain(`href="${mine ? published : registrations}"`);
    expect(scope.match(/aria-current/g)).toHaveLength(1);
    for (const marker of ['data-registry-sections', 'id="registry-navigation"']) {
      const links = page.split(marker)[1]!.split('</nav>')[0]!.replace(/\s+/g, ' ');
      expect(links).toContain(`href="${current}" aria-current="${path === current ? 'page' : 'location'}"`);
      expect(links).not.toContain(`href="${mine ? published : registrations}"`);
      expect(links.includes('href="/artists"')).toBe(!mine);
      expect(links.includes('href="/settings"')).toBe(mine);
      expect(links.includes('href="/teams"')).toBe(mine);
    }
  }
});

test('marks the guide as where the reader is, not the lists', () => {
  const scopeOf = (path: string) =>
    renderPage({ locale: 'ja', requestURL: `https://registry.be-music.app${path}` }, '', html``)
      .split('data-registry-scope')[1]!
      .split('</nav>')[0]!
      .replace(/\s+/g, ' ');
  const guide = scopeOf('/guide');
  expect(guide).toContain('href="/guide" aria-current="true"');
  expect(guide.match(/aria-current/g)).toHaveLength(1);
  const tracks = scopeOf('/tracks');
  expect(tracks).toContain('href="/guide"');
  expect(tracks).not.toContain('href="/guide" aria-current');
});

test('places the upload terms in Studio', () => {
  const page = renderPage({ locale: 'ja', requestURL: 'https://registry.be-music.app/terms' }, '', html``);
  const row = (marker: string) => page.split(marker)[1]!.split('</nav>')[0]!.replace(/\s+/g, ' ');
  const scope = row('data-registry-scope');
  expect(scope).toContain('href="/studio" aria-current="true"');
  expect(scope.match(/aria-current/g)).toHaveLength(1);
  const sections = row('data-registry-sections');
  expect(sections).toContain('href="/studio/tracks"');
  expect(sections).not.toContain('aria-current');
});

test('draws one underline under the current link of each header row, for the page change to slide', () => {
  const page = renderPage({ locale: 'ja', requestURL: 'https://registry.be-music.app/packages/x' }, '', html``);
  const row = (marker: string) => page.split(marker)[1]!.split('</nav>')[0]!.replace(/\s+/g, ' ');
  const scope = row('data-registry-scope');
  expect(scope.match(/data-nav-underline="scope"/g)).toHaveLength(1);
  expect(scope).toMatch(/aria-current="true"[^<]*>(?:(?!<\/a>).)*data-nav-underline="scope"/);
  const sections = row('data-registry-sections');
  expect(sections.match(/data-nav-underline="section"/g)).toHaveLength(1);
  expect(sections).toMatch(/href="\/packages" aria-current="location"(?:(?!<\/a>).)*data-nav-underline="section"/);
  // The menu for narrow screens marks its current link without an underline.
  expect(row('id="registry-navigation"')).not.toContain('data-nav-underline');
});

test("names the service once in a page's title", () => {
  const titleOf = (title: string) =>
    renderPage({ locale: 'ja', requestURL: 'https://registry.be-music.app/' }, title, html``)
      .split('<title>')[1]!
      .split('</title>')[0]!
      .replaceAll(/<!--.*?-->/g, '');
  expect(titleOf('楽曲')).toBe('楽曲 · Be-Music Registry');
  expect(titleOf('Be-Music Registry')).toBe('Be-Music Registry');
});

test.each(['en', 'ja'] as const)('links to the guide and upload terms in the %s footer', (locale) => {
  const page = renderPage({ locale, requestURL: 'https://registry.be-music.app/' }, '', html``);
  const footer = page.slice(page.lastIndexOf('<footer'));
  expect(footer).toContain(`href="/guide">${locale === 'ja' ? 'BMS を公開する方へ' : 'Guide for authors'}</a>`);
  expect(footer).toContain(
    `href="/terms">${locale === 'ja' ? 'アップロードの利用規約' : 'Terms of use for uploads'}</a>`,
  );
});

test('keeps transfers under Studio’s tracks', () => {
  for (const path of ['/studio/transfers', '/studio/transfers/new']) expect(authorSectionOf(path)).toBe('tracks');
});
