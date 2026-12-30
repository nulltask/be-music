import { afterEach, expect, test, vi } from 'vite-plus/test';
import { OPTIONS_LAYOUT } from '../../option-defaults.ts';
import { createPlayerGUIState } from '../../services/settings.ts';
import { OptionFolder } from '../options-controls.ts';
import { OptionsDialog, type OptionsDialogDeps } from './index.ts';
import { buildKeyConfigFolder } from './keys.ts';
import { OptionLayout } from './layout.ts';
import { SkinSettingsStore } from '../../skin-settings.ts';

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
});

test('one key press goes to the one row that waits for it', () => {
  const guiState = createPlayerGUIState({
    settings: {},
    signals: {} as never,
    devicePixelRatio: 1,
    builtInSkinId: () => 'default',
    actions: { openFolder: vi.fn(), openFiles: vi.fn(), screenshot: vi.fn() },
  });
  const menu = new OptionsDialog({
    settings: guiState,
    startSettings: {},
    skinSettings: new SkinSettingsStore(),
    beatorajaSkinOverridesByType: new Map(),
    audioContext: () => undefined,
    gameplayView: () => undefined,
    selectView: () => undefined,
  } as unknown as OptionsDialogDeps);
  menu.scheduleSettingsSave = vi.fn();
  const dialog = document.createElement('dialog');
  dialog.id = 'options-modal';
  const body = document.createElement('div');
  dialog.append(body);
  document.body.append(dialog);
  menu.gui = OptionFolder.dialog(dialog, body, 'Options');
  menu.layout = new OptionLayout(OPTIONS_LAYOUT, menu.gui, vi.fn());
  buildKeyConfigFolder.call(menu);
  menu.gui.expanded = true;

  const pages = (menu.keyConfigTabs as unknown as { pages: { element: HTMLElement }[] }).pages;
  // A lane's row waits; the player goes to the Screens page instead and picks an operation there.
  pages[1]!.element.querySelector<HTMLButtonElement>('button.options-key')!.click();
  pages[0]!.element.querySelector<HTMLButtonElement>('button.options-key')!.click();
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', bubbles: true, cancelable: true }),
  );
  expect(Object.values(guiState.actionKeys)).toEqual([['KeyG']]);
  expect(guiState.laneKeys).toEqual({});
  expect(dialog.querySelectorAll('[aria-pressed=true]')).toHaveLength(0);

  // A second click on the row, or closing the dialog, ends the wait.
  const lane = pages[1]!.element.querySelector<HTMLButtonElement>('button.options-key')!;
  const press = () =>
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'h', code: 'KeyH', bubbles: true, cancelable: true }),
    );
  lane.click();
  expect(lane.getAttribute('aria-pressed')).toBe('true');
  lane.click();
  press();
  lane.click();
  dialog.dispatchEvent(new Event('close'));
  press();
  expect(lane.getAttribute('aria-pressed')).toBe('false');
  expect(guiState.laneKeys).toEqual({});
  // Waiting, it takes the key.
  lane.click();
  press();
  expect(Object.values(guiState.laneKeys.beat ?? {})).toContainEqual(['h']);
});
