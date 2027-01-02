import { renderServiceFooter as renderFooter } from './server.ts';
import { describe, expect, test } from 'vite-plus/test';
import { SERVICE_CSS } from './index.ts';
import {
  SERVICE_COPYRIGHT,
  SERVICE_FOOTER_CLASS,
  SERVICE_FOOTER_COLUMNS_CLASS,
  SERVICE_FOOTER_LINK_CLASS,
  configuredServiceOrigins,
  serviceHrefs,
  serviceOrigins,
  serviceSite,
} from './footer.ts';

const renderServiceFooter = (input: Parameters<typeof renderFooter>[0] = {}) =>
  renderFooter(input).replace(/\s+/g, ' ').replace(/>\s+</g, '><').replace(/\s+>/g, '>');

describe('serviceSite', () => {
  test('keeps each environment with its own siblings', () => {
    expect(serviceSite('be-music.app')).toBe('be-music.app');
    expect(serviceSite('preview.be-music.app')).toBe('preview.be-music.app');
    expect(serviceSite('accounts.be-music.app')).toBe('be-music.app');
    expect(serviceSite('accounts.preview.be-music.app')).toBe('preview.be-music.app');
    expect(serviceSite('play.preview.be-music.app')).toBe('preview.be-music.app');
    expect(serviceSite('scoreboard.be-music.app')).toBe('be-music.app');
    expect(serviceSite('donate.preview.be-music.app')).toBe('preview.be-music.app');
    expect(serviceSite('registry.be-music.app')).toBe('be-music.app');
    expect(serviceSite('registry.preview.be-music.app')).toBe('preview.be-music.app');
    expect(serviceSite('PLAY.be-music.app')).toBe('be-music.app');
  });

  test('follows a branch Preview of the preview Player and uses production elsewhere', () => {
    expect(serviceSite('feature-x-play-preview.be-music.workers.dev')).toBe('preview.be-music.app');
    expect(serviceSite('localhost')).toBe('be-music.app');
    expect(serviceSite('scoreboard.example')).toBe('example');
  });
});

describe('serviceOrigins', () => {
  test('links the four services of the same environment', () => {
    expect(serviceOrigins('play.be-music.app')).toEqual({
      dashboard: 'https://be-music.app/',
      play: 'https://play.be-music.app/',
      scoreboard: 'https://scoreboard.be-music.app/',
      registry: 'https://registry.be-music.app/',
    });
    expect(serviceOrigins('scoreboard.preview.be-music.app').play).toBe('https://play.preview.be-music.app/');
    expect(serviceOrigins('registry.preview.be-music.app').play).toBe('https://play.preview.be-music.app/');
    expect(serviceOrigins('localhost').dashboard).toBe('https://be-music.app/');
  });
});

describe('configuredServiceOrigins', () => {
  test('links each configured service by its origin', () => {
    expect(
      configuredServiceOrigins({
        dashboard: 'https://dashboard.someone.workers.dev',
        play: 'https://play.someone.workers.dev/',
        scoreboard: 'https://scoreboard.someone.workers.dev/api/auth',
        registry: 'https://registry.someone.workers.dev/drafts',
      }),
    ).toEqual({
      dashboard: 'https://dashboard.someone.workers.dev/',
      play: 'https://play.someone.workers.dev/',
      scoreboard: 'https://scoreboard.someone.workers.dev/',
      registry: 'https://registry.someone.workers.dev/',
    });
  });

  test('leaves out an empty, malformed or non-web value', () => {
    expect(configuredServiceOrigins({})).toEqual({});
    expect(configuredServiceOrigins({ dashboard: ' ', play: 'not a url', scoreboard: 'javascript:alert(1)' })).toEqual(
      {},
    );
  });

  test('wins over the origins derived from the host in the footer', () => {
    const html = renderServiceFooter({
      current: 'scoreboard',
      hostname: 'scoreboard-preview.someone.workers.dev',
      origins: configuredServiceOrigins({
        dashboard: 'https://dashboard-preview.someone.workers.dev',
        play: 'https://play-preview.someone.workers.dev',
      }),
    });
    expect(html).toContain('href="https://dashboard-preview.someone.workers.dev/dashboard">Dashboard</a>');
    expect(html).not.toContain('Accounts');
    expect(html).toContain('href="https://play-preview.someone.workers.dev/">Play</a>');
  });
});

describe('serviceHrefs', () => {
  test('opens each service at its top page and the Dashboard at its own', () => {
    expect(serviceHrefs({ hostname: 'play.be-music.app' })).toEqual({
      dashboard: 'https://be-music.app/dashboard',
      play: 'https://play.be-music.app/',
      scoreboard: 'https://scoreboard.be-music.app/',
      registry: 'https://registry.be-music.app/',
    });
  });

  test('takes the configured origins, with or without a trailing slash', () => {
    const origins = { play: 'https://play.example/', scoreboard: '' };
    const hrefs = serviceHrefs({ hostname: 'be-music.app', origins });
    expect(hrefs.play).toBe('https://play.example/');
    expect(hrefs.scoreboard).toBe('https://scoreboard.be-music.app/');
    for (const dashboard of ['https://dashboard.example', 'https://dashboard.example/'])
      expect(serviceHrefs({ origins: { dashboard } }).dashboard).toBe('https://dashboard.example/dashboard');
  });
});

describe('renderServiceFooter', () => {
  test('matches the centered header width and horizontal padding at every breakpoint', () => {
    expect(SERVICE_FOOTER_CLASS.split(' ')).toEqual(expect.arrayContaining(['mx-auto', 'max-w-5xl', 'px-4']));
    expect(SERVICE_FOOTER_CLASS).not.toMatch(/:(?:max-w|px)-/);
  });

  test('links the other services and leaves the current one as text', () => {
    const html = renderServiceFooter({ current: 'registry', hostname: 'registry.preview.be-music.app' });
    expect(html).toContain(`class="${SERVICE_FOOTER_CLASS}"`);
    expect(html).toContain('<span aria-current="page">Registry</span>');
    expect(html).not.toContain('>Registry</a>');
    expect(html).toContain(
      `<a class="${SERVICE_FOOTER_LINK_CLASS}" data-service="dashboard" href="https://preview.be-music.app/dashboard">Dashboard</a>`,
    );
    expect(html).toContain('href="https://play.preview.be-music.app/">Play</a>');
    expect(html).toContain('href="https://scoreboard.preview.be-music.app/">Scoreboard</a>');
    expect(html).not.toContain('Donate');
    expect(html).toContain(`<p>${SERVICE_COPYRIGHT}</p>`);
    expect(html).toContain(
      '<p lang="en">Because Be-Music is in Public Beta, unavoidable circumstances may require us to delete scores and account data.</p>',
    );
    expect(html.indexOf('</nav>')).toBeLessThan(html.indexOf('Because Be-Music is in Public Beta,'));
    expect(html.indexOf('Because Be-Music is in Public Beta,')).toBeLessThan(html.indexOf(SERVICE_COPYRIGHT));
    expect(html).not.toContain('>beta</span>');
    expect(html).not.toContain('>Beta</span>');
    expect(html).not.toContain('パブリックベータ');
  });

  test('states Public Beta in the page language, or both languages for the player', () => {
    const japanese = renderServiceFooter({ current: 'dashboard', locale: 'ja' });
    expect(japanese).toContain(
      '<p lang="ja">パブリックベータのため、やむを得ない事情により、スコアや登録データを削除する場合があります。</p>',
    );
    expect(japanese).not.toContain('Public Beta');
    const both = renderServiceFooter({ current: 'play', locale: 'both' });
    expect(both).toContain(
      '<p data-public-beta-notice="en" lang="en">Because Be-Music is in Public Beta, unavoidable circumstances may require us to delete scores and account data.</p>',
    );
    expect(both).toContain(
      '<p data-public-beta-notice="ja" lang="ja" hidden>パブリックベータのため、やむを得ない事情により、スコアや登録データを削除する場合があります。</p>',
    );
    expect(both.indexOf('data-public-beta-notice="en"')).toBeLessThan(both.indexOf('data-public-beta-notice="ja"'));
  });

  test('lays out the build line, links, and copyright in one full-width row', () => {
    const html = renderServiceFooter({
      current: 'play',
      layout: 'columns',
      publicBeta: false,
      buildInfo: { builtAt: '2026-11-02T18:28:10Z', revision: 'c1013c20aaaa' },
    });
    expect(html).toContain(`class="${SERVICE_FOOTER_COLUMNS_CLASS}"`);
    expect(SERVICE_FOOTER_COLUMNS_CLASS).toContain('w-full');
    expect(SERVICE_FOOTER_COLUMNS_CLASS).not.toContain('max-w-');
    expect(html).not.toContain('Public Beta');
    expect(html).toContain('<div class="sm:justify-self-start"><span class="build-info">Built ');
    expect(html).toContain(`<p class="sm:justify-self-end">${SERVICE_COPYRIGHT}</p>`);
    expect(html.indexOf('build-info')).toBeLessThan(html.indexOf('<nav'));
    expect(html).toContain('<span class="whitespace-nowrap">Revision <code');
    expect(html).toContain('order-first');
    expect(html).toContain('lg:order-none');
    expect(html.indexOf('<nav')).toBeLessThan(html.indexOf(SERVICE_COPYRIGHT));
  });

  test('keeps the Public Beta line above the columns, across the row', () => {
    const html = renderServiceFooter({ layout: 'columns', siteHTML: 'Be-Music' });
    expect(html).toContain(
      '<div class="order-first sm:col-span-2 lg:col-span-3"><p lang="en">Because Be-Music is in Public Beta, unavoidable circumstances may require us to delete scores and account data.</p></div>',
    );
    expect(html).toContain(`<p class="sm:justify-self-end">Be-Music · ${SERVICE_COPYRIGHT}</p>`);
  });

  test('keeps a configured origin and escapes it', () => {
    const html = renderServiceFooter({
      current: 'dashboard',
      hostname: 'be-music.app',
      origins: { play: 'https://play.example/?a=1&b="<' },
    });
    expect(html).toContain('href="https://play.example/?a=1&amp;b=&quot;&lt;">Play</a>');
    expect(html).toContain('href="https://scoreboard.be-music.app/">Scoreboard</a>');
    expect(html).toContain('<span aria-current="page">Dashboard</span>');
  });

  test('orders site content, copyright, and the build line', () => {
    const html = renderServiceFooter({
      current: 'scoreboard',
      hostname: 'scoreboard.be-music.app',
      navLabel: 'サービス',
      siteHTML: '<a href="/about">About</a>',
      buildInfo: { builtAt: '2026-10-20T08:00:00Z', revision: '0123456789abcdef' },
    });
    const nav = html.indexOf('<nav');
    const site = html.indexOf('<div class="space-y-2"><a href="/about">About</a></div>');
    const copyright = html.indexOf(SERVICE_COPYRIGHT);
    const built = html.indexOf('2026-10-20 08:00:00 UTC');
    expect(nav).toBeGreaterThan(-1);
    expect(nav).toBeLessThan(site);
    expect(site).toBeLessThan(copyright);
    expect(copyright).toBeLessThan(built);
    expect(html).toContain('aria-label="サービス"');
    expect(html).toContain('>01234567</code>');
    expect(html).toContain('<span aria-current="page">Scoreboard</span>');
  });

  test('omits an empty site row and an absent build line', () => {
    const html = renderServiceFooter({ current: 'play', hostname: 'play.be-music.app', siteHTML: '' });
    expect(html).not.toContain('<div class="space-y-2">');
    expect(html).not.toContain('build-info');
    expect(html).not.toContain('service-page-footer');
    expect(renderServiceFooter({ current: 'play', className: 'service-page-footer' })).toContain('service-page-footer');
  });

  test('on Donate, every one of the four services is a link', () => {
    const html = renderServiceFooter({ hostname: 'donate.be-music.app' });
    for (const label of ['Dashboard', 'Play', 'Scoreboard', 'Registry']) {
      expect(html).toContain(`>${label}</a>`);
      expect(html).not.toContain(`>${label}</span>`);
    }
  });
});

describe('footer classes in the shared stylesheet', () => {
  test('compiles the footer utilities Accounts and Dashboard inline', () => {
    expect(SERVICE_CSS).toContain('.space-y-2');
    expect(SERVICE_CSS).toContain('.underline-offset-4');
  });
});

test('keeps related links beside service navigation and escapes custom notice text', () => {
  const html = renderServiceFooter({
    locale: 'ja',
    current: 'registry',
    siteLinks: [
      { href: '/help?a=1&b=2', label: '<Help>' },
      { href: 'https://example.org', label: 'Source', newTabTitle: 'New tab' },
    ],
    publicBeta: '<notice>',
  });
  expect(html).toContain('aria-label="サービス"');
  expect(html).toContain('aria-label="関連リンク"');
  expect(html).toContain('href="/help?a=1&amp;b=2">&lt;Help&gt;</a>');
  expect(html).toContain('target="_blank" rel="noopener noreferrer" title="New tab"');
  expect(html).toContain('<p lang="ja">&lt;notice&gt;</p>');
  expect(html.lastIndexOf('</nav>')).toBeLessThan(html.indexOf('&lt;notice&gt;'));
  expect(html.indexOf('&lt;notice&gt;')).toBeLessThan(html.indexOf(SERVICE_COPYRIGHT));
  expect(renderServiceFooter({ siteLinks: [] })).not.toContain('Related links');
});

test('opens only the requested service links in new tabs and keeps the preview host', () => {
  const input = { current: 'play', locale: 'ja', hostname: 'play.preview.be-music.app' } as const;
  const help = renderServiceFooter({ ...input, serviceLinksNewTab: true });
  expect(help).toContain(
    'href="https://preview.be-music.app/dashboard" target="_blank" rel="noopener noreferrer" title="新しいタブで開きます"',
  );
  expect(help.match(/target="_blank"/g)).toHaveLength(3);
  expect(renderServiceFooter(input)).not.toContain('target="_blank"');
});

describe('release history', () => {
  const input = {
    buildInfo: { builtAt: '2027-01-03T00:00:00Z', revision: 'abcdef123456' },
    release: {
      version: '1.1.0',
      initial: '1.0.0',
      changes: [
        {
          version: '1.1.0',
          date: '2027-01-02',
          items: [
            { en: 'Added search', ja: '検索を追加' },
            { en: 'Added filters', ja: '絞り込みを追加' },
          ],
        },
      ],
    },
  };
  test.each([
    'be-music.app',
    'accounts.be-music.app',
    'registry.be-music.app',
    'play.be-music.app',
    'scoreboard.be-music.app',
  ])('shows release notes on %s', (hostname) => {
    const page = renderServiceFooter({ ...input, hostname, locale: 'ja' });
    expect(page).toContain('title="abcdef123456"');
    expect(page).toMatch(/popovertarget="service-releases">\s*v1\.1\.0/);
    expect(page).toContain('<li>検索を追加</li><li>絞り込みを追加</li>');
    expect(page).not.toContain('Added search');
    expect(page.indexOf('Initial Release')).toBeGreaterThan(page.indexOf('検索を追加'));
    expect(renderServiceFooter({ ...input, hostname, layout: 'columns' })).toContain('Added search');
  });
  test.each(['localhost', 'preview.be-music.app', 'registry.preview.be-music.app', 'play.be-music.app.example'])(
    'keeps revision on %s',
    (hostname) => {
      const page = renderServiceFooter({ ...input, hostname });
      expect(page).toContain('>abcdef12</code>');
      expect(page).not.toContain('service-releases');
    },
  );
});
