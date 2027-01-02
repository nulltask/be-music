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
import { expect, SMOKE, smokeGroup, test } from './support.ts';

/** Going from the Be-Music Registry to the player: play links (`?release=`) and add links (`/library/add`). */

const [FIRST, SECOND] = CHARTS as [(typeof CHARTS)[number], (typeof CHARTS)[number]];
/** The select screen's folder of the Registry's GRADE courses, apart from a course file's (`MY DAN`). */
const REGISTRY_GRADE_FOLDER = 'Dan';

test('Discover filters by configured level and lists event and year folders without registering charts', async ({
  player,
  page,
}) => {
  const registry = await mockRegistry(page, { eventAndYear: true });
  await player.open({ 'be-music.lang': 'en' });
  await player.waitFor((state) => state.cursor?.bar?.title === 'New', 'public offers');
  await page.locator('[data-service-header="settings"]').click();
  const dialog = page.locator('#options-modal');
  await dialog.getByRole('tab', { name: 'Library', exact: true }).click();
  await dialog.getByRole('tab', { name: 'Catalogs', exact: true }).click();
  await dialog.getByRole('spinbutton', { name: 'Minimum level', exact: true }).fill('4');
  await dialog.getByRole('spinbutton', { name: 'Maximum level', exact: true }).fill('3');
  await dialog.getByRole('button', { name: 'Apply range' }).click();
  await expect(dialog.getByText(/Enter a minimum level/)).toBeVisible();
  await dialog.getByRole('spinbutton', { name: 'Maximum level', exact: true }).fill('15');
  await dialog.getByRole('button', { name: 'Apply range' }).click();
  await dialog.locator('#options-modal-close').click();
  const open = async (...path: string[]) => player.openPath(['Be-Music Registry', ...path], true);
  expect((await open('Your Level')).cursor?.bar?.title).toBe(SECOND.title);
  expect((await open('Registry publication year', '2026')).cursor?.bar?.title).toBe(FIRST.title);
  expect((await open('By title', 'M')).cursor?.bar?.kind).toBe('chart');
  expect((await open('Daily picks')).cursor?.bar?.title).toBe(SECOND.title);
  expect((await open('By creator')).cursor?.bar?.kind).toBe('folder');
  expect((await open('By year made', '2008')).cursor?.bar?.title).toBe(FIRST.title);
  await open('Events', PACKAGE_NAME);
  await player.waitFor((state) => state.cursor?.bar?.title === FIRST.title, 'event package');
  expect(registry.fileReads()).toBe(0);
  expect((await player.state()).library.charts).toBe(0);
});
test('a folder filter stays local until an explicit global search and clears on exit', async ({ player, page }) => {
  await mockRegistry(page, { subscribed: true });
  const queries: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.pathname === '/v0/tracks') queries.push(url.searchParams.get('q') ?? '');
  });
  await player.open({ 'be-music.lang': 'en', 'be-music.built-in-skin': 'native' });
  await player.waitFor((state) => state.library.charts === 2, 'package');
  await player.openPath(['Library', 'All tracks']);
  const select = page.locator('[data-be-music-screen="select"]');
  await select.getByText('Filter this folder', { exact: true }).click();
  await select.getByLabel('Clear lamp', { exact: true }).selectOption('HARD');
  await select.getByLabel('DJ level', { exact: true }).selectOption('AAA');
  await expect(select.getByRole('button', { name: /Mock First/ })).toHaveCount(0);
  await select.getByRole('button', { name: 'Clear filters' }).click();
  await expect(select.getByLabel('DJ level', { exact: true })).toHaveValue('');
  await expect(select.getByRole('button', { name: /Mock First/ })).toBeVisible();
  await select.getByLabel('Minimum notes').fill('999999');
  await select.getByLabel('Minimum notes').press('Tab');
  await expect(select.getByRole('button', { name: /Mock First/ })).toHaveCount(0);
  await select.getByRole('button', { name: 'Clear filters' }).click();
  await expect(select.getByLabel('Minimum notes')).toHaveValue('');
  await select.getByLabel('Source or folder name').fill('private-local-folder');
  await expect(select.getByRole('button', { name: /Mock First/ })).toHaveCount(0);
  await select.getByRole('button', { name: 'Clear filters' }).click();
  await expect(select.getByRole('button', { name: /Mock First/ })).toBeVisible();
  await select.getByLabel('Search this folder').fill('Second');
  await expect(select.getByRole('button', { name: /Mock First/ })).toHaveCount(0);
  await expect(select.getByRole('button', { name: /Mock Second/ })).toBeVisible();
  expect(queries).toEqual([]);
  await select.getByRole('button', { name: 'Search everywhere' }).click();
  await expect.poll(() => queries).toEqual(['Second']);
  await select.getByRole('searchbox', { name: 'Search charts' }).fill('');
  await select.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(select.getByText('Filter this folder')).toHaveCount(0);
});
test('a package and its best record survive a second startup without duplicates', async ({ player, page }) => {
  await mockRegistry(page, { subscribed: true });
  const records = {
    version: 0,
    records: { ['lr2:sha256:' + FIRST.sha256]: { lamp: 'HARD', exScore: 28, playCount: 4 } },
  };
  await page.addInitScript((records) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('be-music.chart-best-records', JSON.stringify(records));
      sessionStorage.setItem('seeded', '1');
    }
  }, records);
  await player.open({ 'be-music.lang': 'en' });
  for (let startup = 0; startup < 2; startup++) {
    if (startup) await page.reload();
    await player.waitFor(
      (state) => state.library.charts === CHARTS.length && !state.loading,
      'registered package',
      15000,
    );
    const first = await player.openPath(['Added from', 'Packages', PACKAGE_NAME]);
    expect(first.cursor?.bar?.title).toBe(FIRST.title);
    await player.key('ArrowDown');
    await player.waitFor((state) => state.cursor?.bar?.title === SECOND.title, 'second chart', 5000);
    await player.key('ArrowDown');
    await player.waitFor((state) => state.cursor?.bar?.title === FIRST.title, 'first chart again', 5000);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('be-music.chart-best-records') ?? 'null'));
    expect(stored).toEqual(records);
  }
});

test('an unsafe release file is rejected without sending its token to the asset host or proxy', async ({
  player,
  page,
}) => {
  await mockRegistry(page, { unsafeFile: true });
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('private-fixture')) requests.push(request.url());
  });
  await page.route('https://cdn.example.com/**', (route) => route.abort());
  player.expectedErrors.push(/Registry release load failed RegistryReleaseError/);
  await player.open({ 'be-music.lang': 'en' }, { release: RELEASE_ID, chart: FIRST.chartId });
  const alert = page.locator('#release-link').getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).not.toContainText('private-fixture');
  expect(requests).toEqual([]);
  expect((await player.state()).scene.kind).toBe('select');
});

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
    // The release's other chart is listed beside it.
    await player.key('ArrowDown');
    await player.waitFor((state) => state.cursor?.bar?.title === SECOND.title, "the release's second chart");
  },
);

test(
  "an empty library opens on the Registry's Packages, whose charts are listed to try",
  SMOKE,
  async ({ player, page }) => {
    const registry = await mockRegistry(page, { offersPackage: true });
    // A first visit has no source of charts, so there is nothing to play.
    await player.open();
    await player.waitFor((state) => state.cursor?.bar?.title === 'Packages', 'the Packages folder');
    await player.key('Enter');
    await player.waitFor((state) => state.cursor?.bar?.title === PACKAGE_NAME, 'the Package');
    await player.key('Enter');
    const opened = await player.waitFor(
      (state) => state.cursor?.bar?.title === FIRST.title,
      "the Package's first chart",
    );
    expect(opened.cursor?.folderPath).toEqual(['Be-Music Registry', 'Packages', PACKAGE_NAME]);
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

test(
  "an added Course stays in the Registry's course folder after a reload",
  smokeGroup(1),
  async ({ player, page }) => {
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
  },
);

test('a folder-only Package remains playable from Added from across reloads', async ({ player, page }) => {
  const registry = await mockRegistry(page, { subscribed: true });
  await player.open(
    { 'be-music.built-in-skin': 'native', 'be-music.lang': 'en' },
    { type: 'package', id: PACKAGE_ID },
    { path: '/library/add' },
  );
  const dialog = page.locator('dialog.library-add-dialog');
  const choice = dialog.getByRole('checkbox', { name: /only in its folder/ });
  await choice.check();
  await expect(choice).toBeChecked();
  await page.keyboard.press('Escape');
  // Closing the add link removes its query, including the test hook.
  await page.goto('/?e2e=1');
  await player.waitFor(
    (state) => state.scene.kind === 'select' && state.library.charts === CHARTS.length,
    'subscription',
  );
  const select = page.locator('[data-be-music-screen="select"]');
  const search = select.getByRole('searchbox', { name: 'Search charts' });
  await search.fill('Mock');
  await expect(select.getByText('Other sources and tables', { exact: true })).toBeVisible();
  await expect(select.getByRole('button', { name: /Mock First/ })).toHaveCount(1);
  await search.fill('');
  const folder = await player.openPath(['Added from', 'Packages', PACKAGE_NAME]);
  expect(folder.cursor?.bar?.title).toBe(FIRST.title);
  expect(registry.fileReads()).toBe(0);
  await page.goto(`/library/add?e2e=1&type=package&id=${PACKAGE_ID}`);
  await expect(choice).toBeChecked();
  await choice.uncheck();
  await page.keyboard.press('Escape');
  const library = await player.openPath(['Library', 'All tracks']);
  expect(library.cursor?.bar?.title).toBe(FIRST.title);
});

test('an IIDX controller retries a failed link and marks the chart without starting it', async ({ player, page }) => {
  const registry = await mockRegistry(page);
  player.expectedErrors.push(/Registry release load failed FetchStatusError: .* HTTP 503/u);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [
        {
          index: 0,
          connected: true,
          id: 'beatmania IIDX controller',
          mapping: '',
          axes: [0],
          buttons: Array.from({ length: 10 }, (_, index) => ({
            pressed: document.documentElement.dataset.padKey === String(index + 1),
          })),
        },
      ],
    });
  });
  const hold = (key: number) =>
    page.evaluate((key) => {
      document.documentElement.dataset.padKey = String(key);
    }, key);
  const releaseButtons = async () => {
    await hold(0);
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
  };
  registry.failManifest(503);
  await player.open({}, { release: RELEASE_ID, chart: SECOND.chartId });
  const dialog = page.locator('#release-link');
  await expect(dialog.getByRole('alert')).toBeVisible();
  registry.failManifest(undefined);
  await hold(1);
  await expect(dialog).toHaveCount(0);
  await hold(0);
  await player.waitFor((state) => state.cursor?.bar?.title === SECOND.title, 'the retried chart', 10000);
  await hold(3);
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem('be-music.owner:guest:be-music.favorites') ?? '{}').charts?.length,
      ),
    )
    .toBe(1);
  await hold(0);
  expect((await player.state()).scene.kind).toBe('select');
  await hold(5);
  await player.waitFor((state) => state.cursor?.folderPath[0] === 'Courses', 'controller enters Courses', 5000);
  await releaseButtons();
  await hold(2);
  await player.waitFor(
    (state) => state.cursor?.folderPath.length === 0 && state.cursor.bar?.title === 'Courses',
    'controller returns to the category list',
    5000,
  );
  await releaseButtons();
  await hold(1);
  await player.waitFor((state) => state.cursor?.folderPath[0] === 'Courses', 'controller opens the category', 5000);
  await releaseButtons();
  await hold(5);
  await player.waitFor(
    (state) => state.cursor?.bar?.title === SECOND.title,
    'controller restores the selected chart',
    5000,
  );
  await hold(0);
});

test('a missing chart ID never selects another chart of the same release', async ({ player, page }) => {
  await mockRegistry(page);
  player.expectedErrors.push(/Registry release load failed RegistryReleaseError/);
  await player.open({ 'be-music.lang': 'en' }, { release: RELEASE_ID, chart: UNKNOWN_RELEASE_ID });
  await expect(page.locator('#release-link').getByRole('alert')).toContainText('does not exist');
  const state = await player.state();
  expect(state.scene.kind).toBe('select');
  expect(state.results).toHaveLength(0);
});

test('a chart file the Registry fails to send says so, and Try again opens the chart', async ({ player, page }) => {
  const registry = await mockRegistry(page);
  player.expectedErrors.push(/Registry release load failed FetchStatusError: .* HTTP 503/u);
  registry.failFiles(503);
  await player.open({ 'be-music.lang': 'en' }, { release: RELEASE_ID, chart: SECOND.chartId });
  const dialog = page.locator('#release-link');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByRole('alert')).not.toContainText('does not exist');
  registry.failFiles(undefined);
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await player.waitFor((state) => state.cursor?.bar?.title === SECOND.title, 'the retried chart', 10000);
});

test('a play link shows its chart past a key filter saved before', async ({ player, page }) => {
  await mockRegistry(page, { subscribed: true });
  await player.open({ 'be-music.lang': 'en' });
  await player.setOption(['Select'], 'Key filter', 'KEYS_14');
  await player.waitFor((state) => state.cursor?.list?.keysFilter === 'KEYS_14', 'the key filter');
  await player.open({ 'be-music.lang': 'en' }, { release: RELEASE_ID, chart: SECOND.chartId });
  const opened = await player.waitFor((state) => state.cursor?.bar?.title === SECOND.title, 'the linked chart');
  expect(opened.cursor?.list?.keysFilter).toBe('ALL');
});

test('three registered level 12 charts are selectable by package, membership and level', async ({ player, page }) => {
  await mockRegistry(page, { subscribed: true, levelTwelve: true });
  await player.open({ 'be-music.lang': 'en' });
  await player.waitFor((state) => state.library.charts === 3, 'three registered charts');
  for (const path of [
    ['Added from', 'Packages', PACKAGE_NAME],
    ['Library', 'All tracks'],
    ['Level', '12'],
    ['Recent', 'Recently added'],
  ]) {
    await player.openPath(path);
    const seen = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const current = (await player.state()).cursor?.bar?.title;
      expect(current).toBeTruthy();
      seen.add(current!);
      await player.key('ArrowDown');
      await player.waitFor((state) => state.cursor?.bar?.title !== current, 'the next registered chart');
    }
    expect([...seen].sort()).toEqual(['Mock First', 'Mock Second', 'Mock Third']);
  }
});

test('playing a search result saves recent history without adding it or marking it', async ({ player, page }) => {
  await mockRegistry(page);
  const changes: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/v0/library/subscriptions') && req.method() !== 'GET') changes.push(req.method());
  });
  await page.route('**/api/auth/get-session', (route) => route.fulfill({ json: null }));
  await player.open({ 'be-music.built-in-skin': 'native', 'be-music.lang': 'en' });
  const select = page.locator('[data-be-music-screen="select"]');
  const before = await player.state();
  const marks = () => page.evaluate(() => localStorage.getItem('be-music.owner:guest:be-music.favorites'));
  const favorites = await marks();
  await select.getByRole('searchbox', { name: 'Search charts' }).fill('Mock');
  const row = select.getByRole('button', { name: /Mock Second/ });
  await row.click();
  await select.getByRole('button', { name: 'Auto play', exact: true }).click();
  await player.waitFor((state) => state.scene.kind === 'play', 'unregistered search result to play', 30000);
  const after = await player.state();
  expect(after.library.charts).toBe(before.library.charts);
  expect(await marks()).toEqual(favorites);
  expect(changes).toEqual([]);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const name = 'be-music-recent-plays:guest';
        if (!(await indexedDB.databases()).some((db) => db.name === name)) return [];
        return new Promise<string[]>((resolve, reject) => {
          const open = indexedDB.open(name);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const read = db.transaction('plays').objectStore('plays').getAll();
            read.onsuccess = () => resolve(read.result.map((item) => item.id));
            read.onerror = () => reject(read.error);
            db.close();
          };
        });
      }),
    )
    .toContain('registry:https://registry.be-music.app:' + RELEASE_ID + ':' + SECOND.chartId);
});

test('F10 opens a related course and returns to the Package', async ({ player, page }) => {
  const registry = await mockRegistry(page, { subscribed: true });
  await player.open({}, { type: 'course', id: COURSE_ID }, { path: '/library/add' });
  const dialog = page.locator('dialog.library-add-dialog');
  await expect(dialog).toContainText(COURSE_NAME);
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toContainText('Already in your library');
  await dialog.getByRole('button', { name: 'Close' }).click();
  const path = ['Added from', 'Packages', PACKAGE_NAME];
  const first = await player.openPath(path);
  await player.key('F10');
  const result = await player.waitFor((s) => s.cursor?.folderPath[0] === 'Courses', 'courses', 5000);
  expect(result.cursor?.bar?.title).toBe(COURSE_NAME);
  await player.key('F10');
  const back = await player.waitFor((s) => s.cursor?.folderPath.at(-1) === PACKAGE_NAME, 'Package');
  expect(back.cursor?.bar?.title).toBe(first.cursor?.bar?.title);
  expect(registry.fileReads()).toBe(0);
});
