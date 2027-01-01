import { expect, test, vi } from 'vite-plus/test';
import { setPlayerLang } from '../player-copy.ts';
import type { RememberedFolder } from '../services/remembered-folder.ts';
import { createFolderReconnectPanel } from './folder-reconnect-panel.ts';

test('offers each folder that waits for permission, and goes away once none does', () => {
  const dock = document.createElement('div');
  dock.id = 'auxiliary-panels';
  document.body.append(dock);
  try {
    setPlayerLang('en');
    const panel = createFolderReconnectPanel();
    const card = dock.querySelector<HTMLElement>('#folder-reconnect')!;
    expect(card.hidden).toBe(true);
    const folders = [{ name: 'Skins' }, { name: 'Pack' }] as RememberedFolder[];
    const reconnect = vi.fn();
    panel.show(folders, reconnect);
    expect(card.hidden).toBe(false);
    expect(card.getAttribute('aria-label')).toBe('Reconnect folders');
    const buttons = [...card.querySelectorAll('button')];
    expect(buttons.map((button) => button.textContent.trim())).toEqual(['Reconnect Skins', 'Reconnect Pack']);
    buttons[1]!.click();
    expect(reconnect).toHaveBeenCalledExactlyOnceWith(folders[1]);
    setPlayerLang('ja');
    expect(card.querySelector('button')!.textContent).toContain('Skins に再接続');
    panel.show(folders.slice(0, 1), reconnect);
    expect(card.getAttribute('aria-label')).toBe('Skins に再接続');
    panel.show([], reconnect);
    expect(card.hidden).toBe(true);
  } finally {
    dock.remove();
    setPlayerLang('en');
  }
});
