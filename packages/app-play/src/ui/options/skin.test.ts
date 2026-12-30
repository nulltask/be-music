import { expect, test, vi } from 'vite-plus/test';
import { SkinSettingsStore } from '../../skin-settings.ts';
import { rebuildSkinSettingsFolder } from './skin.ts';
import type { OptionsDialog } from './index.ts';

test('skin reset captures the cleared overrides in the unified settings document', () => {
  let reset: (() => void) | undefined;
  const skinSettings = new SkinSettingsStore();
  skinSettings.change((settings) => settings.set('test', { glow: false }).set('other', { glow: false }));
  const captured: unknown[] = [];
  const folder = {
    addBinding: () => ({ on: vi.fn() }),
  };
  const menu = {
    skinSettings,
    layout: { setGroupReset: (_id: string, callback: () => void) => (reset = callback) },
    skinSettingRows: [],
    place: () => folder,
    deps: {
      beMusicSkin: () => ({ id: 'test', settings: [{ kind: 'toggle', id: 'glow', label: 'Glow', default: true }] }),
      applyBeMusicSkinSettings: vi.fn(),
    },
    scheduleSettingsSave: () => captured.push(Object.fromEntries(skinSettings.current)),
    rebuildSkinSettingsFolder: vi.fn(),
  };
  rebuildSkinSettingsFolder.call(menu as unknown as OptionsDialog);
  expect(reset).toBeDefined();
  reset!();
  expect(captured).toEqual([{ other: { glow: false } }]);
  expect(menu.deps.applyBeMusicSkinSettings).toHaveBeenCalledOnce();
  expect(menu.rebuildSkinSettingsFolder).toHaveBeenCalledOnce();
});

test('a changed control sets the value of the skin on screen and leaves the other skins', () => {
  const skinSettings = new SkinSettingsStore({ other: { glow: false } });
  let change: ((event: { value: unknown }) => void) | undefined;
  const menu = {
    skinSettings,
    layout: { setGroupReset: vi.fn() },
    skinSettingRows: [],
    place: () => ({
      addBinding: () => ({ on: (_type: string, listener: typeof change) => (change = listener) }),
    }),
    deps: {
      beMusicSkin: () => ({ id: 'test', settings: [{ kind: 'toggle', id: 'glow', label: 'Glow', default: true }] }),
      applyBeMusicSkinSettings: vi.fn(),
    },
  };
  rebuildSkinSettingsFolder.call(menu as unknown as OptionsDialog);
  change!({ value: false });
  expect(Object.fromEntries(skinSettings.current)).toEqual({ other: { glow: false }, test: { glow: false } });
});
