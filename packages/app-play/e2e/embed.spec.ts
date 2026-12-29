import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { unzipSync, zipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { lr2CourseList } from '../../../scripts/course-checklist/fixtures.ts';
import { blockExternalHosts, expect, smokeGroup, test } from './support.ts';

/** Where the specs serve the zipped fixture folders on the embed's own origin. */
const TRACK_ROUTE = '/__e2e/track/';

async function zipFolders(folders: readonly string[]): Promise<Uint8Array> {
  const root = process.env.E2E_FIXTURES;
  if (root === undefined) throw new Error('E2E_FIXTURES is not set: run the specs through the Playwright config');
  const files: Record<string, Uint8Array> = {};
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else files[relative(root, path).split(sep).join('/')] = new Uint8Array(await readFile(path));
    }
  };
  for (const folder of folders) await walk(join(root, folder));
  return zipSync(files);
}

/** Opens the embed on a track holding the fixture `folders`, with `?chart=` and `?mode=` when given. */
async function openEmbed(page: Page, folders: readonly string[], chart?: string, mode?: 'play'): Promise<void> {
  const name = `${folders.join('-')}.zip`;
  const body = Buffer.from(await zipFolders(folders));
  await page.route(`**${TRACK_ROUTE}${name}`, (route) => route.fulfill({ body, contentType: 'application/zip' }));
  const query =
    (chart === undefined ? '' : `&chart=${encodeURIComponent(chart)}`) + (mode === undefined ? '' : `&mode=${mode}`);
  await page.goto(`/embed/?track=${encodeURIComponent(`${TRACK_ROUTE}${name}`)}${query}`);
}

const stageCanvas = (page: Page) => page.locator('canvas[aria-label="Be-Music stage"]');

/** Fails when `inner` sticks out of `outer`, as a theme's fixed button height once cut the content of a row or a button. */
async function expectInside(outer: Locator, inner: Locator): Promise<void> {
  const a = (await outer.boundingBox())!;
  const b = (await inner.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(a.x - 0.5);
  expect(b.y).toBeGreaterThanOrEqual(a.y - 0.5);
  expect(b.x + b.width).toBeLessThanOrEqual(a.x + a.width + 0.5);
  expect(b.y + b.height).toBeLessThanOrEqual(a.y + a.height + 0.5);
}

test(
  'a single chart waits behind a play button, plays in AUTO with seekable controls, and offers a replay',
  smokeGroup(1),
  async ({ page }, info) => {
    await openEmbed(page, ['songs/fixA']);
    const play = page.getByRole('button', { name: 'Play', exact: true });
    await expect(play).toBeEnabled({ timeout: 60_000 });
    await expect(stageCanvas(page)).toHaveCount(0);
    await expectInside(play, play.locator('svg'));
    const hud = page.locator('be-music-preview-hud');
    await expect(hud.getByRole('heading', { name: 'Fixture A' })).toBeVisible();
    await play.click();
    const seek = hud.getByRole('slider', { name: 'Seek' });
    await expect(seek).toBeEnabled({ timeout: 30_000 });
    for (const part of ['be-music-bga', 'be-music-lanes', 'be-music-notes', 'be-music-judge-line']) {
      await expect(page.locator(`be-music-playfield ${part} canvas`)).toBeAttached();
    }
    // Lanes on the left half, and the BGA as tall as the space above the controls, right of the lanes.
    const lanes = (await page.locator('be-music-lanes').boundingBox())!;
    const bga = (await page.locator('be-music-bga').boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(lanes.x + lanes.width).toBeLessThanOrEqual(viewport.width / 2);
    expect(bga.x).toBeGreaterThanOrEqual(lanes.x + lanes.width);
    expect(bga.height).toBeGreaterThan(viewport.height * 0.6);
    await page.screenshot({ path: info.outputPath('embed-play.png') });
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThanOrEqual(4);
    await expect(stageCanvas(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Replay', exact: true })).toBeEnabled({ timeout: 60_000 });
    await page.screenshot({ path: info.outputPath('embed-replay.png') });
  },
);

test('?mode=play lets the viewer play: the seek bar works, and M is a lane rather than mute', async ({ page }) => {
  await openEmbed(page, ['songs/fixA'], undefined, 'play');
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await expect(play).toBeEnabled({ timeout: 60_000 });
  // Before the play starts, M still mutes.
  const hud = page.locator('be-music-preview-hud');
  await page.keyboard.press('KeyM');
  await expect(hud.getByRole('button', { name: 'Unmute' })).toBeAttached();
  await page.keyboard.press('KeyM');
  await play.click();
  // The picture is a Pause button too: ask the controls bar's.
  const controls = hud.locator('be-music-playback-controls');
  await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeAttached({ timeout: 30_000 });
  // A play that can switch to AUTO seeks in either mode (ADR 0049), here as practice.
  await expect(hud.getByRole('slider', { name: 'Seek' })).toBeEnabled({ timeout: 30_000 });
  await page.keyboard.press('KeyM');
  await expect(hud.getByRole('button', { name: 'Mute', exact: true })).toBeAttached();
  await expect(hud.getByRole('button', { name: 'Unmute' })).toHaveCount(0);
  // A tap on the stage is part of playing, not a pause: only the controls bar pauses.
  await expect(hud.locator('.stage-hit')).toHaveCount(0);
  const stage = (await hud.boundingBox())!;
  await page.mouse.click(stage.x + stage.width * 0.25, stage.y + stage.height * 0.4);
  await expect(hud.locator('button.resume')).toHaveCount(0);
  await expect(
    hud.locator('be-music-playback-controls').getByRole('button', { name: 'Pause', exact: true }),
  ).toBeAttached();
});

test("the AUTO checkbox switches between the AUTO preview and the viewer's play without a ?mode=", async ({ page }) => {
  await openEmbed(page, ['songs/fixA']);
  const start = page.locator('be-music-preview-start');
  const auto = start.getByRole('checkbox', { name: 'AUTO' });
  await expect(start.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60_000 });
  await expect(auto).toBeChecked();
  await auto.uncheck();
  const play = start.getByRole('button', { name: 'Play', exact: true });
  await expect(play).toBeEnabled({ timeout: 60_000 });
  await expect(auto).not.toBeChecked();
  await play.click();
  // The viewer's play: it seeks like the AUTO one, and has no tap-to-pause layer over the stage.
  const hud = page.locator('be-music-preview-hud');
  await expect(hud.getByRole('slider', { name: 'Seek' })).toBeEnabled({ timeout: 30_000 });
  await expect(hud.locator('.stage-hit')).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('mode')).toBeNull();
});

test('a phone waits for Load, which shows the archive size, before downloading the track', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  await blockExternalHosts(context);
  const page = await context.newPage();
  let downloads = 0;
  page.on('request', (request) => {
    if (request.url().includes(TRACK_ROUTE) && request.method() === 'GET') downloads += 1;
  });
  await openEmbed(page, ['songs/fixA']);
  const load = page.locator('be-music-preview-start').getByRole('button');
  await expect(load).toContainText('Load');
  await expect(load).toContainText(/fixA\.zip · \d+ KB/);
  expect(downloads).toBe(0);
  await load.click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60_000 });
  expect(downloads).toBe(1);
  await context.close();
});

test('Back on a paused play leaves it for the replay button, the way back a touch screen has', async ({ page }) => {
  await openEmbed(page, ['songs/fixA'], undefined, 'play');
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60_000 });
  const hud = page.locator('be-music-preview-hud');
  const controls = hud.locator('be-music-playback-controls');
  await controls.getByRole('button', { name: 'Pause', exact: true }).click({ timeout: 30_000 });
  const back = hud.getByRole('button', { name: 'Back', exact: true });
  await expect(back).toBeVisible();
  // Under the play button, clear of it and of the controls bar.
  const resume = (await hud.locator('button.resume').boundingBox())!;
  const backBox = (await back.boundingBox())!;
  const bar = (await controls.boundingBox())!;
  expect(backBox.y).toBeGreaterThanOrEqual(resume.y + resume.height);
  expect(backBox.y + backBox.height).toBeLessThanOrEqual(bar.y + bar.height / 2);
  await back.click();
  await expect(page.getByRole('button', { name: 'Replay', exact: true })).toBeVisible({ timeout: 30_000 });
});

test('seeks back and forth: the time follows the second sought, and the combo is the one reached by playing there', async ({
  page,
}) => {
  // Fixture A at 150 BPM: a PGREAT every 0.4 s from 1.6 s to 6.0 s, twelve notes.
  const notesBy = (seconds: number): number => Math.max(0, Math.min(12, Math.floor((seconds - 1.6) / 0.4 + 1e-9) + 1));
  await openEmbed(page, ['songs/fixA']);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const hud = page.locator('be-music-preview-hud');
  const seek = hud.getByRole('slider', { name: 'Seek' });
  await expect(seek).toBeEnabled({ timeout: 30_000 });
  // Lets the seek bar go at `seconds`. A drag also seeks on `input`; `change` is the release.
  const seekTo = (seconds: number) =>
    seek.evaluate((input: HTMLInputElement, value: number) => {
      input.value = String(value);
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, seconds);
  const combo = hud.locator('p.line', { hasText: 'Combo' });
  const judgments = hud.locator('.judgments');
  const expectAt = async (seconds: number): Promise<void> => {
    const notes = notesBy(seconds);
    await expect.poll(async () => Number(await seek.inputValue())).toBeCloseTo(seconds, 1);
    // The combo and max combo a play from the start shows there, all PGREAT under AUTO.
    await expect(combo).toHaveText(new RegExp(`EX SCORE ${notes * 2}\\s[\\s\\S]*Combo ${notes}\\s*/\\s*${notes}\\s*$`));
    await expect(judgments).toHaveText(new RegExp(`PG\\s*${notes}\\b`));
  };
  // Paused, the play stays where it was sought.
  await page.keyboard.press('Space');
  await expect(hud.locator('button.resume')).toBeVisible();
  await seekTo(5);
  await expectAt(5);
  await expect(hud.locator('button.resume')).toBeVisible();
  // Back: the notes after the second sought are not judged any more, the max combo included.
  await seekTo(3);
  await expectAt(3);
  await seekTo(4.5);
  await expectAt(4.5);
  // Played on from there, the time runs on from the second sought and the combo keeps counting.
  await page.keyboard.press('Space');
  await expect(hud.locator('button.resume')).toHaveCount(0);
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThan(4.7);
  await expect(combo).toHaveText(/Combo 12\s*\/\s*12\s*$/, { timeout: 30_000 });
});

test('several charts list first, play the one picked at once, and return to the list', async ({ page }, info) => {
  await openEmbed(page, ['songs/fixA', 'songs/fixB']);
  const list = page.locator('be-music-preview-select');
  await expect(list.getByRole('button')).toHaveCount(2, { timeout: 60_000 });
  await expect(stageCanvas(page)).toHaveCount(0);
  for (const row of await list.getByRole('button').all()) {
    await expectInside(row, row.locator('[part~="artwork"]'));
    await expectInside(row, row.locator('.title'));
  }
  await expect(list.getByRole('button', { name: /Fixture A/ })).toContainText(
    /\d+ KEYS · BPM \d+.* · \d+ notes? · \d+:\d\d/,
  );
  // The list keeps its padding even under the page's reset of every element's padding.
  expect((await list.getByRole('heading').boundingBox())!.x).toBeGreaterThan(0);
  await page.screenshot({ path: info.outputPath('embed-select.png') });
  await list.getByRole('button', { name: /Fixture A/ }).click();
  await expect(list).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
  await expect(page.locator('be-music-preview-hud').getByRole('heading', { name: 'Fixture A' })).toBeVisible();
  await expect(page.locator('be-music-preview-select').getByRole('button')).toHaveCount(2, { timeout: 60_000 });
});

test('the playlist of a play picks another chart, or leaves the play for the list', async ({ page }, info) => {
  await openEmbed(page, ['songs/fixA', 'songs/fixD']);
  const list = page.locator('be-music-preview-select');
  await list.getByRole('button', { name: /Fixture D/ }).click({ timeout: 60_000 });
  const hud = page.locator('be-music-preview-hud');
  const seek = hud.getByRole('slider', { name: 'Seek' });
  await expect(seek).toBeEnabled({ timeout: 30_000 });
  const button = hud.getByRole('button', { name: 'Playlist', exact: true });
  expect((await button.boundingBox())!.x).toBeLessThan(
    (await hud.getByRole('button', { name: 'Options' }).boundingBox())!.x,
  );
  await button.click();
  const playlist = hud.getByRole('region', { name: 'Playlist' });
  const rows = playlist.getByRole('list', { name: 'Charts' }).getByRole('button');
  await expect(rows).toHaveCount(2);
  // By the title alone: Fixture D's genre and difficulty, "FIXTURE" and "ANOTHER", together match "Fixture A".
  const currentTitle = playlist.locator('[aria-current="true"] .title');
  await expect(currentTitle).toHaveText('Fixture D dense');
  await page.screenshot({ path: info.outputPath('embed-playlist.png') });
  // The play goes on under the open playlist, and Tab moves through it instead of pausing the play.
  const before = Number(await seek.inputValue());
  await page.keyboard.press('Tab');
  await expect(playlist.getByRole('button', { name: 'Back to list' })).toBeFocused();
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThan(before);
  await expect(hud.locator('button.resume')).toHaveCount(0);
  // Escape closes the playlist and leaves the play running.
  await page.keyboard.press('Escape');
  await expect(playlist).toHaveCount(0);
  await expect(hud.getByRole('heading', { name: 'Fixture D' })).toBeVisible();

  await button.click();
  await rows.filter({ has: page.locator('.title', { hasText: /^Fixture A$/ }) }).click();
  await expect(hud.getByRole('heading', { name: 'Fixture A' })).toBeVisible();
  await expect(playlist).toHaveCount(0);
  await expect(seek).toBeEnabled({ timeout: 30_000 });
  await button.click();
  await expect(currentTitle).toHaveText('Fixture A');
  await playlist.getByRole('button', { name: 'Back to list' }).click();
  await expect(list.getByRole('button')).toHaveCount(2, { timeout: 30_000 });
  await expect(hud).toHaveCount(0);
});

test('a chart picked while another one loads plays, and the one left does not come back', async ({ page }) => {
  await openEmbed(page, ['songs/fixA', 'songs/fixD']);
  const list = page.locator('be-music-preview-select');
  await expect(list.getByRole('button')).toHaveCount(2, { timeout: 60_000 });
  // Hold the samples back, so the first pick is still loading when the second one takes over.
  await page.evaluate(() => {
    // eslint-disable-next-line typescript/unbound-method
    const decode = BaseAudioContext.prototype.decodeAudioData;
    const held = new Promise<void>((resolve) => Object.assign(window, { releaseSamples: resolve }));
    BaseAudioContext.prototype.decodeAudioData = async function (...args) {
      await held;
      return decode.apply(this, args);
    };
  });
  await list.getByRole('button', { name: /Fixture A/ }).click();
  const hud = page.locator('be-music-preview-hud');
  await expect(hud.getByRole('progressbar', { name: 'Loading' })).toBeVisible();
  await hud.getByRole('button', { name: 'Playlist', exact: true }).click();
  await hud
    .getByRole('region', { name: 'Playlist' })
    .getByRole('button', { name: /Fixture D/ })
    .click();
  await expect(hud.getByRole('heading', { name: 'Fixture D' })).toBeVisible();
  await page.evaluate(() => (window as unknown as { releaseSamples: () => void }).releaseSamples());
  await expect(hud.getByRole('slider', { name: 'Seek' })).toBeEnabled({ timeout: 30_000 });
  await expect(hud).toHaveCount(1);
  await expect(hud.getByRole('heading', { name: 'Fixture D' })).toBeVisible();
});

test('?chart= plays the chart it names on its own, and a name matching none lists the track', async ({ page }) => {
  await openEmbed(page, ['songs/fixA', 'songs/fixB'], 'fixB.bms');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator('be-music-preview-hud').getByRole('heading', { name: 'Fixture B' })).toBeVisible();
  await expect(page.locator('be-music-preview-select')).toHaveCount(0);
  // Played on its own, it has no list to go back to.
  await expect(page.locator('be-music-preview-hud').getByRole('button', { name: 'Playlist' })).toHaveCount(0);

  await openEmbed(page, ['songs/fixA', 'songs/fixB'], 'missing.bms');
  await expect(page.locator('be-music-preview-select').getByRole('button')).toHaveCount(2, { timeout: 60_000 });
});

test('a long chart list scrolls to its last chart', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 200 });
  await openEmbed(page, ['songs']);
  const list = page.locator('be-music-preview-select');
  const rows = list.getByRole('button');
  await expect(rows.first()).toBeVisible({ timeout: 60_000 });
  const last = rows.last();
  await expect(last).not.toBeInViewport();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
});

test('a paused play shows a centred play button, and the controls fade out while the viewer is idle', async ({
  page,
}) => {
  await openEmbed(page, ['songs/fixD']);
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60_000 });
  const hud = page.locator('be-music-preview-hud');
  await expect(hud.getByRole('slider', { name: 'Seek' })).toBeEnabled({ timeout: 30_000 });
  await hud.locator('be-music-playback-controls').getByRole('button', { name: 'Pause', exact: true }).click();
  const resume = hud.locator('button.resume');
  await expect(resume).toBeVisible();
  await expectInside(resume, resume.locator('svg'));
  await expect(hud.getByText('Paused', { exact: true })).toHaveCount(0);
  // Paused, the controls stay however long the viewer waits.
  await page.waitForTimeout(3500);
  await expect(hud).not.toHaveAttribute('controls-hidden');
  await resume.click();
  await expect(resume).toHaveCount(0);
  // Playing untouched, they fade out; moving the pointer brings them back.
  await expect(hud).toHaveAttribute('controls-hidden', '', { timeout: 6000 });
  await page.mouse.move(10, 10);
  await expect(hud).not.toHaveAttribute('controls-hidden');
});

test('the play fills the window at any aspect ratio and follows a resize, then still seeks', async ({ page }, info) => {
  await openEmbed(page, ['songs/fixD']);
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60_000 });
  const hud = page.locator('be-music-preview-hud');
  const seek = hud.getByRole('slider', { name: 'Seek' });
  await expect(seek).toBeEnabled({ timeout: 30_000 });
  await hud.locator('be-music-playback-controls').getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(hud.locator('button.resume')).toBeVisible();
  const sizes = [
    { name: '16x9', width: 1280, height: 720 },
    { name: '4x3', width: 1024, height: 768 },
    { name: '21x9', width: 1680, height: 720 },
    { name: 'phone-portrait', width: 375, height: 812 },
    { name: 'tablet-portrait', width: 768, height: 1024 },
    { name: 'phone-landscape', width: 812, height: 375 },
  ];
  for (const size of sizes) {
    await page.setViewportSize(size);
    // No letterbox: the HUD's and the playfield's stages cover the whole window.
    for (const stage of [hud.locator('[part="stage"]'), page.locator('be-music-playfield [part="stage"]')]) {
      await expect
        .poll(async () => {
          const box = (await stage.boundingBox())!;
          return [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)];
        })
        .toEqual([0, 0, size.width, size.height]);
    }
    const lanes = (await page.locator('be-music-lanes').boundingBox())!;
    const bga = (await page.locator('be-music-bga').boundingBox())!;
    // The chart's facts fit their box, and stay off the lanes and the BGA.
    const facts = hud.locator('[aria-label="Chart and play status"]');
    expect(await facts.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    const factsBox = (await facts.boundingBox())!;
    if (size.height > size.width) expect(factsBox.y + factsBox.height).toBeLessThanOrEqual(lanes.y + 1);
    else expect(factsBox.x).toBeGreaterThanOrEqual(lanes.x + lanes.width);
    expect(factsBox.y >= bga.y + bga.height - 1 || factsBox.x >= bga.x + bga.width - 1).toBe(true);
    if (size.height > size.width) {
      expect(bga.y + bga.height).toBeLessThanOrEqual(lanes.y + 1);
      expect(lanes.x).toBeGreaterThanOrEqual(0);
      expect(lanes.x + lanes.width).toBeLessThanOrEqual(size.width);
    } else {
      expect(lanes.x + lanes.width).toBeLessThanOrEqual(size.width / 2 + 1);
      expect(bga.x).toBeGreaterThanOrEqual(lanes.x + lanes.width);
      expect(bga.x + bga.width).toBeLessThanOrEqual(size.width);
    }
    await page.screenshot({ path: info.outputPath(`embed-${size.name}.png`) });
  }
  // The controls still seek after the resizes.
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThanOrEqual(4);
});

test('asks the platform audio session for playback, so an iPhone in silent mode still plays the sound', async ({
  page,
}) => {
  // Chromium has no `navigator.audioSession` (Safari's Audio Session API); stand one in to see what the embed asks for.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' }, configurable: true });
  });
  await openEmbed(page, ['songs/fixA']);
  await expect
    .poll(() => page.evaluate(() => (navigator as { audioSession?: { type: string } }).audioSession?.type))
    .toBe('playback');
});

/** A course pack with both stages' assets; beatoraja is deliberately outside a `course/` folder. */
async function openCourseEmbed(
  page: Page,
  options: {
    format: 'lr2' | 'beatoraja';
    many?: boolean;
    missing?: boolean;
    kind?: 0 | 1 | 2;
    name?: string;
    query?: string;
  },
): Promise<void> {
  const files = unzipSync(await zipFolders(['songs/fixA', 'songs/fixB']));
  const paths = ['songs/fixA/fixA.bms', 'songs/fixB/fixB.bms'];
  const hashes = paths.map((path) => {
    const bytes = files[path]!;
    return {
      md5: createHash('md5').update(bytes).digest('hex'),
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  });
  if (options.missing) hashes[1] = { md5: '0'.repeat(32), sha256: '0'.repeat(64) };
  const names = options.many ? ['Preview course', 'Other course'] : ['Preview course'];
  const path = options.format === 'lr2' ? 'courses/preview.lr2crs' : 'preview.json';
  const content =
    options.format === 'lr2'
      ? lr2CourseList(names.map((title) => ({ title, type: options.kind ?? 0, md5s: hashes.map((hash) => hash.md5) })))
      : JSON.stringify(
          names.map((name) => ({
            name,
            hash: hashes.map(({ sha256 }) => ({ sha256 })),
            constraint: ['CLASS', 'NO_SPEED'],
          })),
        );
  files[path] = new TextEncoder().encode(content);
  const body = Buffer.from(zipSync(files));
  await page.route(`**${TRACK_ROUTE}course.zip`, (route) => route.fulfill({ body, contentType: 'application/zip' }));
  const query = options.query ?? path;
  await page.goto(
    `/embed/?track=${encodeURIComponent(`${TRACK_ROUTE}course.zip`)}&course=${encodeURIComponent(query)}${options.name === undefined ? '' : `&courseName=${encodeURIComponent(options.name)}`}`,
  );
}

for (const format of ['lr2', 'beatoraja'] as const) {
  test(`${format} course preview advances through its stages and Replay restarts the course`, async ({ page }) => {
    await openCourseEmbed(page, { format });
    const hud = page.locator('be-music-preview-hud');
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60_000 });
    await expect(hud.getByRole('heading', { name: 'Fixture A' })).toBeVisible();
    await expect(hud.getByText('Preview course · Stage 1 / 2', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(hud.getByRole('heading', { name: 'Fixture B' })).toBeVisible({ timeout: 60_000 });
    await expect(hud.getByText('Preview course · Stage 2 / 2', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Replay', exact: true })).toBeEnabled({ timeout: 60_000 });
    await expect(hud.getByRole('heading', { name: 'Fixture A' })).toBeVisible();
    await expect(page.locator('be-music-preview-select')).toHaveCount(0);
    await page.getByRole('button', { name: 'Replay', exact: true }).click();
    await expect(hud.getByRole('slider', { name: 'Seek' })).toBeEnabled();
  });
}

test('a course file with several definitions lists courses and returns there after playing', async ({ page }) => {
  await openCourseEmbed(page, { format: 'beatoraja', many: true });
  const list = page.getByRole('list', { name: 'Courses' });
  await expect(list.getByRole('button')).toHaveCount(2, { timeout: 60_000 });
  await expect(list.getByRole('button', { name: /Preview course/ })).toContainText('GRADE · 2 stages');
  await list.getByRole('button', { name: /Preview course/ }).click();
  const hud = page.locator('be-music-preview-hud');
  // Another course from the playlist starts from its first stage.
  await hud.getByRole('button', { name: 'Playlist', exact: true }).click({ timeout: 60_000 });
  const playlist = hud.getByRole('region', { name: 'Playlist' });
  await expect(playlist.locator('[aria-current="true"]')).toContainText('Preview course');
  await playlist.getByRole('button', { name: /Other course/ }).click();
  await expect(hud.getByText('Other course · Stage 1 / 2', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(hud.getByRole('heading', { name: 'Fixture B' })).toBeVisible({ timeout: 60_000 });
  await expect(list.getByRole('button')).toHaveCount(2, { timeout: 60_000 });
});

test('a named LR2 NONSTOP course uses the stitched chart with seeking and replay', async ({ page }) => {
  await openCourseEmbed(page, { format: 'lr2', many: true, kind: 1, name: 'Other course' });
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60_000 });
  const hud = page.locator('be-music-preview-hud');
  await expect(hud.getByRole('heading', { name: 'Other course' })).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const seek = hud.getByRole('slider', { name: 'Seek' });
  await expect(seek).toBeEnabled();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThanOrEqual(4);
  await expect(page.getByRole('button', { name: 'Replay', exact: true })).toBeEnabled({ timeout: 60_000 });
});

test('missing course files and missing stage charts show an error instead of playing a different chart', async ({
  page,
}) => {
  await openCourseEmbed(page, { format: 'beatoraja', query: 'missing.json' });
  await expect(page.getByText('Course file not found: missing.json', { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
  await openCourseEmbed(page, { format: 'lr2', name: 'Missing course' });
  await expect(page.getByText('Course not found: Missing course', { exact: true })).toBeVisible({ timeout: 60_000 });
  await openCourseEmbed(page, { format: 'lr2', missing: true });
  await expect(page.getByText('Preview course: 1 stage is not in the collection', { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await openCourseEmbed(page, { format: 'beatoraja', many: true, missing: true });
  await expect(page.getByRole('list', { name: 'Courses' }).getByRole('button').first()).toBeDisabled({
    timeout: 60_000,
  });
});

test('a play shows how much has loaded until its samples are in', async ({ page }, info) => {
  // Hold the samples back, as a large track or a slow download does.
  await page.addInitScript(() => {
    // Called below on the context it was taken from.
    // eslint-disable-next-line typescript/unbound-method
    const decode = BaseAudioContext.prototype.decodeAudioData;
    const held = new Promise<void>((resolve) => Object.assign(window, { releaseSamples: resolve }));
    BaseAudioContext.prototype.decodeAudioData = async function (...args) {
      await held;
      return decode.apply(this, args);
    };
  });
  await openEmbed(page, ['songs/fixA']);
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await expect(play).toBeEnabled({ timeout: 60_000 });
  const buffering = page.locator('be-music-preview-hud').getByRole('progressbar', { name: 'Loading' });
  // The play button stands alone; the loading sign takes its place once it is pressed.
  await expect(buffering).toBeHidden();
  await play.click();
  await expect(buffering).toBeVisible();
  await expect(buffering).toContainText(/Loading \d+%/);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('embed-buffering.png') });
  await page.evaluate(() => (window as unknown as { releaseSamples: () => void }).releaseSamples());
  await expect(buffering).toHaveCount(0);
});

test('the options menu turns the sounds, invisible notes and the hi-speed while the chart plays', async ({
  page,
}, info) => {
  const lane = Array.from({ length: 12 }, (_, measure) => `#${String(measure + 1).padStart(3, '0')}31:01010101`);
  const chart = ['#TITLE Invisible', '#BPM 120', '#WAV01 a.wav', '#01211:01', ...lane].join('\n');
  const body = Buffer.from(zipSync({ 'invisible/a.bms': new TextEncoder().encode(chart) }));
  await page.route(`**${TRACK_ROUTE}invisible.zip`, (route) => route.fulfill({ body, contentType: 'application/zip' }));
  await page.goto(`/embed/?track=${encodeURIComponent(`${TRACK_ROUTE}invisible.zip`)}`);
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60_000 });
  const hud = page.locator('be-music-preview-hud');
  await expect(hud.getByRole('slider', { name: 'Seek' })).toBeEnabled({ timeout: 30_000 });
  const gear = hud.getByRole('button', { name: 'Options' });
  const full = (await hud.getByRole('button', { name: 'Full screen' }).boundingBox())!;
  expect((await gear.boundingBox())!.x).toBeLessThan(full.x);
  await gear.click();
  const menu = hud.getByRole('group', { name: 'Options' });
  await expect(menu.getByRole('checkbox', { name: 'AUTO' })).toBeChecked();
  await expect(menu.getByRole('checkbox', { name: 'Key sounds' })).toBeChecked();
  await expect(menu.getByRole('checkbox', { name: 'BGM' })).toBeChecked();
  const invisible = menu.getByRole('checkbox', { name: 'Show invisible notes' });
  await expect(invisible).not.toBeChecked();
  /** Whether the notes canvas shows the overlay's green. */
  const showsGreen = () =>
    page.locator('be-music-notes canvas').evaluate((canvas: HTMLCanvasElement) => {
      if (canvas.width === 0 || canvas.height === 0) return false;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      for (let at = 0; at < data.length; at += 4)
        if (data[at + 3]! > 200 && data[at + 1]! > 200 && data[at]! < 80 && data[at + 2]! < 130) return true;
      return false;
    });
  expect(await showsGreen()).toBe(false);
  await invisible.check();
  await expect.poll(showsGreen).toBe(true);
  const hiSpeed = menu.getByRole('slider', { name: 'Hi-speed' });
  await hiSpeed.fill('10');
  await expect(menu).toContainText('10.0x');
  await hiSpeed.fill('3');
  await expect(menu).toContainText('3.0x');
  await page.screenshot({ path: info.outputPath('embed-options.png') });
  // Escape closes the menu and leaves the play running.
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(hud.getByRole('slider', { name: 'Seek' })).toBeEnabled();
  // The choices carry over to the replay.
  await expect(page.getByRole('button', { name: 'Replay', exact: true })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Replay', exact: true }).click();
  await gear.click();
  await expect(invisible).toBeChecked();
  await expect(menu).toContainText('3.0x');
});

test('a play lasts until its last sound has rung out, and its time counts it', async ({ page }) => {
  // One note at 2 s whose sound rings for 14 s: the chart ends at 16 s, well past the lead-out after the note.
  const chart = ['#TITLE Tail', '#BPM 120', '#WAV01 tail.wav', '#00111:01'].join('\n');
  const body = Buffer.from(
    zipSync({ 'tail/a.bms': new TextEncoder().encode(chart), 'tail/tail.wav': silentWAV(14) }, { level: 1 }),
  );
  await page.route(`**${TRACK_ROUTE}tail.zip`, (route) => route.fulfill({ body, contentType: 'application/zip' }));
  await page.goto(`/embed/?track=${encodeURIComponent(`${TRACK_ROUTE}tail.zip`)}`);
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60_000 });
  const seek = page.locator('be-music-preview-hud').getByRole('slider', { name: 'Seek' });
  await expect(seek).toBeEnabled({ timeout: 30_000 });
  await expect.poll(async () => Number(await seek.getAttribute('max'))).toBeCloseTo(16, 1);
  // Past the last note and its 4 s lead-out, the sound still plays.
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 30_000 }).toBeGreaterThan(12);
  const replay = page.getByRole('button', { name: 'Replay', exact: true });
  await expect(replay).toBeHidden();
  await expect(replay).toBeVisible({ timeout: 30_000 });
});

/** A mono 8-bit PCM WAV of `seconds` of silence. */
function silentWAV(seconds: number): Uint8Array {
  const rate = 8000;
  const size = seconds * rate;
  const wav = Buffer.alloc(44 + size, 0x80);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + size, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(size, 40);
  return new Uint8Array(wav);
}
