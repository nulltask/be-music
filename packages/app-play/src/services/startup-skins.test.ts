import { expect, test, vi } from 'vite-plus/test';
import type { SkinFamilyOverride } from '../types.ts';
import { StartupSkins } from './startup-skins.ts';

const NEVER = new Promise<void>(() => {});

function skins(family: SkinFamilyOverride) {
  const putBack = vi.fn(async () => {});
  return { putBack, skins: new StartupSkins(() => family, putBack) };
}

test('nothing is waited for without a load, or with the built-in skin', async () => {
  const none = skins('lr2').skins;
  expect(none.pending).toBe(false);
  await none.loaded();
  const builtIn = skins('default').skins;
  void builtIn.track(NEVER);
  expect(builtIn.pending).toBe(false);
  await builtIn.loaded();
});

test.each(['lr2', 'auto'] as const)('the wait for %s ends when every load is over, failed ones too', async (family) => {
  const { skins: startup } = skins(family);
  let load!: () => void;
  void startup.track(new Promise<void>((resolve) => (load = resolve)));
  startup.track(Promise.reject(new Error('gone'))).catch(() => {});
  let over = false;
  const loaded = startup.loaded().then(() => (over = true));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(over).toBe(false);
  load();
  await loaded;
  expect(startup.pending).toBe(false);
});

test('the wait ends once the picked family is restored, whatever still loads', async () => {
  const { skins: startup, putBack } = skins('beatoraja');
  void startup.track(NEVER);
  let over = false;
  const loaded = startup.loaded().then(() => (over = true));
  await startup.restore(new Set(['lr2']));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(over).toBe(false);
  await startup.restore(new Set(['beatoraja']));
  await loaded;
  expect(putBack).toHaveBeenCalledTimes(2);
});
