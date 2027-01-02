import '../../styles.css';
import { nothing, render } from 'lit';
import { expect, test, vi } from 'vite-plus/test';
import { bemuseServerList } from '../../bemuse-server.ts';
import { optionSettingsSync } from '../../option-settings-sync.ts';
import { playerLang, setPlayerLang } from '../../player-copy.ts';
import { mountBemuseServerManager } from './bemuse-servers.ts';

test.each(['en', 'ja'] as const)(
  'keeps long server labels beside their actions and preserves focus during sync (%s)',
  (lang) => {
    const original = playerLang();
    const root = document.createElement('div');
    root.className = 'options-body';
    root.style.width = '295px';
    document.body.append(root);
    const stop = vi.fn();
    let report: ((pending: boolean) => void) | undefined;
    vi.spyOn(optionSettingsSync, 'onSourceSyncChange').mockImplementation((listener) => {
      report = listener;
      return stop;
    });
    try {
      setPlayerLang(lang);
      const longLabel = 'example.org/' + 'long-path'.repeat(5);
      vi.spyOn(bemuseServerList, 'current').mockReturnValue([`https://${longLabel}/index.json`]);
      const saveSettings = vi.fn();
      mountBemuseServerManager(root, {
        library: { loadBemuseServers: vi.fn() },
        saveSettings,
        setStatus: vi.fn(),
      });
      const row = root.querySelector('li')!;
      const label = row.querySelector('span')!;
      expect(label.textContent).toBe(longLabel);
      const action = row.querySelector('button')!;
      const toggle = row.querySelector<HTMLInputElement>('input[type=checkbox]')!;
      expect(toggle.checked).toBe(false);
      expect(toggle.getAttribute('aria-label')).toContain(label.title);
      toggle.click();
      expect(saveSettings).toHaveBeenCalledWith({ url: label.title, folderOnly: true });
      toggle.click();
      expect(saveSettings).toHaveBeenLastCalledWith({ url: label.title, folderOnly: false });
      const input = root.querySelector<HTMLInputElement>('input[type=url]')!;
      input.focus();
      report!(true);
      expect(root.querySelector('[role=status]')?.textContent).toContain(lang === 'ja' ? '同期' : 'sync');
      expect(action.getBoundingClientRect().left).toBeGreaterThanOrEqual(label.getBoundingClientRect().right);
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
      report!(false);
      expect(root.querySelector('[role=status]')).toBeNull();
      expect(document.activeElement).toBe(input);
    } finally {
      render(nothing, root);
      root.remove();
      setPlayerLang(original);
      vi.restoreAllMocks();
    }
    expect(stop).toHaveBeenCalledOnce();
  },
);
