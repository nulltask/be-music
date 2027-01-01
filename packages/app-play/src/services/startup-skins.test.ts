import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import type { LoadingOverlayElements } from '../loading-overlay.ts';
import type { SkinFamilyOverride } from '../types.ts';
import { StartupSkins } from './startup-skins.ts';

const showLabel = vi.hoisted(() => vi.fn());
vi.mock('lit', async (original) => ({ ...(await original<typeof import('lit')>()), render: vi.fn() }));
vi.mock('../ui/localized.ts', () => ({ localized: showLabel }));

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { querySelector: () => null });
});
afterEach(() => {
  vi.unstubAllGlobals();
  showLabel.mockClear();
});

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

function overlay() {
  const classes = new Set<string>();
  const element = () => ({ classList: { add: vi.fn(), remove: vi.fn() }, setAttribute: vi.fn(), style: {} });
  const cancel = Object.assign(new EventTarget(), { hidden: true, focus: vi.fn() });
  const elements = {
    loadingOverlay: {
      classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
      setAttribute: vi.fn(),
    },
    loadingLabel: element(),
    loadingBarFill: element(),
    loadingCounter: element(),
    loadingCancel: cancel,
  } as unknown as LoadingOverlayElements;
  return { elements, cancel, visible: () => classes.has('visible') };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test.each(['lr2', 'beatoraja'] as const)('the first select screen waits for every load of %s', async (family) => {
  const { skins: startup } = skins(family);
  const { elements, visible } = overlay();
  const loads: (() => void)[] = [];
  const start = vi.fn();
  const open = vi.fn(async () => expect(visible()).toBe(true));
  for (let index = 0; index < 2; index += 1) void startup.track(new Promise<void>((resolve) => loads.push(resolve)));
  const opened = startup.openFirstSelect(elements, start, open);
  expect(start).toHaveBeenCalledOnce();
  expect(visible()).toBe(true);
  expect(showLabel).toHaveBeenCalledWith('loadingSkin');
  loads[0]!();
  await startup.restore(new Set([family]));
  await tick();
  // The second folder would make the screen again.
  expect(open).not.toHaveBeenCalled();
  loads[1]!();
  await opened;
  expect(open).toHaveBeenCalledOnce();
  expect(visible()).toBe(false);
});

test('Cancel opens the first select screen without the skin', async () => {
  const { skins: startup } = skins('lr2');
  const { elements, cancel, visible } = overlay();
  void startup.track(NEVER);
  const open = vi.fn(async () => {});
  const opened = startup.openFirstSelect(elements, () => {}, open);
  expect(cancel.hidden).toBe(false);
  cancel.dispatchEvent(new Event('click'));
  await opened;
  expect(open).toHaveBeenCalledOnce();
  expect(cancel.hidden).toBe(true);
  expect(visible()).toBe(false);
});

test('the overlay goes when the first select screen fails to open', async () => {
  const { skins: startup } = skins('lr2');
  const { elements, visible } = overlay();
  void startup.track(Promise.resolve());
  const open = () => Promise.reject(new Error('no renderer'));
  await expect(startup.openFirstSelect(elements, () => {}, open)).rejects.toThrow('no renderer');
  expect(visible()).toBe(false);
});

test.each(['default', 'auto'] as const)('the first select screen opens at once with %s', async (family) => {
  const { skins: startup } = skins(family);
  const { elements } = overlay();
  void startup.track(NEVER);
  const order: string[] = [];
  await startup.openFirstSelect(
    elements,
    () => order.push('start'),
    async () => void order.push('open'),
  );
  expect(order).toEqual(['open', 'start']);
});
