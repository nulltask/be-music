import { expect, test } from './support.ts';
import { mockRegistry } from './registry.ts';
for (const disconnected of [false, true])
  test(
    'a local offline copy opens after the original disappears ' +
      (disconnected ? 'without network' : 'and can be deleted'),
    async ({ player, page }) => {
      if (disconnected) await mockRegistry(page, { subscribed: true });
      await page.addInitScript(() => {
        Object.defineProperty(window, 'showDirectoryPicker', {
          value: async () => {
            const folder = await (
              await navigator.storage.getDirectory()
            ).getDirectoryHandle('My local music', { create: true });
            const file = await folder.getFileHandle('chart.bms', { create: true });
            const writer = await file.createWritable();
            await writer.write('#TITLE Local copy\n#BPM 120\n#00111:01\n');
            await writer.close();
            return folder;
          },
        });
      });
      const dialog = page.locator('#options-modal');
      const open = async () => {
        await player.open({ 'be-music.lang': 'en', 'be-music.built-in-skin': 'native' });
        await page.locator('[data-service-header="settings"]').click();
        await dialog.getByRole('tab', { name: 'Library', exact: true }).click();
      };
      await open();
      await dialog.getByText('Choose a folder to copy', { exact: true }).click();
      await dialog.getByText('Copy all files', { exact: true }).click();
      await expect(dialog.getByText('Saved and verified.')).toBeVisible();
      await page.evaluate(async () =>
        (await navigator.storage.getDirectory()).removeEntry('My local music', { recursive: true }),
      );
      await open();
      if (disconnected) {
        await player.waitFor((state) => state.library.charts === 2, 'subscribed remote charts');
        await page.context().setOffline(true);
      }
      await dialog.getByText('List copies', { exact: true }).click();
      await dialog.getByText('Verify and open', { exact: true }).click();
      await player.waitFor(
        (state) => state.library.charts === (disconnected ? 3 : 1),
        'the verified local chart',
        10000,
      );
      if (disconnected) {
        await expect(dialog.getByText('Verified and opened.')).toBeVisible();
        await dialog.locator('#options-modal-close').click();
        await expect(dialog).not.toBeVisible();
        const opened = await player.openPath(['Library', 'All tracks']);
        expect(opened.cursor?.bar?.title).toBe('Local copy');
        const select = page.locator('[data-be-music-screen="select"]');
        await expect(select.getByText(/Connect to the internet/).first()).toBeVisible();
        await select.getByText('Filter this folder', { exact: true }).click();
        await select.getByLabel('Playable only', { exact: true }).check();
        await expect(select.getByText(/2 hidden while offline/)).toBeVisible();
        await expect(select.getByRole('button', { name: /Local copy/ })).toBeVisible();
        await select.getByRole('button', { name: 'Include unplayable charts' }).click();
        await expect(select.getByLabel('Playable only', { exact: true })).not.toBeChecked();
        await expect(select.getByText(/Connect to the internet/).first()).toBeVisible();
        await select.getByText('Filter this folder', { exact: true }).click();
        await select.getByRole('button', { name: /Local copy/ }).click();
        await select.getByRole('button', { name: 'Auto play', exact: true }).click();
        await player.waitFor((state) => state.scene.kind === 'play', 'offline copy to play', 30000);
        return;
      }
      await dialog.getByText('Delete copy', { exact: true }).click();
      await dialog.getByText('Delete copy', { exact: true }).click();
      await expect(dialog.getByText('No copies saved.')).toBeVisible();
    },
  );

test('offline copies distinguish permission denial from missing files and allow retry', async ({ player, page }) => {
  await page.addInitScript(() => {
    let first = true;
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () => {
        const reason = first ? 'NotAllowedError' : 'NotFoundError';
        first = false;
        throw new DOMException('', reason);
      },
    });
  });
  await player.open({ 'be-music.lang': 'en' });
  await page.locator('[data-service-header="settings"]').click();
  const dialog = page.locator('#options-modal');
  await dialog.getByRole('tab', { name: 'Library', exact: true }).click();
  const choose = dialog.getByRole('button', { name: 'Choose a folder to copy' });
  await choose.click();
  await expect(dialog.getByText(/Folder access was denied/)).toBeVisible();
  await choose.click();
  await expect(dialog.getByText(/A file or folder is missing/)).toBeVisible();
  await expect(dialog.getByText(/Folder access was denied/)).toHaveCount(0);
});
