import { expect, openWithLibrary, test } from './support.ts';

/** Options dialog → Library & records → Device storage → Local data… lists what the player keeps in this browser, without changing it. */
test('the local data viewer lists localStorage keys and IndexedDB databases, and opens a value', async ({ player }) => {
  const { page } = player;
  await openWithLibrary(player, { 'be-music.hi-speed': '3.25' });
  // The settings document is written once a setting changes.
  await player.setOption(['Play options'], 'Auto play', true);
  await player.pressOption(['Library & records', 'Device storage'], 'Local data…');
  const dialog = page.locator('dialog.local-data-dialog');
  // A Basecoat dialog is an empty box; its panel, the child, is what shows.
  await expect(dialog.locator(':scope > div')).toBeVisible();
  await expect(dialog.locator('.local-data-usage')).not.toHaveText('Reading…');
  // What is stored now; a refresh reads it all again and must change none of it.
  const stored = () =>
    page.evaluate(async () => ({
      local: JSON.stringify(Object.entries(window.localStorage).sort(([a], [b]) => a.localeCompare(b))),
      databases: (await indexedDB.databases())
        .map((database) => database.name ?? '')
        .sort((a, b) => a.localeCompare(b)),
    }));
  const before = await stored();
  await dialog.getByRole('button', { name: 'Refresh' }).click();
  await expect(dialog.locator('.local-data-usage')).not.toHaveText('Reading…');

  const hiSpeed = dialog.locator('details', { has: page.locator('summary code', { hasText: /^be-music\.hi-speed$/ }) });
  await expect(hiSpeed.locator('summary')).toContainText('Initial hi-speed for the next play');
  await hiSpeed.locator('summary').click();
  await expect(hiSpeed.locator('pre')).toHaveText('3.25');
  // The settings belong to the library's owner, a guest here; the row still says what they are.
  const settings = dialog.locator('details', {
    has: page.locator('summary code', { hasText: /^be-music\.owner:guest:be-music\.option-settings$/ }),
  });
  await expect(settings.locator('summary')).toContainText('Every Options dialog setting');

  // The player's course database is listed with its store.
  const courses = dialog.locator('details[data-database="be-music"]');
  await expect(courses.locator(':scope > summary')).toContainText('Courses you made');
  await courses.locator(':scope > summary').click();
  await expect(courses.locator('summary code', { hasText: /^courses$/ })).toBeVisible();

  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).not.toHaveAttribute('open');
  expect(await stored()).toEqual(before);
});

test('a compressed replay is read only on request and replaces its binary description', async ({ player }) => {
  await player.open();
  await player.page.evaluate(async () => {
    const data = await new Response(
      new Blob(['{"title":"<replay>"}']).stream().pipeThrough(new CompressionStream('gzip')),
    ).blob();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('be-music-replays', 2);
      request.onupgradeneeded = () => {
        for (const store of ['replaySlots', 'replaySlotData', 'meta'])
          if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store);
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('replaySlotData', 'readwrite');
        transaction.objectStore('replaySlotData').put(data, 'chart:test#0');
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onabort = () => {
          db.close();
          reject(transaction.error);
        };
      };
    });
  });
  await player.pressOption(['Library & records', 'Device storage'], 'Local data…');
  const dialog = player.page.locator('dialog.local-data-dialog');
  const database = dialog.locator('[data-database="be-music-replays"]');
  await database.locator(':scope > summary').click();
  const store = database
    .locator('details')
    .filter({ has: player.page.locator(':scope > summary code', { hasText: /^replaySlotData$/ }) });
  await store.locator(':scope > summary').click();
  const record = store.locator('details');
  await expect(record.locator('pre')).toHaveCount(0);
  await record.locator(':scope > summary').click();
  await expect(record.locator('pre')).toHaveCount(1);
  await record.getByRole('button', { name: 'View replay JSON' }).click();
  await expect(record.locator('pre')).toHaveText('{\n  "title": "<replay>"\n}');
  await expect(record.locator('pre')).toHaveCount(1);
  await expect(record.getByRole('button')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Refresh' }).click();
  await expect(database).not.toHaveAttribute('open');
});
