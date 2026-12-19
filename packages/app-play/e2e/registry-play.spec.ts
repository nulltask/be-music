import {
  CHARTS,
  COURSE_ID,
  COURSE_NAME,
  mockRegistry,
  PACKAGE_ID,
  PACKAGE_NAME,
  RELEASE_ID,
  UNKNOWN_RELEASE_ID,
} from './registry.ts';
import { expect, SMOKE, test } from './support.ts';

/** Going from the Be-Music Registry to the player: play links (`?release=`) and add links (`/library/add`). */

const [FIRST, SECOND] = CHARTS as [(typeof CHARTS)[number], (typeof CHARTS)[number]];
/** The select screen's folder of the Registry's GRADE courses, apart from a course file's (`MY DAN`). */
const REGISTRY_GRADE_FOLDER = 'Dan';

test('a play link to a chart in the library puts the cursor on its one row', SMOKE, async ({ player, page }) => {
  await mockRegistry(page, { subscribed: true });
  await player.open({}, { release: RELEASE_ID, chart: SECOND.chartId });
  const opened = await player.waitFor((state) => state.cursor?.bar?.title === SECOND.title, 'the linked chart');

  // Down through the folder: each of the release's charts once, then the linked one again.
  const passed = [opened.cursor?.bar?.title];
  for (let step = 0; step < CHARTS.length; step += 1) {
    const before = passed.at(-1);
    await player.key('ArrowDown');
    const moved = await player.waitFor((state) => state.cursor?.bar?.title !== before, `a row other than ${before}`);
    passed.push(moved.cursor?.bar?.title);
  }
  expect(passed).toEqual([SECOND.title, FIRST.title, SECOND.title]);
});

test(
  'a play link from a table opens the chart pressed, and a reload does not open it again',
  SMOKE,
  async ({ player, page }) => {
    const registry = await mockRegistry(page);
    await player.open({}, { release: RELEASE_ID, chart: SECOND.chartId, from: 'table:mock-table:3' });
    await player.waitFor((state) => state.cursor?.bar?.title === SECOND.title, 'the linked chart');
    // Play opens without asking to add anything.
    await expect(page.locator('dialog.library-add-dialog')).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).search, 'the link leaves the address').toBe('?e2e=1');
    expect(registry.fileReads()).toBe(CHARTS.length);

    await page.reload();
    await player.waitFor((state) => state.scene.kind === 'select' && !state.loading, 'the select screen');
    // Once the page has settled, what the reload would have fetched is fetched.
    await page.waitForLoadState('networkidle');
    expect(registry.fileReads()).toBe(CHARTS.length);
  },
);

test(
  "a play link to one of the Registry's newest releases puts the cursor on its chart",
  SMOKE,
  async ({ player, page }) => {
    await mockRegistry(page, { newest: true });
    await player.open({}, { release: RELEASE_ID });
    const opened = await player.waitFor((state) => state.cursor?.bar?.title === FIRST.title, 'the linked chart');
    expect(opened.cursor?.folderPath).toEqual(['Recent', 'Recently played']);
  },
);

test(
  "an empty library opens on the Registry's Packages, whose charts are listed to try",
  SMOKE,
  async ({ player, page }) => {
    const registry = await mockRegistry(page, { offersPackage: true });
    // Without the Bemuse server listed by default, there is nothing to play.
    await player.open({ 'be-music.bemuse-server-urls': '[]' });
    await player.waitFor((state) => state.cursor?.bar?.title === 'Packages', 'the Packages folder');
    await player.key('Enter');
    await player.waitFor((state) => state.cursor?.bar?.title === PACKAGE_NAME, 'the Package');
    await player.key('Enter');
    const opened = await player.waitFor(
      (state) => state.cursor?.bar?.title === FIRST.title,
      "the Package's first chart",
    );
    expect(opened.cursor?.folderPath).toEqual(['Discover the Registry', 'Packages', PACKAGE_NAME]);
    // Listing a Package reads its catalog, not its charts.
    expect(registry.fileReads()).toBe(0);
  },
);

for (const { locale, notFound, down, close, retry } of [
  { locale: 'en-US', notFound: 'does not exist', down: 'Try again later', close: 'Close', retry: 'Try again' },
  { locale: 'ja-JP', notFound: '存在しない', down: 'あとでもう一度', close: '閉じる', retry: '再試行' },
]) {
  test.describe(`in ${locale}`, () => {
    test.use({ locale });

    test('a play link that does not open says why', SMOKE, async ({ player, page }) => {
      const registry = await mockRegistry(page);
      // The player logs the failures this test causes.
      player.expectedErrors.push(/Registry release load failed FetchStatusError: .* HTTP (?:404|503)/u);
      await player.open({}, { release: UNKNOWN_RELEASE_ID });
      const dialog = page.locator('#release-link');
      await expect(dialog.getByRole('alert')).toContainText(notFound);
      await dialog.getByRole('button', { name: close }).click();
      await expect(dialog).toHaveCount(0);

      // A Registry that is down may answer the next time, so the dialog offers to try again.
      registry.failManifest(503);
      await player.open({}, { release: RELEASE_ID, chart: SECOND.chartId });
      await expect(dialog.getByRole('alert')).toContainText(down);
      registry.failManifest(undefined);
      await dialog.getByRole('button', { name: retry }).click();
      await player.waitFor((state) => state.cursor?.bar?.title === SECOND.title, 'the linked chart');
      await expect(dialog).toHaveCount(0);
    });
  });
}

test('an add link asks first and plays nothing', SMOKE, async ({ player, page }) => {
  const registry = await mockRegistry(page);
  await player.open({}, { type: 'package', id: PACKAGE_ID }, { path: '/library/add' });
  const dialog = page.locator('dialog.library-add-dialog');
  await expect(dialog).toContainText(PACKAGE_NAME);
  await expect(dialog.getByRole('button', { name: 'Add to library' })).toBeEnabled();
  expect((await player.state()).scene.kind).toBe('select');
  expect(registry.fileReads()).toBe(0);
});

test('what another tab added to the library shows on coming back to the page', SMOKE, async ({ player, page }) => {
  const registry = await mockRegistry(page);
  await player.open();
  // The page reads the library again only once its first read is over.
  await page.waitForLoadState('networkidle');
  expect((await player.state()).library.charts).toBe(0);

  registry.subscribe();
  // A headless page is never hidden, so the event stands in for the return.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const returned = await player.waitFor((state) => state.library.charts === CHARTS.length, "the Package's charts");
  expect(returned.scene.kind).toBe('select');
});

test("an added Course stays in the Registry's course folder after a reload", SMOKE, async ({ player, page }) => {
  await mockRegistry(page);
  await player.open({}, { type: 'course', id: COURSE_ID }, { path: '/library/add' });
  const dialog = page.locator('dialog.library-add-dialog');
  await expect(dialog).toContainText(COURSE_NAME);
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toContainText('Already in your library');
  await dialog.getByRole('button', { name: 'Close' }).click();

  for (const visit of ['the visit that added it', 'the next visit']) {
    await test.step(visit, async () => {
      if (visit === 'the next visit') await player.open();
      const state = await player.browseTo(REGISTRY_GRADE_FOLDER, COURSE_NAME);
      expect(state.cursor?.folderPath).toEqual(['Courses', REGISTRY_GRADE_FOLDER]);
      expect(state.cursor?.bar?.course).toMatchObject({ kind: 'grade' });
    });
  }
});
