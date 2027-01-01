import { collectResultSync } from '@lit-labs/ssr/lib/render-result.js';
import { render } from '@lit-labs/ssr';
import { afterEach, expect, test, vi } from 'vite-plus/test';

/** Normalize Lit boundary comments and source formatting for markup assertions. */
async function shellHTML(): Promise<string> {
  const { PLAYER_APP_TEMPLATE } = await import('./dom-template.ts');
  return collectResultSync(render(PLAYER_APP_TEMPLATE))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .replace(/\s+>/g, '>');
}

/** The page without stubbed build globals, rendered once for the tests that read it as it is. */
let plainShellHTML: Promise<string> | undefined;
const plainShell = (): Promise<string> => (plainShellHTML ??= shellHTML());

/**
 * Each render imports the page's whole template graph afresh (`vi.resetModules`), seconds of work that a loaded machine
 * stretches past the default timeout.
 */
const TEMPLATE_IMPORT_TIMEOUT = { timeout: 30_000 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
test('opens on selection with only the local actions outside the drop card', TEMPLATE_IMPORT_TIMEOUT, async () => {
  const page = await plainShell();
  expect(page).toContain('class="shell no-chart"');
  const actions = page.slice(page.indexOf('class="select-start"'), page.indexOf('<main'));
  // The Registry's new tracks and packages are folders of the selection, not of the header.
  expect(actions).not.toContain('Registry');
  expect(actions).not.toContain('data-discover');
  expect(actions).toContain('Drop a folder or ZIP here');
  expect(actions).toContain('Open folder');
  expect(actions).toContain('Open ZIP');
});

test('shows fixed build metadata in the page footer and the help overlay', TEMPLATE_IMPORT_TIMEOUT, async () => {
  vi.stubGlobal('__BE_MUSIC_BUILD_TIME__', '2026-10-20T08:00:00Z');
  vi.stubGlobal('__BE_MUSIC_BUILD_REVISION__', '0123456789abcdef');
  const pageHTML = await shellHTML();
  expect(pageHTML.match(/>2026-10-20 08:00:00 UTC<\/time>/g)).toHaveLength(2);
  expect(pageHTML.match(/<be-music-local-time/g)).toHaveLength(2);
  expect(pageHTML.match(/>01234567<\/code>/g)).toHaveLength(2);
  const help = pageHTML.split('id="help-modal"')[1]!.split('</dialog>')[0]!;
  const helpFooter = help.slice(help.lastIndexOf('<footer'));
  expect(helpFooter).toContain('help-service-footer');
  expect(helpFooter).not.toContain('service-page-footer');
  expect(helpFooter).toContain('aria-current="page">Play</span>');
  expect(helpFooter).toContain('© 2026 Be-Music Dev Team · MIT License');
  expect(helpFooter).toContain('>01234567</code>');
  expect(helpFooter.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(3);
  for (const service of ['dashboard', 'scoreboard', 'registry'])
    expect(helpFooter).toContain(`data-service="${service}"`);
  expect(help.indexOf('<footer')).toBeGreaterThan(help.indexOf('id="help-pane-oss"'));
  const footer = pageHTML.slice(pageHTML.lastIndexOf('<footer'));
  expect(footer).toContain('service-page-footer');
  expect(footer).toContain('aria-current="page">Play</span>');
  expect(footer).not.toContain('>Play</a>');
  expect(footer).toContain('href="https://be-music.app/dashboard">Dashboard</a>');
  expect(footer).toContain('href="https://registry.be-music.app/">Registry</a>');
  expect(footer).not.toContain('>Accounts</a>');
  expect(footer).toContain('href="https://scoreboard.be-music.app/">Scoreboard</a>');
  expect(footer).toContain('© 2026 Be-Music Dev Team · MIT License');
  // Build line on the left, service links in the centre, copyright on the right.
  expect(footer.indexOf('class="build-info"')).toBeLessThan(footer.indexOf('<nav'));
  expect(footer.indexOf('<nav')).toBeLessThan(footer.indexOf('© 2026 Be-Music Dev Team'));
  // Public Beta sits in the drop card, not the footer.
  expect(footer).not.toContain('data-public-beta-notice');
  const dropCard = pageHTML.slice(pageHTML.indexOf('class="card drop-card'), pageHTML.indexOf('id="skin-drop"'));
  expect(dropCard).toContain(
    '<p data-public-beta-notice="en" lang="en">Because Be-Music is in Public Beta, unavoidable circumstances may require us to delete scores and account data.</p>',
  );
  expect(dropCard).toContain(
    '<p data-public-beta-notice="ja" lang="ja" hidden>パブリックベータのため、やむを得ない事情により、スコアや登録データを削除する場合があります。</p>',
  );
  // The card's content scrolls on a short screen, and the close button stays out of the scrolling part.
  const dropCardBody = dropCard.indexOf('class="drop-card-body');
  expect(dropCard.indexOf('drop-card-close')).toBeLessThan(dropCardBody);
  expect(dropCard.indexOf('class="drop-title"')).toBeGreaterThan(dropCardBody);
  expect(footer).not.toContain('>beta</span>');
  expect(footer).not.toContain('>Beta</span>');
  expect(pageHTML).toContain('id="player-service-header"');
  const mainStart = pageHTML.indexOf('<main id="main"');
  const mainEnd = pageHTML.lastIndexOf('</main>');
  const main = pageHTML.slice(mainStart, mainEnd);
  expect(mainStart).toBeGreaterThan(pageHTML.indexOf('id="player-service-header"'));
  expect(pageHTML.slice(pageHTML.indexOf('class="player-service-header"'), mainStart)).toContain('id="result-ranking"');
  expect(main).not.toContain('id="result-ranking"');
  expect(main).not.toContain('service-page-footer');
  expect(main).not.toContain('id="player-service-header"');
  expect(pageHTML.indexOf('service-page-footer')).toBeGreaterThan(mainEnd);
  // The shell reserves a host; the bootstrap mounts this view into it exactly once.
  expect(pageHTML).toContain(
    '<div class="player-service-header"><div id="player-service-header"></div><div class="select-start">',
  );
  const { playerServiceHeaderTemplate } = await import('./player-header.ts');
  const header = collectResultSync(
    render(playerServiceHeaderTemplate({ locale: 'en', hostname: 'localhost', requestURL: '/' })),
  )
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .replace(/\s+>/g, '>');
  expect(header).toContain('class="flex items-center gap-x-3 px-4 py-2.5 sm:gap-x-6"');
  expect(header).not.toContain('max-w-5xl');
  expect(header).not.toContain('mx-auto');
  expect(header).toContain('>Be-Music Play</a><span class="badge max-sm:hidden" data-variant="outline">Beta</span>');
  expect(header).toContain('data-service-header="settings"');
  expect(header).toContain('aria-label="Settings"');
  expect(header).toContain('data-service-header="fullscreen"');
  expect(header).toContain('aria-label="Full screen"');
  expect(pageHTML).not.toContain('lucide-play');
  expect(pageHTML).not.toContain('id="account-chip"');
  expect(pageHTML).not.toContain('player-brand');
  expect(pageHTML).toContain(
    '<h2 class="flex items-center gap-2" id="help-modal-title"><span>Be-Music Play</span><span class="badge" data-variant="outline">Beta</span></h2>',
  );
  expect((pageHTML + header).match(/<span class="badge/g)).toHaveLength(2);
});

test('uses chart and replay vocabulary in bilingual help', TEMPLATE_IMPORT_TIMEOUT, async () => {
  const pageHTML = await plainShell();
  expect(pageHTML).toContain('Be-Music Play は、ブラウザで遊べる BMS プレイヤーです。');
  expect(pageHTML).toContain('play tracks published on Be-Music Registry');
  expect(pageHTML).not.toContain('@be-music/player-terminal');
  for (const labels of [
    [
      'Loading charts',
      'Playing tracks from Registry',
      'Chart select',
      'Result',
      'Courses',
      'Replays',
      'Loading from a URL',
      'Skins',
      'Scoreboard',
      'Author and source code',
    ],
    [
      '譜面の読み込み',
      'Registry からプレイする',
      '選曲画面',
      'リザルト',
      'コース',
      'リプレイ',
      'URL からの読み込み',
      'スキン',
      'Scoreboard',
      '作者・ソースコード',
    ],
  ]) {
    let previous = -1;
    for (const label of labels) {
      const index = pageHTML.indexOf(`<h3 class="help-section-title">${label}</h3>`, previous + 1);
      expect(index).toBeGreaterThan(previous);
      previous = index;
    }
  }
  expect(pageHTML).toContain('Open in Be-Music Play');
  expect(pageHTML.match(/<table class="help-shortcuts">/g)).toHaveLength(2);
  for (const label of ['More examples and filter syntax', 'その他の検索例とフィルターの書き方']) {
    expect(pageHTML).toContain(`<summary>${label}</summary>`);
  }
  expect(pageHTML).toContain('Be-Music Play で遊ぶ');
  expect(pageHTML).toContain('リプレイ（単曲は <code>*.bmplay.json</code>、コースは <code>*.bmcourse.json</code>）');
  expect(pageHTML).not.toContain('チャート');
  expect(pageHTML).not.toContain('Loading songs');
  expect(pageHTML).toContain(
    'is a Public Beta, unavoidable circumstances may require us to reset rankings or delete data.',
  );
  expect(pageHTML).toContain(
    'はパブリックベータのため、やむを得ない事情により、ランキングをリセットしたり、データを削除したりする場合があります。',
  );
  expect(pageHTML).not.toContain('is a beta:');
  expect(pageHTML).not.toContain('ベータ版');
});

test('builds Help as a Basecoat dialog with Basecoat tabs', TEMPLATE_IMPORT_TIMEOUT, async () => {
  const pageHTML = await plainShell();
  const help = pageHTML.slice(
    pageHTML.indexOf('<dialog class="dialog help-dialog" id="help-modal"'),
    pageHTML.indexOf('</dialog>', pageHTML.indexOf('id="help-modal"')),
  );
  expect(help).toContain('aria-labelledby="help-modal-title" aria-describedby="help-modal-description"');
  expect(help).toContain('<section class="tabs help-tabs">');
  expect(help).toContain('<nav role="tablist" aria-orientation="horizontal">');
  expect(help.match(/role="tab" /g)).toHaveLength(3);
  expect(help).toContain('id="help-tab-usage" aria-controls="help-pane-usage" aria-selected="true" tabindex="0"');
  expect(help).toMatch(/id="help-tab-keyboard"[^>]*>\s*Controls\s*<\/button>/);
  expect(help.match(/role="tabpanel"/g)).toHaveLength(3);
  expect(help).toContain(
    'id="help-pane-keyboard" aria-labelledby="help-tab-keyboard" tabindex="-1" aria-selected="false" hidden',
  );
  expect(help).toContain(
    'id="help-pane-oss" aria-labelledby="help-tab-oss" tabindex="-1" aria-selected="false" hidden',
  );
  expect(help.match(/class="button-group help-lang-switch"/g)).toHaveLength(1);
  const header = help.slice(help.indexOf('<header>'), help.indexOf('</header>'));
  expect(header).toContain('class="help-heading-row"');
  expect(header).toContain('id="help-modal-description"');
  expect(header).toContain('class="button-group help-lang-switch"');
  expect(help).toMatch(/id="help-tab-oss"[^>]*>\s*Acknowledgements\s*<\/button>/);
  expect(help).not.toContain('help-tab-options');
  expect(help).not.toContain('options-help-content');
  expect(pageHTML).toContain('<div id="options-help-content" hidden>');
  expect(help).toContain('<button type="button" id="help-modal-close" aria-label="Close"');
  expect(help).not.toContain('help-modal-backdrop');
});

test('names each icon-only button in a tooltip, except the touch controls', TEMPLATE_IMPORT_TIMEOUT, async () => {
  const pageHTML = await plainShell();
  const tag = (selector: RegExp) => pageHTML.match(new RegExp(`<button[^>]*${selector.source}[^>]*>`))![0];
  const attribute = (html: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(html)?.[1];
  for (const selector of [
    /class="btn drop-card-close"/,
    /id="options-modal-close"/,
    /id="help-modal-close"/,
    /id="help-open"/,
    /id="options-open"/,
    /id="fullscreen-exit"/,
  ]) {
    const button = tag(selector);
    expect(attribute(button, 'data-tooltip'), selector.source).toBeTruthy();
    expect(attribute(button, 'data-tooltip')).toBe(attribute(button, 'aria-label'));
  }
  // A touch screen has no hover, and a tapped tooltip would stay over the stage.
  expect(tag(/id="touch-pause"/)).not.toContain('data-tooltip');
});
