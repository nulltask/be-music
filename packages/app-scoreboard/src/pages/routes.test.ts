import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { claimAccount } from '../accounts.ts';
import { createApp } from '../app.ts';
import { eq } from 'drizzle-orm';
import { openDatabase } from '../db/client.ts';
import { chart as chartTable } from '../db/schema.ts';
import type { Env } from '../env.ts';
import {
  makeChart,
  makeRandomChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
  type TestChart,
} from '../test-support/support.ts';

// Tests never reach BMS Search: a submission's background chartset lookup finds nothing.
const noChartsets = async () => undefined;

let env: Env;
let dispose: () => Promise<void>;
let clock = Date.UTC(2026, 9, 13, 12);
const app = createApp({ now: () => (clock += 60_000), chartsetLookup: noChartsets });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});

afterAll(async () => {
  await dispose();
});

async function submit(cookie: string, chart: TestChart, hits: number, title: string, skip = 0) {
  const replay = makeReplay(chart, { noteCount: 10, hits, skip });
  replay.chart.title = title;
  replay.chart.artist = 'Artist';
  const response = await fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
    body: submissionBody(replay, chart.playDocument, chart.chartDocument),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { scoreId: string }).scoreId;
}

async function userIdOf(cookie: string): Promise<string> {
  const session = await fetchApp('/api/auth/get-session', { headers: { cookie } });
  return ((await session.json()) as { user: { id: string } }).user.id;
}

// Ignore template-source line breaks while preserving inline text and every markup assertion.
const markup = (html: string): string =>
  html
    .replace(/(<(?!\/)[^>]+>)\n\s*/g, '$1')
    .replace(/\n\s*(<\/)/g, '$1')
    .replace(/\n\s*/g, ' ')
    .replace(/\s+>/g, '>')
    .replace(/>\s+</g, '><');

const page = async (path: string, cookie?: string) => {
  const response = await fetchApp(path, cookie !== undefined ? { headers: { cookie } } : undefined);
  return {
    status: response.status,
    html: markup(await response.text()),
    cacheControl: response.headers.get('cache-control'),
  };
};

describe('session cookies', () => {
  test('a page refreshes the session cookie cache it had to read from the database', async () => {
    const cookie = await signInAnonymously(fetchApp);
    // Only the session token, as when the five-minute cookie cache has expired: the session comes from D1, and the
    // response hands back a fresh cache so the next request need not ask D1 again.
    const token = cookie.split('; ').find((part) => part.includes('session_token='))!;
    const response = await fetchApp('/', { headers: { cookie: token } });
    expect(response.status).toBe(200);
    expect(await response.text()).toMatch(/@[a-z]+_[a-z]+_\d{4}/);
    expect(response.headers.getSetCookie().some((set) => set.includes('session_data='))).toBe(true);
    // Signed out, nothing is set.
    expect((await fetchApp('/')).headers.getSetCookie()).toEqual([]);
  });
});

describe('page language', () => {
  const html = async (path: string, headers: Record<string, string> = {}) =>
    (await fetchApp(path, { headers })).text().then(markup);

  test('follows Accept-Language, a picked language, and ?lang=, in English otherwise', async () => {
    const english = await html('/');
    expect(english).toContain('<html lang="en"');
    expect(english).toContain('>Community plays<');
    expect(english).toContain('See the latest plays from the community, scored under LR2 rules.');
    expect(english).toContain('Include guest plays');
    expect(english).not.toContain('Import reference scores');

    const japanese = await html('/', { 'accept-language': 'ja-JP,ja;q=0.9,en;q=0.8' });
    expect(japanese).toContain('<html lang="ja"');
    expect(japanese).toContain('>みんなのプレイ<');
    expect(japanese).toContain('プレイヤーの最新の記録を、LR2 ルールで採点して表示しています。');
    expect(japanese).toContain('ゲストのプレイを含める');
    expect(japanese).not.toContain('参考記録を読み込む');
    expect(japanese).toContain('aria-label="判定ルール：LR2"');
    expect(japanese).toContain('プレイを3つのルールで採点しています。');
    expect(japanese).toContain('判定幅が譜面の判定ランクで変わらない');
    expect(english).toContain('Switch between them to compare scores, ranks and clear lamps.');

    expect(await html('/?lang=ja')).toContain('<html lang="ja"');
    expect(await html('/', { cookie: 'lb-lang=ja' })).toContain('<html lang="ja"');
    // ?lang= wins over the cookie, so a shared link shows its language.
    expect(await html('/?lang=en', { cookie: 'lb-lang=ja' })).toContain('<html lang="en"');
  });

  test('shared language links preserve filters while removing a forced query language from their return path', async () => {
    const output = await html('/?anonymous=1&lang=ja');
    expect(output).toContain('href="/lang/en?next=%2F%3Fanonymous%3D1"');
    expect(output).toContain('href="/lang/ja?next=%2F%3Fanonymous%3D1"');
    expect(output).toMatch(/href="\/lang\/ja[^"]*"[^>]*aria-current="true"/);
    expect(output).not.toMatch(/href="\/lang\/[^"]*next=[^"]*%26lang%3D/);
    expect(output).toContain('href="/ruleset/lr2?next=%2F%3Fanonymous%3D1%26lang%3Dja"');
  });

  test('the language switch keeps the pick in a cookie and goes back to the page', async () => {
    const response = await fetchApp(`/lang/ja?next=${encodeURIComponent('/?anonymous=1')}`);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/?anonymous=1');
    expect(response.headers.get('set-cookie')).toContain('lb-lang=ja');

    const unknown = await fetchApp('/lang/xx?next=https://evil.example/');
    expect(unknown.headers.get('location')).toBe('/');
    expect(unknown.headers.get('set-cookie')).toBeNull();
  });

  test('every page without data reads in Japanese, the About and Help prose included', async () => {
    const ja = { 'accept-language': 'ja' };
    const about = await html('/about', ja);
    expect(about).toContain('<title>このサイトについて');
    expect(about).toContain('Be-Music Scoreboard について');
    expect(about).toContain('自分の成長を振り返ったり');
    expect(await html('/about?lang=en')).toContain('Track your progress, compete with rivals');
    expect(about).toContain('ゲストでも記録できる');
    expect(about).toContain('採点のしくみ');
    const replays = about.split('id="replays"')[1]!.split('id="open"')[0]!;
    expect(replays).toContain('ドラッグ＆ドロップ');
    expect(replays).toContain('画像として保存');
    const bests = about.split('id="bests"')[1]!.split('id="replays"')[0]!;
    expect(bests.match(/<li>/g)).toHaveLength(3);
    expect(bests).toContain('判定ルールやアシストの有無ごと');
    const checks = about.split('id="checks"')[1]!.split('id="bests"')[0]!;
    expect(checks).toMatch(/<details(?![^>]* open)[^>]*>.*?L3.*?L4.*?L5.*?<\/details>.*?すべてのキー入力/s);
    const accounts = about.split('id="accounts"')[1]!.split('id="checks"')[0]!;
    expect(accounts.match(/<h3 /g)).toHaveLength(3);
    expect(accounts).toContain('「ゲストを含める」');
    const charts = about.split('id="charts"')[1]!.split('id="accounts"')[0]!;
    expect(charts).toMatch(
      /<details(?![^>]* open)[^>]*>\s*<summary[^>]*>譜面 ID とファイルのハッシュ値<\/summary>.*?#RANDOM.*?SHA-256.*?MD5.*?<\/details>/s,
    );
    const scoring = about.split('id="scoring"')[1]!.split('id="charts"')[0]!;
    expect(scoring).toMatch(/<details(?![^>]* open)[^>]*>\s*<summary[^>]*>ランキングに反映されないプレイ/);
    expect(scoring.match(/<li>/g)).toHaveLength(5);
    expect(scoring).not.toContain('コース');
    for (const [id, label] of [
      ['scoring', '採点のしくみを見る'],
      ['rulesets', '判定ルールについて'],
      ['charts', '譜面の識別について'],
    ]) {
      expect(about).toMatch(new RegExp(`href="#${id}"\\s*>\\s*${label}`));
      expect(about).toContain(`id="${id}"`);
    }
    expect(about).toContain('パブリックベータ');
    expect(about).toContain('パブリックベータのため、譜面の識別方法や採点ルールの変更など、やむを得ない事情により');
    expect(about).toContain('スコアや登録データを削除したりする場合があります。');
    expect(about).toMatch(
      /Be-Music\s*<\/span\s*>(?:<!--.*?-->)*\s*Scoreboard\s*(?:<!--.*?-->)*\s*<\/a\s*>\s*<span class="badge" data-variant="outline">\s*Beta\s*<\/span\s*>/,
    );
    expect(about).not.toContain('>beta</span>');
    expect(about).not.toContain('Public Beta');
    expect(about).toContain('パブリックベータ版として提供しています。');
    expect(about).not.toContain('>ベータ版<');
    expect(about).toContain('href="#replays"');
    expect(about).toContain('id="replays"');
    const help = await html('/help', ja);
    expect(help.match(/>プレイ記録の見方</g)).toHaveLength(2);
    expect(help).toMatch(
      /id="rows".*?画面の幅によって.*?id="scores".*?1612 ÷ 2500 × 100 = 64.48%.*?id="lane-options".*?FLIP/s,
    );
    expect(help).toMatch(
      /href="#visibility".*?プレイ記録の公開範囲.*?id="visibility".*?プレイ記録の公開範囲.*?公開前の譜面.*?ゲストアカウント.*?ゲストを含める.*?ゲストのプレイを含める.*?非表示にしたプレイ.*?アシストを使ったプレイ/s,
    );
    const verification = help.split('id="verification"')[1]!.split('id="visibility"')[0]!;
    expect(verification).toMatch(/L3.*?L4.*?L5.*?<details>.*?L0.*?L1.*?L2.*?#RANDOM.*?<\/details>.*?実際に人が演奏/s);
    expect(verification).not.toContain('NONSTOP');
    const filters = help.split('id="filters"')[1]!.split('id="verification"')[0]!;
    expect(filters).toMatch(
      /すべてのプレイを表示.*?アシストありのみ.*?ゲストを含める.*?ライバル.*?ログイン時.*?ファイル/s,
    );
    const longNotes = help.split('id="long-notes"')[1]!.split('id="filters"')[0]!;
    expect(longNotes.match(/<svg/g)).toHaveLength(8);
    expect(longNotes.match(/>—</g)).toHaveLength(4);
    expect(longNotes).toMatch(/<details>.*?ロングノーツのモードについて.*?#LNMODE.*?info.ln_type.*?<\/details>/s);
    const lanes = help.split('id="lane-options"')[1]!.split('id="long-notes"')[0]!;
    expect(lanes).toMatch(
      /OFF.*?R-RANDOM.*?S-RANDOM.*?MIRROR \/ RANDOM FLIP.*?<details>.*?特殊なレーンオプション.*?LR2:CONVERGE.*?BEATORAJA:CONVERGE.*?<\/details>/s,
    );
    const gauges = help.split('id="gauges"')[1]!.split('id="lane-options"')[0]!;
    expect(gauges.match(/scope="row"/g)).toHaveLength(6);
    expect(gauges).toMatch(/ASSISTED EASY.*?HAZARD.*?<details>.*?75%.*?DEATH corrected.*?FULL COMBO.*?<\/details>/s);
    const judgments = help.split('id="judgments"')[1]!.split('id="rules"')[0]!;
    expect(judgments.match(/scope="row"/g)).toHaveLength(6);
    expect(judgments).toMatch(/PGREAT.*?EPR.*?beatoraja.*?PMS.*?未判定のノーツ数/s);
    const levels = help.split('id="scores"')[1]!.split('id="judgments"')[0]!;
    expect(levels.match(/scope="row"/g)).toHaveLength(8);
    expect(levels).toMatch(/<table.*?>AAA<.*?88.89%.*?>F<.*?<\/table>.*?小数第2位までの概算/s);
    const lamps = help.split('id="lamps"')[1]!.split('id="scores"')[0]!;
    expect(lamps).toMatch(
      /<details(?![^>]* open)[^>]*>.*?判定ルールごとの違い.*?DEATH corrected.*?HAZARD.*?LIGHT ASSIST EASY.*?<\/details>/s,
    );
    expect(lamps.split('<details')[0]).not.toContain('HAZARD');
    expect(help).toContain('href="#lane-options"');
    expect(help).toContain('href="/about#scoring"');
    expect(help).toMatch(/>B<[^>]*>\s*64\.48%/);
    expect(help).not.toContain('plugout');
    expect(help).toContain('判定幅が譜面の判定ランクで変わらない判定ルール');
    expect(help).toContain('プレイの表示例');
    expect(help).toContain('LR2 ルールでプレイ');
    expect(help).toContain('popovertarget="info-example-details"');
    expect(help).toContain('22.22% 未満');
    expect(help).toContain('クリア条件を満たせなかった場合。');
    const footer = help.slice(help.lastIndexOf('<footer'));
    expect(footer).toContain(
      '現在はパブリックベータのため、スコアの計算方法の変更など、やむを得ない事情により、ランキングや登録データをリセットする場合があります。',
    );
    expect(footer.match(/パブリックベータ/g)).toHaveLength(1);
    expect(help).toContain('id="lamps"');
    expect(await html('/settings', ja)).toContain('パスキーでログイン');
    const missing = await fetchApp('/players/nobody-here', { headers: ja });
    expect(missing.status).toBe(404);
    expect(await missing.text()).toMatch(
      /404<\/p>.*?<h1[^>]*>プレイヤーが見つかりません.*?アカウントが削除された可能性があります。.*?href="\/".*?みんなのプレイを見る/s,
    );
  });
});

describe('about and help pages', () => {
  test('explains the scoring and is linked from the header of every page', async () => {
    const about = await page('/about');
    expect(about.status).toBe(200);
    expect(about.html).toContain('How scoring works');
    expect(about.html).toContain('If you enable score submission in Be-Music Play');
    const replays = about.html.split('id="replays"')[1]!.split('id="open"')[0]!;
    expect(replays).toContain('drag and drop');
    expect(replays).toContain('save it to your device');
    const bests = about.html.split('id="bests"')[1]!.split('id="replays"')[0]!;
    expect(bests.match(/<li>/g)).toHaveLength(3);
    expect(bests).toContain('for each ruleset and for plays with and without assists');
    const checks = about.html.split('id="checks"')[1]!.split('id="bests"')[0]!;
    expect(checks).toMatch(/<details(?![^>]* open)[^>]*>.*?L3.*?L4.*?L5.*?<\/details>.*?every keystroke/s);
    const accounts = about.html.split('id="accounts"')[1]!.split('id="checks"')[0]!;
    expect(accounts.match(/<h3 /g)).toHaveLength(3);
    expect(accounts).toContain('“Include guests”');
    const charts = about.html.split('id="charts"')[1]!.split('id="accounts"')[0]!;
    expect(charts).toMatch(
      /<details(?![^>]* open)[^>]*>\s*<summary[^>]*>Chart IDs and file hashes<\/summary>.*?#RANDOM.*?SHA-256.*?MD5.*?<\/details>/s,
    );
    const scoring = about.html.split('id="scoring"')[1]!.split('id="charts"')[0]!;
    expect(scoring).toMatch(/<details(?![^>]* open)[^>]*>\s*<summary[^>]*>Which plays are excluded from rankings/);
    expect(scoring.match(/<li>/g)).toHaveLength(5);
    expect(scoring).not.toContain('course');
    expect(about.html).toContain('How Be-Music Scoreboard works');
    expect(about.html).toContain('One play, three rulesets');
    expect(about.html).toContain('Save plays as a guest');
    expect(about.html).toContain('id="replays"');
    expect(about.html).toContain('href="#replays"');
    expect(about.html).toContain('Public Beta');
    expect(about.html).toContain(
      'Because it is in beta, unavoidable circumstances, such as a change in how we identify charts or score plays',
    );
    expect(about.html).toContain('rankings or delete scores and account data.');
    expect(about.html).toContain(
      'Because Scoreboard is in public beta, unavoidable circumstances, such as a change in how scores are calculated, may require us to reset rankings and account data.',
    );
    expect(about.html).not.toContain('パブリックベータ');
    expect(about.html).toMatch(
      /Be-Music\s*<\/span\s*>(?:<!--.*?-->)*\s*Scoreboard\s*(?:<!--.*?-->)*\s*<\/a\s*>\s*<span class="badge" data-variant="outline">\s*Beta\s*<\/span\s*>/,
    );
    expect(about.html).not.toContain('>beta</span>');
    expect(about.html).toContain('href="https://github.com/nulltask/be-music"');
    expect((await page('/')).html).toContain('href="/about"');
  });

  test('the help page gathers the lamp legend and the terms, and is linked from the header', async () => {
    const help = await page('/help');
    expect(help.status).toBe(200);
    for (const id of ['lamps', 'scores', 'judgments', 'rules', 'verification'])
      expect(help.html).toContain(`id="${id}"`);
    expect(help.html).toMatch(
      /id="rows".*?Some details are hidden.*?id="scores".*?1612 ÷ 2500 × 100 = 64.48%.*?id="lane-options".*?FLIP/s,
    );
    expect(help.html).toMatch(
      /href="#visibility".*?Who can see your plays.*?id="visibility".*?Who can see your plays.*?Unlisted charts.*?Guest accounts.*?Include guests.*?Include guest plays.*?Hidden plays.*?Assisted plays/s,
    );
    const verification = help.html.split('id="verification"')[1]!.split('id="visibility"')[0]!;
    expect(verification).toMatch(/L3.*?L4.*?L5.*?<details>.*?L0.*?L1.*?L2.*?#RANDOM.*?<\/details>.*?a human played/s);
    expect(verification).not.toContain('NONSTOP');
    const filters = help.html.split('id="filters"')[1]!.split('id="verification"')[0]!;
    expect(filters).toMatch(
      /Show every play.*?Assisted plays only.*?Include guests.*?Rivals.*?Sign in to use this filter.*?File/s,
    );
    const longNotes = help.html.split('id="long-notes"')[1]!.split('id="filters"')[0]!;
    expect(longNotes.match(/<svg/g)).toHaveLength(8);
    expect(longNotes.match(/>—</g)).toHaveLength(4);
    expect(longNotes).toMatch(/<details>.*?Long note modes.*?#LNMODE.*?info.ln_type.*?<\/details>/s);
    const lanes = help.html.split('id="lane-options"')[1]!.split('id="long-notes"')[0]!;
    expect(lanes).toMatch(
      /OFF.*?R-RANDOM.*?S-RANDOM.*?MIRROR \/ RANDOM FLIP.*?<details>.*?Special lane options.*?LR2:CONVERGE.*?BEATORAJA:CONVERGE.*?<\/details>/s,
    );
    const gauges = help.html.split('id="gauges"')[1]!.split('id="lane-options"')[0]!;
    expect(gauges.match(/scope="row"/g)).toHaveLength(6);
    expect(gauges).toMatch(/ASSISTED EASY.*?HAZARD.*?<details>.*?75%.*?DEATH corrected.*?FULL COMBO.*?<\/details>/s);
    const judgments = help.html.split('id="judgments"')[1]!.split('id="rules"')[0]!;
    expect(judgments.match(/scope="row"/g)).toHaveLength(6);
    expect(judgments).toMatch(/PGREAT.*?EPR.*?beatoraja.*?PMS.*?unjudged notes/s);
    const levels = help.html.split('id="scores"')[1]!.split('id="judgments"')[0]!;
    expect(levels.match(/scope="row"/g)).toHaveLength(8);
    expect(levels).toMatch(/<table.*?>AAA<.*?88.89%.*?>F<.*?<\/table>.*?rounded to two decimal places/s);
    const lamps = help.html.split('id="lamps"')[1]!.split('id="scores"')[0]!;
    expect(lamps).toMatch(
      /<details(?![^>]* open)[^>]*>.*?Differences between rulesets.*?DEATH corrected.*?HAZARD.*?LIGHT ASSIST EASY.*?<\/details>/s,
    );
    expect(lamps.split('<details')[0]).not.toContain('HAZARD');
    expect(help.html).toContain('href="#lane-options"');
    expect(help.html).toContain('href="/about#scoring"');
    expect(help.html.match(/>How to read a play record</g)).toHaveLength(2);
    expect(help.html).toContain('EX HARD CLEAR');
    expect(help.html).toContain('does not guarantee that a human played');
    expect(help.html).toMatch(/>B<[^>]*>\s*64\.48%/);
    expect(help.html).not.toContain('plugout');
    expect(help.html).toContain('The judgment windows don’t change with the chart’s judgment rank.');
    expect(help.html).toContain('Example play');
    expect(help.html).toContain('played with LR2 rules');
    expect(help.html).toContain('popovertarget="info-example"');
    expect(help.html).toContain('id="info-example-details"');
    expect(help.html).toContain('>+23</span');
    expect(help.html).toContain('>−5</span');
    expect(lamps).toMatch(/>ASSIST EASY<[^]*>LIGHT ASSIST EASY<[^]*>EASY CLEAR</);
    expect(help.html).toContain('below 22.22%');
    const top = await page('/');
    expect(top.html).toContain('href="/help"');
    expect(top.html).not.toContain('What the clear lamps mean');
  });
});

describe('site icons', () => {
  test('every page links the icons, which are served with their types, and the manifest lists them', async () => {
    const top = await page('/');
    const favicon = /<link rel="icon" type="image\/svg\+xml" href="([^"]+)"/.exec(top.html)?.[1];
    const appleTouch = /<link rel="apple-touch-icon" href="([^"]+)"/.exec(top.html)?.[1];
    expect(favicon).toMatch(/^\/assets\/icon\.[0-9a-f]{12}\.svg$/);
    expect(appleTouch).toMatch(/^\/assets\/apple-touch-icon\.[0-9a-f]{12}\.png$/);
    expect(top.html).toContain('<link rel="manifest" href="/manifest.webmanifest"');

    const svg = await fetchApp(favicon!);
    expect(svg.headers.get('content-type')).toBe('image/svg+xml');
    expect(svg.headers.get('cache-control')).toContain('immutable');
    expect(await svg.text()).toContain('<svg');
    const png = new Uint8Array(await (await fetchApp(appleTouch!)).arrayBuffer());
    expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const manifest = (await (await fetchApp('/manifest.webmanifest')).json()) as {
      start_url: string;
      icons: Array<{ src: string; sizes: string }>;
    };
    expect(manifest.start_url).toBe('/');
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(['192x192', '512x512']);
    expect((await fetchApp(manifest.icons[1]!.src)).status).toBe(200);
  });
});

describe('API reference', () => {
  test('keeps the API reference and specifications offline by default', async () => {
    for (const path of ['/api-reference', '/api/v0/openapi.json', '/api/public/v0/openapi.json']) {
      expect((await fetchApp(path)).status).toBe(404);
    }
    for (const lang of ['ja', 'en']) {
      const about = await page('/about?lang=' + lang);
      expect(about.html).not.toContain('href="/api-reference"');
      expect(about.html).toContain(lang === 'ja' ? 'GitHub で見る' : 'View on GitHub');
    }
  });
  test('serves the OpenAPI document and the reference page that reads it', async () => {
    const enabled = { ...env, ENABLE_PUBLIC_API: 'true' };
    const document = await app.request(ORIGIN + '/api/v0/openapi.json', {}, enabled);
    expect(document.status).toBe(200);
    const spec = (await document.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths).toHaveProperty('/scores');
    expect(spec.paths).not.toHaveProperty('/openapi.json');

    const res = await app.request(ORIGIN + '/api-reference', {}, enabled);
    const reference = { status: res.status, html: await res.text() };
    expect(reference.status).toBe(200);
    expect(reference.html).toContain('/api/v0/openapi.json');
    expect(reference.html).toContain('@scalar/api-reference@1.72.4');
  });
});

describe('Scoreboard pages', () => {
  const chart = makeChart(['#00111:0101', '#00211:01010101', '#00311:01010101']);
  const evil = '<script>alert(1)</script>';
  let firstScore: string;
  let firstHandle: string;

  test('the top page shows plays of listed charts, and a player also their own plays of charts not listed yet', async () => {
    const alice = await signInAnonymously(fetchApp);
    const bob = await signInAnonymously(fetchApp);
    firstScore = await submit(alice, chart, 9, evil);
    await submit(bob, chart, 4, evil, 3);

    // Anonymous plays stay off the default view.
    const before = await page('/');
    expect(before.status).toBe(200);
    expect(before.html).toContain('No plays here yet');
    expect(before.cacheControl).toBe('private, max-age=0');

    // Once a player keeps their account (what registering a passkey does), the chart still is not listed (one player so
    // far): it stays off the public page, and only the player sees their own play, marked as not listed.
    const db = openDatabase(env.DB);
    await claimAccount(db, await userIdOf(alice));
    expect((await page('/')).html).toContain('No plays here yet');
    const own = await page('/', alice);
    // Links to plays only: the page's speculation rules name /scores/ paths too.
    expect(own.html.match(/href="\/scores\//g)).toHaveLength(1);
    expect(own.html).toContain('>not public<');
    expect(own.html).toContain('#1 / 1');
    // Its badge's help tip says why: the chart is not listed yet.
    expect(own.html).toMatch(
      /Only you see this play in the rankings and lists\.\s*<br\s*\/?>\s*• Its chart is not listed yet/,
    );

    // A second such player lists the chart: both plays are public, ranked.
    await claimAccount(db, await userIdOf(bob));
    const listed = await page('/');
    expect(listed.html.match(/href="\/scores\//g)).toHaveLength(2);
    expect(listed.html).toContain('#1 / 2');
    expect(listed.html).toContain('#2 / 2');
    expect(listed.html).toContain('played with LR2 rules');
    expect(listed.html).not.toContain('>not public<');
    // Player-controlled text is escaped, never rendered as markup.
    expect(listed.html).not.toContain(evil);
    expect(listed.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    const me = (await (await fetchApp('/api/v0/me', { headers: { cookie: alice } })).json()) as { handle: string };
    firstHandle = me.handle;
  });

  test('the anonymous filter brings in anonymous players', async () => {
    const other = makeChart(['#00111:01010101', '#00211:0101010101', '#00311:01']);
    const carol = await signInAnonymously(fetchApp);
    await submit(carol, other, 5, 'Only Carol');

    // Carol's chart is not listed (anonymous players do not list one): nobody else sees it, even with anonymous players
    // on; Carol does, marked as not listed.
    expect((await page('/?anonymous=1')).html).not.toContain('Only Carol');
    const own = await page('/', carol);
    expect(own.html).toContain('Only Carol');
    expect(own.html).toContain('>not public<');
    // Both reasons: the chart is not listed, and Carol's account is anonymous (with how to change that).
    expect(own.html).toContain('Its chart is not listed yet');
    expect(own.html).toContain('You played as a guest');
    expect(own.html).toContain('Add a passkey or link Google or Discord to make your previous guest plays public.');

    // On a listed chart, Carol's play is left out by default and comes in with anonymous players on.
    const carolsPlay = `/scores/${await submit(carol, chart, 7, 'Carol on a listed chart', 2)}`;
    expect((await page('/')).html).not.toContain(carolsPlay);
    expect((await page('/?anonymous=1')).html).toContain(carolsPlay);
  });

  test('a play shows what it changed on the player’s best, and the chart’s mode and level', async () => {
    const levelled = makeChart(['#00111:0101', '#00211:01010101', '#00318:01010101']);
    const dave = await signInAnonymously(fetchApp);
    await claimAccount(openDatabase(env.DB), await userIdOf(dave));
    const replay = makeReplay(levelled, { noteCount: 10, hits: 3 });
    replay.chart.title = 'Dave Song';
    replay.chart.playLevel = '12';
    replay.chart.difficulty = 4;
    replay.play.randomLane = { p1: 'RANDOM' };
    const first = await fetchApp('/api/v0/scores', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie: dave },
      body: submissionBody(replay, levelled.playDocument, levelled.chartDocument),
    });
    expect(first.status).toBe(201);
    // Dave is the chart's only player, so it is not listed: he sees his plays on his own view.
    const firstView = await page('/', dave);
    // The row's text, up to the next row.
    const rowText = (html: string) => {
      const from = html.slice(html.indexOf('Dave Song'));
      return from.slice(0, from.indexOf('</li>')).replace(/<[^>]+>/g, ' ');
    };
    const firstRow = rowText(firstView.html);
    expect(firstRow).toContain('7K ☆12');
    expect(firstRow).toContain('RANDOM');
    expect(firstRow).not.toMatch(/\+\d+/);

    // A better play: its row carries the EX-Score gained over the earlier best.
    await submit(dave, levelled, 8, 'Dave Song');
    const better = await page('/', dave);
    expect(rowText(better.html)).toMatch(/\+\d+/);
  });

  test('the chart page shows the LN mode only for a chart with long notes', async () => {
    const heidi = await signInAnonymously(fetchApp);
    const lnMode = 'LN — the start is judged; hold to the end';
    const submitWith = async (target: TestChart, hits = 5) => {
      const replay = makeReplay(target, {
        noteCount: 10,
        hits,
        chart: { total: target.json.metadata.total ?? undefined },
      });
      const response = await fetchApp('/api/v0/scores', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie: heidi },
        body: submissionBody(replay, target.playDocument, target.chartDocument),
      });
      expect(response.status).toBe(201);
    };
    const chartPage = (target: TestChart) => page(`/charts/${encodeURIComponent(target.chartFingerprint)}`, heidi);
    const db = openDatabase(env.DB);

    // One chart whose `#RANDOM` makes its first note a tap or a long note.
    const branching = [
      '#TOTAL 300',
      '#LNOBJ ZZ',
      '#RANDOM 2',
      '#IF 1',
      '#00112:01',
      '#ENDIF',
      '#IF 2',
      '#00112:01ZZ',
      '#ENDIF',
    ];
    const outcome = (value: number) =>
      makeRandomChart([...branching, '#00212:0101', '#00312:01010101010101'], 2, value);
    const plain = outcome(1);
    await submitWith(plain);
    const plainPage = (await chartPage(plain)).html;
    expect(plainPage).toContain('>Notes<');
    expect(plainPage).toContain('TOTAL affects how much gauge you recover when you hit notes.');
    expect(plainPage).not.toContain(lnMode);
    expect(plainPage).not.toContain('>Long note judgment');

    const held = makeChart(['#LNOBJ ZZ', '#00113:01ZZ', '#00213:0101', '#00313:01010101010101']);
    await submitWith(held);
    const heldPage = (await chartPage(held)).html;
    expect(heldPage).toContain(lnMode);
    expect(heldPage).toContain('>Long note judgment');

    // A later play with long notes (another `#RANDOM` outcome) shows it on a chart that had none so far.
    await submitWith(outcome(2), 6);
    expect((await chartPage(plain)).html).toContain(lnMode);

    // A chart registered before this was kept still shows it, until its next play tells.
    const older = makeChart(['#00114:0101', '#00214:01', '#00314:01010101010101']);
    await submitWith(older);
    await db
      .update(chartTable)
      .set({ hasLongNotes: null })
      .where(eq(chartTable.chartFingerprint, older.chartFingerprint));
    expect((await chartPage(older)).html).toContain(lnMode);
    await submitWith(older, 6);
    expect((await chartPage(older)).html).not.toContain(lnMode);
  });

  test('a chart not listed yet keeps out of search engines and shows each player only their own record', async () => {
    const lonely = makeChart(['#00115:01', '#00215:0101', '#00315:01010101010101']);
    const erin = await signInAnonymously(fetchApp);
    const scoreId = await submit(erin, lonely, 4, 'Lonely chart');
    const chartPath = new URL(
      (await page(`/scores/${scoreId}`)).html.match(/href="(\/charts\/[^"]+)"/)![1]!,
      'http://x',
    ).pathname;

    const anyone = await page(chartPath);
    expect(anyone.html).toMatch(/<meta name="robots" content="noindex"\s*\/?>/);
    expect(anyone.html).toContain('Not listed yet');
    expect(anyone.html).toContain('Sign in to see your own record.');
    expect(anyone.html).not.toContain(`/scores/${scoreId}`);

    // The play's page says why it is not public; only Erin reads how to change the anonymous part.
    const playPage = await page(`/scores/${scoreId}`);
    expect(playPage.html).toContain('This play is not public');
    expect(playPage.html).toContain(`href="https://play.be-music.app/?replay=${scoreId}"`);
    expect(playPage.html).toContain('Its chart is not listed yet');
    expect(playPage.html).toContain('You played as a guest');
    expect(playPage.html).not.toContain(
      'Add a passkey or link Google or Discord to make your previous guest plays public.',
    );
    expect(playPage.html).toContain('href="/help#visibility"');
    expect((await page(`/scores/${scoreId}`, erin)).html).toContain(
      'Add a passkey or link Google or Discord to make your previous guest plays public.',
    );

    const own = await page(chartPath, erin);
    expect(own.html).toContain(`/scores/${scoreId}`);
    expect(own.html).not.toContain('Sign in to see your own record.');

    // Erin's own player page lists the play; anyone else's view of it does not.
    const me = (await (await fetchApp('/api/v0/me', { headers: { cookie: erin } })).json()) as { handle: string };
    expect((await page(`/players/${me.handle}`, erin)).html).toContain(`/scores/${scoreId}`);
    expect((await page(`/players/${me.handle}`)).html).not.toContain(`/scores/${scoreId}`);
  });

  test('a player hides a play and shows it again; hidden, only they see it, and it leaves the rankings', async () => {
    const hideable = makeChart(['#00112:0101', '#00212:0101', '#00312:010101010101']);
    const db = openDatabase(env.DB);
    const frank = await signInAnonymously(fetchApp);
    const grace = await signInAnonymously(fetchApp);
    await claimAccount(db, await userIdOf(frank));
    await claimAccount(db, await userIdOf(grace));
    const low = await submit(frank, hideable, 3, 'Hideable');
    const high = await submit(frank, hideable, 9, 'Hideable');
    await submit(grace, hideable, 5, 'Hideable');
    const { chartFingerprint, hidden: hiddenAtFirst } = (await (await fetchApp(`/api/v0/scores/${high}`)).json()) as {
      chartFingerprint: string;
      hidden: boolean;
    };
    expect(hiddenAtFirst).toBe(false);
    const frankBest = async () => {
      const response = await fetchApp(`/api/v0/charts/${encodeURIComponent(chartFingerprint)}/scoreboard?ruleset=lr2`);
      const { entries } = (await response.json()) as { entries: Array<{ exScoreId: string; playCount: number }> };
      return entries.find((entry) => entry.exScoreId === high || entry.exScoreId === low);
    };
    expect(await frankBest()).toMatchObject({ exScoreId: high, playCount: 2 });

    const setHidden = (hidden: boolean, cookie?: string) =>
      fetchApp(`/api/v0/scores/${high}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', ...(cookie !== undefined ? { cookie } : {}) },
        body: JSON.stringify({ hidden }),
      });
    // Only the play's player can hide it.
    expect((await setHidden(true)).status).toBe(401);
    expect((await setHidden(true, grace)).status).toBe(403);
    const hid = await setHidden(true, frank);
    expect(hid.status).toBe(200);
    expect(await hid.json()).toEqual({ id: high, hidden: true });

    // Hidden, the play leaves the ranking: Frank's best falls back to the play still shown.
    expect(await frankBest()).toMatchObject({ exScoreId: low, playCount: 1 });
    // Nobody else can open it, its log or its page; the lists leave it out.
    expect((await fetchApp(`/api/v0/scores/${high}`)).status).toBe(404);
    expect((await fetchApp(`/api/v0/scores/${high}`, { headers: { cookie: grace } })).status).toBe(404);
    expect((await fetchApp(`/api/v0/scores/${high}/replay`)).status).toBe(404);
    expect((await page(`/scores/${high}`)).status).toBe(404);
    expect((await page('/')).html).not.toContain(`/scores/${high}`);
    expect((await page('/')).html).toContain(`/scores/${low}`);
    expect((await page(`/charts/${encodeURIComponent(chartFingerprint)}?every=1`)).html).not.toContain(
      `/scores/${high}`,
    );

    // Frank still sees it: marked hidden on his lists, and on its page with the way back.
    const me = (await (await fetchApp('/api/v0/me', { headers: { cookie: frank } })).json()) as { handle: string };
    const ownList = await page(`/players/${me.handle}`, frank);
    expect(ownList.html).toContain(`/scores/${high}`);
    expect(ownList.html).toContain('>hidden<');
    expect(ownList.html).toContain('It is hidden; open it to see why, or to show it again if you hid it.');
    // It moved no best and holds no place, so its row shows no rank.
    const hiddenRow = ownList.html.slice(ownList.html.indexOf(`/scores/${high}`));
    expect(hiddenRow.slice(0, hiddenRow.indexOf('</li>'))).not.toMatch(/#\d+ \/ \d+/);
    expect((await page(`/players/${me.handle}`)).html).not.toContain(`/scores/${high}`);
    const own = await page(`/scores/${high}`, frank);
    expect(own.status).toBe(200);
    expect(own.html).toContain('You’ve hidden this play');
    expect(own.html).toContain('Only you can view this play.');
    expect(own.html).toContain('Show again');
    expect(own.html).toContain('data-account-action="show-score"');
    expect(own.html).toMatch(/<meta name="robots" content="noindex"\s*\/?>/);
    expect(
      (
        (await (await fetchApp(`/api/v0/scores/${high}`, { headers: { cookie: frank } })).json()) as {
          hidden: boolean;
        }
      ).hidden,
    ).toBe(true);
    expect((await fetchApp(`/api/v0/scores/${high}/replay`, { headers: { cookie: frank } })).status).toBe(200);

    // Shown again, everything is back.
    expect((await setHidden(false, frank)).status).toBe(200);
    expect(await frankBest()).toMatchObject({ exScoreId: high, playCount: 2 });
    expect((await page(`/scores/${high}`)).status).toBe(200);
    expect((await page(`/scores/${high}`, frank)).html).toContain('data-account-action="hide-score"');
    expect((await page(`/scores/${high}`)).html).not.toContain('-score"');
  });

  test('the score, chart and player pages render with their sharing tags', async () => {
    const score = await page(`/scores/${firstScore}`);
    expect(score.status).toBe(200);
    expect(score.html).toContain('property="og:title"');
    expect(score.html).toContain('LR2 rules');
    expect(score.html).toContain('Scores by ruleset');
    expect(score.html).toContain('Share your results');
    expect(score.html).toContain('More sharing options');
    expect(score.html).toMatch(/<a[^>]*data-share-save[^>]*hidden[^>]*>Save image/);
    expect(score.html).toContain('>Play information<');
    expect(score.html).toMatch(
      /<details(?![^>]* open)[^>]*><summary[^>]*>Technical information<\/summary>.*?Recorded by.*?Submitted by.*?Scoring engine.*?Chart ID.*?<\/details>/,
    );
    expect(score.html).toContain('We scored this replay under each ruleset that supports its options.');
    expect(score.html).toMatch(/href="\/help#verification"\s*>What we check</);
    const scoreInJapanese = await page(`/scores/${firstScore}?lang=ja`);
    expect(scoreInJapanese.html).toContain('このプレイのリプレイをもとに、判定ルールごとに採点しました。');
    expect(scoreInJapanese.html).toContain('判定ルール別のスコア');
    expect(scoreInJapanese.html).toContain('>プレイ情報<');
    expect(scoreInJapanese.html).toContain('プレイ結果をシェア');
    expect(scoreInJapanese.html).toContain('画像を保存');
    expect(scoreInJapanese.html).toContain('その他の方法で共有');
    expect(scoreInJapanese.html).toContain('>プレイ時の判定ルール<');
    expect(scoreInJapanese.html).toContain('判定ルールによって名称が異なります。');
    expect(scoreInJapanese.html).toContain('リプレイと譜面の一致をどこまで確認できたかを示します。');
    expect(scoreInJapanese.html).toMatch(
      />技術情報<\/summary>.*?記録元.*?送信元.*?採点エンジン.*?譜面 ID.*?<\/details>/,
    );
    expect(scoreInJapanese.html).toMatch(/>LR2<span[^>]*>表示中<\/span><span[^>]*>プレイ時<\/span>/);
    expect(scoreInJapanese.html).toContain('「プレイ時」は実際にプレイしたときの判定ルール');
    expect(score.html).toContain('beatoraja');
    expect(score.html).toContain('DX Mode');
    expect(score.html).toContain(`/api/v0/scores/${firstScore}/replay`);

    const ranking = await page(`/charts/${encodeURIComponent(chart.chartFingerprint)}`);
    expect(ranking.status).toBe(200);
    expect(ranking.html).toContain('2 players');
    // Ranked by EX-Score: 18 (nine PGREATs) above 8.
    // EX-Score over its rate: ten notes make a maximum of 20.
    // The EX-Score sits over its DJ LEVEL and rate.
    expect(ranking.html).toMatch(/>18<\/span><\/div><div class="[^"]*">.*?>AAA<\/span> 90\.00%</);
    expect(ranking.html.indexOf(' 90.00%<')).toBeLessThan(ranking.html.indexOf(' 40.00%<'));
    expect(ranking.html.indexOf(' 40.00%<')).toBeGreaterThan(0);
    // A row opens the play it shows, and its info icon opens the play's details.
    expect(ranking.html).toContain('aria-label="Play of');
    // The filters are switches, and say whether they are on.
    expect(ranking.html).toMatch(/role="switch" aria-checked="false"[^>]*>.*?Show every play/);
    // With the client script, a switch updates the page in place and puts its URL in the history (partial-swap.ts).
    expect(ranking.html).toMatch(/role="switch"[^>]*hx-get="[^"]*every=1"[^>]*hx-push-url="true"/);
    expect(ranking.html).toContain('popovertarget="info-');
    expect(ranking.html).toContain('popover="auto"');
    // The card is a tooltip anchored to its icon.
    expect(ranking.html).toMatch(/data-tooltip-for="(info-[^"]+)"[^>]*style="anchor-name:--\1"/);
    expect(ranking.html).toContain("card.style.setProperty('--tip-x'");
    expect(ranking.html).toMatch(/card\.dataset\.point = box\.top\s*>= r\.bottom \? 'up' : 'down'/);
    expect(ranking.html).toContain('position-area:block-end span-inline-start');
    expect(ranking.html).toContain('Recorded by');
    // The breadcrumb trail starts at the Scoreboard.
    expect(ranking.html).toContain('aria-label="Breadcrumb"');
    // Elsewhere: no file hash was recorded for this chart, so only the title search on BMS Search, encoded.
    expect(ranking.html).toContain('https://bmssearch.net/search?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
    expect(ranking.html).not.toContain('mocha-repository.info');
    expect(ranking.html).toContain('<h2>Related links</h2></header>');
    // Chart details and figures: the replay's metadata, the play counts and the lamp spread.
    expect(ranking.html).toContain('>Chart information<');
    expect(ranking.html).toContain('>Judgment rank<');
    expect(ranking.html).toContain('>Chart ID<');
    expect(ranking.html).toContain('Be-Music generates this identifier from the contents of the chart.');
    expect(ranking.html).toContain('>First play<');
    expect(ranking.html).toContain('Each player’s personal best, scored under LR2 rules.');
    expect(ranking.html).toContain('Assisted plays only');
    expect(ranking.html).toContain('Include guests');
    const chartPath = `/charts/${encodeURIComponent(chart.chartFingerprint)}`;
    const japanese = await page(`${chartPath}?lang=ja`);
    expect(japanese.html).toContain('LR2 ルールで採点した、各プレイヤーの自己ベストです。');
    expect(japanese.html).toContain('すべてのプレイを表示');
    expect(japanese.html).toContain('>譜面情報<');
    expect(japanese.html).toContain('<h2>関連リンク</h2></header>');
    expect(japanese.html).toContain('BMS Search で検索');
    expect(japanese.html).toContain('>プレイモード<');
    expect(japanese.html).toContain('譜面に設定された判定の厳しさを表します。');
    expect(japanese.html).toContain('Be-Music が譜面の内容から生成する識別子です。');
    expect(japanese.html).toContain('アシストありのみ');
    expect(japanese.html).toContain('ゲストを含める');
    const allPlays = await page(`${chartPath}?every=1&lang=ja`, 'lb-ruleset=beatoraja');
    expect(allPlays.html).toContain('beatoraja ルールで採点し、プレイごとに順位を付けています。');
    expect(allPlays.html).not.toContain('各プレイヤーの自己ベストです。');
    expect((await page(`${chartPath}?every=1`)).html).toContain(
      'Each play is scored under LR2 rules and ranked separately.',
    );
    expect(ranking.html).toContain('>Clear lamp distribution<');
    expect(ranking.html).toContain('Each player counts once, based on their best clear lamp under LR2 rules.');
    expect(japanese.html).toContain('>クリアランプの分布<');
    expect(japanese.html).toContain('クリアランプを高い順に表示します。');
    expect(ranking.html).toContain('Clear lamps appear from highest to lowest.');
    expect(allPlays.html).toContain('beatoraja ルールでの各プレイヤーの最高クリアランプを集計しています。');

    const player = await page(`/players/${firstHandle}`);
    expect(player.status).toBe(200);
    expect(player.html).toContain(`@${firstHandle}`);
    // Player figures: plays, charts, the lamp and DJ Rank spreads of their bests, and the rulesets they played under.
    expect(player.html).toContain('>Average score percentage<');
    // Totals: the play time and the notes, with every judgment, and every lamp and rank in the legends.
    expect(player.html).toContain('>Play time<');
    expect(player.html).toContain('>Judgments<');
    expect(player.html).toContain('>EX HARD CLEAR<');
    expect(player.html).toContain('>DJ Ranks<');
    expect(player.html).toContain('>Played under<');

    // In Japanese, the player and score pages too.
    const playerJa = await page(`/players/${firstHandle}`, 'lb-lang=ja');
    expect(playerJa.html).toContain('>平均達成率<');
    expect(playerJa.html).toContain('>判定<');
    expect(playerJa.html).toContain('>最新のプレイ<');
    const scoreJa = await page(`/scores/${firstScore}`, 'lb-lang=ja');
    expect(scoreJa.html).toContain('>表示中</span>');
    expect(scoreJa.html).toContain('>リンクをコピー<');
  });

  test('the display ruleset is one setting for every page, switched without changing page URLs', async () => {
    const back = `/charts/${encodeURIComponent(chart.chartFingerprint)}?assisted=0`;
    const switched = await fetchApp(`/ruleset/beatoraja?next=${encodeURIComponent(back)}`);
    expect(switched.status).toBe(303);
    expect(switched.headers.get('location')).toBe(back);
    const setCookie = switched.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/^lb-ruleset=beatoraja;/);
    expect(setCookie).toContain('Path=/');
    const cookie = setCookie.split(';')[0]!;

    // Every page now reads beatoraja: the header's ruleset menu names and ticks it, the score page selects it.
    const top = await page('/', cookie);
    expect(top.html).toContain('scored under beatoraja');
    expect(top.html).toContain('aria-label="Scoring rules: beatoraja"');
    expect(top.html).toMatch(/href="\/ruleset\/beatoraja[^"]*"[^>]*aria-current="true"/);
    // The switch updates the page in place too, without a history entry of its own: the page's URL stays.
    expect(top.html).toMatch(/hx-get="\/ruleset\/beatoraja\?next=%2F"/);
    expect(top.html).not.toMatch(/hx-get="\/ruleset\/[^"]*"[^>]*hx-push-url/);
    const score = await page(`/scores/${firstScore}`, cookie);
    expect(score.html).toMatch(/aria-label="beatoraja"\s+data-state="selected"\s*>.*?>\s*Viewing\s*<\/span\s*>/s);
    expect(score.html).toContain('>Played with</span>');
    // Without the cookie, LR2.
    expect((await page('/')).html).toContain('scored under LR2');

    // An unknown ruleset changes nothing, and the switch never redirects off the Scoreboard.
    const unknown = await fetchApp('/ruleset/popn?next=https://evil.example/');
    expect(unknown.status).toBe(303);
    expect(unknown.headers.get('location')).toBe('/');
    expect(unknown.headers.get('set-cookie')).toBeNull();
  });

  test('unknown pages, scores, charts and players are 404 pages', async () => {
    for (const [path, en, ja] of [
      ['/scores/missing', 'Play not found', 'プレイ記録が見つかりません'],
      ['/charts/bmfp0%3Amissing', 'Chart not found', '譜面が見つかりません'],
      ['/chartsets/missing', 'Chartset not found', '作品が見つかりません'],
      ['/players/nobody', 'Player not found', 'プレイヤーが見つかりません'],
      ['/whatever', 'Page not found', 'ページが見つかりません'],
    ] as const) {
      const response = await page(path);
      expect(response.status).toBe(404);
      expect(response.html).toContain(`>${en}</h1>`);
      expect(response.html).toMatch(/404<\/p>.*?href="\/".*?View community plays/s);
      const japanese = await page(path + '?lang=ja');
      expect(japanese.status).toBe(404);
      expect(japanese.html).toContain(`>${ja}</h1>`);
      expect(japanese.html).toContain('href="/?lang=ja"');
    }
  });
});

test('links the Player the deployment configures, as on workers.dev', async () => {
  const response = await app.request(ORIGIN + '/about', undefined, {
    ...env,
    PLAY_ORIGIN: 'https://play.someone.workers.dev/',
  });
  const html = (await response.text()).replace(/\s+>/g, '>');
  const footer = html.slice(html.lastIndexOf('<footer'));
  expect(footer).toContain('href="https://play.someone.workers.dev/">Play</a>');
  expect(html.slice(0, html.indexOf('<main'))).toContain('href="https://play.someone.workers.dev/"');
});

test('renders deployment metadata in the shared page footer', async () => {
  const response = await app.request(ORIGIN + '/about', undefined, {
    ...env,
    BUILD_TIMESTAMP: '2026-10-20T08:00:00Z',
    BUILD_REVISION: '0123456789abcdef',
  });
  const html = await response.text();
  expect(response.status).toBe(200);
  expect(html.split('</main>')[1]).toContain('2026-10-20 08:00:00 UTC');
  expect(html).toContain('>01234567</code>');
  const footer = html.slice(html.lastIndexOf('<footer')).replace(/\s+>/g, '>');
  expect(footer).toContain('aria-current="page">Scoreboard</span>');
  expect(footer).not.toContain('>Scoreboard</a>');
  expect(footer).toContain('href="https://be-music.app/dashboard">Dashboard</a>');
  expect(footer).toContain('href="https://registry.be-music.app/">Registry</a>');
  expect(footer).not.toContain('>Accounts</a>');
  expect(footer).toContain('href="https://play.be-music.app/">Play</a>');
  expect(footer).toContain('href="/about"');
  expect(footer).toContain('href="/help"');
  expect(footer).toMatch(
    /href="https:\/\/github.com\/nulltask\/be-music"\s+target="_blank"\s+rel="noopener noreferrer"/,
  );
  expect(footer).toContain('aria-label="Related links"');
  expect(footer).toContain('© 2026 Be-Music Dev Team · MIT License');
  const notice =
    'Because Scoreboard is in public beta, unavoidable circumstances, such as a change in how scores are calculated, may require us to reset rankings and account data.';
  expect(footer).toContain(notice);
  expect(footer.match(/public beta/gi)).toHaveLength(1);
  expect(footer.indexOf(notice)).toBeGreaterThan(footer.lastIndexOf('</nav>'));
});
