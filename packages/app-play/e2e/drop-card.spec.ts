import { expect, SONGS, test } from './support.ts';

test('closes the optional Drop card with its close button, even with an empty library', async ({ player }) => {
  await player.open();
  await player.page.locator('.select-start [aria-label="More options"]').click();
  const card = player.page.locator('.drop-card');
  const close = card.getByRole('button', { name: 'Close drop card' });
  await close.click();
  await expect(card).toBeHidden();
  expect((await player.state()).library.charts).toBe(0);

  await player.page.evaluate(() => window.dispatchEvent(new Event('dragenter', { cancelable: true })));
  await expect(card).toBeVisible();
  await expect(close).toBeHidden();
  await player.page.evaluate(() => window.dispatchEvent(new Event('dragleave', { cancelable: true })));
  await expect(card).toBeHidden();
});

for (const viewport of [
  { width: 844, height: 390 },
  { width: 568, height: 320 },
]) {
  test.describe(`on a ${viewport.width}x${viewport.height} landscape phone`, () => {
    // Reduced motion drops the card's entry animation, which would still be moving the boxes measured here.
    test.use({ viewport, isMobile: true, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } });

    test('the Drop card fits under the site header, scrolls to its end and closes with a tap', async ({ player }) => {
      await player.open();
      await player.page.locator('.select-start [aria-label="More options"]').click();
      const { page } = player;
      const card = page.locator('.drop-card');
      const close = card.getByRole('button', { name: 'Close drop card' });
      const box = async (selector: string) => (await page.locator(selector).boundingBox())!;

      const header = await box('#player-service-header');
      const cardBox = await box('.drop-card');
      const closeBox = await box('.drop-card-close');
      expect(cardBox.y).toBeGreaterThanOrEqual(header.y + header.height);
      expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(viewport.height);
      expect(closeBox.y).toBeGreaterThanOrEqual(cardBox.y);

      // The last line is past the fold; scrolled to, it is inside the card, and the close button has not moved.
      await page.locator('.drop-card-body').evaluate((body) => body.scrollTo(0, body.scrollHeight));
      const notice = await box('.start-beta-notice');
      expect(notice.y).toBeGreaterThanOrEqual(cardBox.y);
      expect(notice.y + notice.height).toBeLessThanOrEqual(cardBox.y + cardBox.height);
      expect(await box('.drop-card-close')).toEqual(closeBox);

      // A phone's first tap on the stage goes fullscreen; one on the card must reach the button instead.
      await close.tap();
      await expect(card).toBeHidden();
      expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
    });
  });
}

test('keeps the Drop card until a dropped folder adds a chart', async ({ player }) => {
  await player.open();
  await player.page.locator('.select-start [aria-label="More options"]').click();
  const card = player.page.locator('.drop-card');
  await expect(card).toBeVisible();

  await player.dropText('Unrelated/readme.txt', 'No charts here');
  await expect(card).toBeVisible();
  await player.waitFor((state) => state.scene.kind === 'select', 'select after an unrelated drop');

  const loose = await player.dropText('loose.bms', '#TITLE Loose chart\n#BPM 120\n#WAV01 key.wav\n#00111:01\n');
  expect(loose.library.charts).toBe(1);
  await expect(card).toBeVisible();

  await player.dropText('Broken/broken.bmson', '{"version":"1.0.0",');
  await expect(card).toBeVisible();

  const folder = await player.drop('songs', { prefix: SONGS });
  expect(folder.library.charts).toBeGreaterThan(1);
  await expect(card).toBeHidden();
});

for (const skin of ['lr2', 'beatoraja'] as const) {
  test(`closes the Drop card when a ${skin} skin folder is dropped without charts`, async ({ player }) => {
    await player.open();
    await player.page.locator('.select-start [aria-label="More options"]').click();
    const card = player.page.locator('.drop-card');
    await expect(card).toBeVisible();

    const folder = await player.drop(`skins/${skin}`, { prefix: `Example ${skin}` });
    expect(folder.library.charts).toBe(0);
    await expect(card).toBeHidden();
  });
}

test('a first visit without catalog access offers local files and loads a folder', async ({ player, page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  await page.route('**/api/auth/get-session', (route) => route.fulfill({ json: null }));
  await page.route('https://registry.be-music.app/**', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { items: [], entries: [], issuer: 'https://registry.be-music.app' },
    }),
  );
  await player.open({ 'be-music.lang': 'en' });
  await expect(page.locator('.drop-card')).toBeHidden();
  await expect(page.locator('.select-start').getByRole('button', { name: 'Open folder' })).toBeVisible();
  expect((await player.state()).library.charts).toBe(0);
  await player.dropText('Local/first.bms', '#TITLE Local\n#BPM 120\n#00111:01\n');
  await player.waitFor((state) => state.library.charts === 1, 'first local chart');
});
