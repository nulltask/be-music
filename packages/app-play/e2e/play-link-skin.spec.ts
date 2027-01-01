import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { CHARTS, mockRegistry, RELEASE_ID } from './registry.ts';
import { expect, test } from './support.ts';

/** The page opened, by a Registry play link or without one, by a player whose LR2 skin is in a remembered folder. */

const SECOND = CHARTS[1]!;
const FOLDER = 'My Skins';
const LINK = { release: RELEASE_ID, chart: SECOND.chartId };

/** The fixture LR2 skin's files: their paths, and their bytes in Base64 to hand to the page. */
async function skinFiles(): Promise<[path: string, body: string][]> {
  const root = join(process.env.E2E_FIXTURES!, 'skins/lr2');
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry): Promise<[string, string]> => {
        const path = join(entry.parentPath, entry.name);
        return [path.slice(root.length + 1).replaceAll('\\', '/'), (await readFile(path)).toString('base64')];
      }),
  );
}

/** Leaves what an earlier visit does: the skin's folder remembered, and LR2 chosen as the skin. */
async function seedSavedSkin(page: Page): Promise<void> {
  await page.route('**/__skin-seed', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('/__skin-seed');
  await page.evaluate(
    async ({ files, folder }) => {
      localStorage.setItem(
        'be-music.owner:guest:be-music.option-settings',
        JSON.stringify({ version: 0, updatedAt: 1, settings: { skinFamilyOverride: 'lr2', skinEffects: 'off' } }),
      );
      const top = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
      for (const [path, body] of files) {
        const names = path.split('/');
        const name = names.pop()!;
        let dir = top;
        for (const part of names) dir = await dir.getDirectoryHandle(part, { create: true });
        const writer = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await writer.write(Uint8Array.from(atob(body), (char) => char.charCodeAt(0)));
        await writer.close();
      }
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('be-music-folders', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('folders');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const transaction = db.transaction('folders', 'readwrite');
          transaction.objectStore('folders').put([top], 'last');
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
    },
    { files: await skinFiles(), folder: FOLDER },
  );
}

test('a play link opens select with the saved LR2 skin on the linked chart', async ({ player, page }) => {
  await mockRegistry(page);
  await seedSavedSkin(page);
  await player.open({ 'be-music.lang': 'en' }, LINK);
  const state = await player.waitFor(
    (state) => state.scene.family === 'lr2' && state.cursor?.bar?.title === SECOND.title,
    'the linked chart on the LR2 skin',
  );
  expect(state.scene.kind).toBe('select');
  await expect(page.locator('#folder-reconnect')).toBeHidden();
});

test('a play link offers to reconnect the skin folder and keeps the linked chart', async ({ player, page }) => {
  await mockRegistry(page);
  await seedSavedSkin(page);
  // The browser asks again: OPFS handles are always granted, so the permission is stubbed.
  await page.addInitScript(() => {
    let granted = false;
    Object.assign(FileSystemHandle.prototype, {
      queryPermission: async () => (granted ? 'granted' : 'prompt'),
      requestPermission: async () => {
        granted = true;
        return 'granted';
      },
    });
  });
  await player.open({ 'be-music.lang': 'en' }, LINK);
  const opened = await player.waitFor((state) => state.cursor?.bar?.title === SECOND.title, 'the linked chart');
  expect(opened.scene.family).not.toBe('lr2');

  const panel = page.locator('#folder-reconnect');
  await panel.locator('summary').click();
  await panel.getByRole('button', { name: FOLDER }).click();
  await player.waitFor(
    (state) => state.scene.family === 'lr2' && state.cursor?.bar?.title === SECOND.title && !state.loading,
    'the linked chart on the reconnected LR2 skin',
  );
  await expect(panel).toBeHidden();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('the first select screen of a later visit opens with the saved LR2 skin', async ({ player, page }) => {
  await seedSavedSkin(page);
  // The family of each select screen the stage shows, from the start.
  await page.addInitScript(() => {
    const families: string[] = [];
    Object.assign(window, { __families: families });
    const look = () => {
      const scene = window.__beMusicTest?.state().scene;
      if (scene?.kind === 'select' && families.at(-1) !== scene.family) families.push(String(scene.family));
      requestAnimationFrame(look);
    };
    look();
  });
  await player.open({ 'be-music.lang': 'en' });
  await player.waitFor((state) => state.scene.family === 'lr2' && !state.loading, 'the LR2 select screen');
  expect(await page.evaluate(() => (window as unknown as { __families: string[] }).__families)).toEqual(['lr2']);
});
