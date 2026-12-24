import { expect, test } from './support.ts';

test('local only stops account and catalog traffic and still opens local charts', async ({ player }) => {
  const { page } = player;
  await player.open({ 'be-music.lang': 'en' });
  await page.locator('[data-service-header="settings"]').click();
  const dialog = page.locator('#options-modal');
  await dialog.getByRole('tab', { name: 'Library', exact: true }).click();
  await dialog.getByRole('tab', { name: 'Catalogs', exact: true }).click();
  await dialog.getByLabel(/Local only on this browser/).check();
  const requests: string[] = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (
      url.pathname.startsWith('/api/') ||
      url.hostname.includes('registry.') ||
      url.hostname.includes('bemuse.') ||
      url.hostname.startsWith('fonts.')
    )
      requests.push(url.pathname);
    return route.continue();
  });
  await page.reload();
  await player.waitFor((state) => state.scene.kind === 'select', 'the local selection screen');
  await player.dropText('local.bms', '#TITLE Local\n#BPM 120\n#00111:01\n');
  await player.waitFor((state) => state.library.charts === 1, 'a local chart');
  await page.locator('[data-service-header="settings"]').click();
  await dialog.getByRole('tab', { name: 'Library', exact: true }).click();
  await dialog.getByRole('tab', { name: 'Catalogs', exact: true }).click();
  await expect(dialog.getByLabel(/Show new releases/)).toBeDisabled();
  expect(requests).toEqual([]);
  await dialog.getByLabel(/Local only on this browser/).uncheck();
  await page.reload();
  await player.waitFor((state) => state.scene.kind === 'select', 'selection after enabling online services');
  expect(requests).toContain('/api/auth/get-session');
});
