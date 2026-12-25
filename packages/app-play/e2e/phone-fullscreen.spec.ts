import { expect, test } from './support.ts';

/** Longer than Chromium keeps a page's transient user activation (5 s). */
const ACTIVATION_EXPIRY_MS = 6_000;

test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });

test("a phone's first tap on the stage goes fullscreen without an earlier gesture", async ({ player, page }) => {
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { firstTapEvents: seen });
    window.addEventListener(
      'touchstart',
      () => seen.push(`touchstart active=${navigator.userActivation.isActive}`),
      true,
    );
    window.addEventListener('click', (event) => {
      if (event.isTrusted) seen.push(`click on ${(event.target as Element).tagName}`);
    });
    document.addEventListener('fullscreenchange', () => seen.push('fullscreenchange'));
  });
  await player.open();
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => ((window as unknown as { firstTapEvents: string[] }).firstTapEvents.length = 0));

  // `page.evaluate`, and the locators built on it, grant the page user activation, which would let a request made on
  // `pointerdown` through. Let it run out, then touch through CDP alone.
  await page.waitForTimeout(ACTIVATION_EXPIRY_MS);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 422, y: 195 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('main');
  expect(await page.evaluate(() => (window as unknown as { firstTapEvents: string[] }).firstTapEvents)).toEqual([
    'touchstart active=false',
    'click on CANVAS',
    'fullscreenchange',
  ]);
});
