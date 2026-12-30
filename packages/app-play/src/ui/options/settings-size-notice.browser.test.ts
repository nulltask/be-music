import '../../styles.css';
import { html, nothing, render } from 'lit';
import { expect, test, vi } from 'vite-plus/test';
import { optionSettingsSync } from '../../option-settings-sync.ts';
import { playerLang, setPlayerLang } from '../../player-copy.ts';
import { settingsSizeNotice } from './source-sync-status.ts';

test('shows that the settings are too large for the server, in the player’s language, until they fit', () => {
  const original = playerLang();
  const root = document.createElement('div');
  document.body.append(root);
  let report: ((pending: boolean) => void) | undefined;
  vi.spyOn(optionSettingsSync, 'onSourceSyncChange').mockImplementation((listener) => {
    report = listener;
    return () => {};
  });
  const tooLarge = vi.spyOn(optionSettingsSync, 'tooLarge', 'get').mockReturnValue(false);
  try {
    setPlayerLang('en');
    render(html`${settingsSizeNotice()}`, root);
    expect(root.querySelector('[role=alert]')).toBeNull();
    tooLarge.mockReturnValue(true);
    report!(false);
    expect(root.querySelector('[role=alert]')?.textContent).toContain('too large');
    setPlayerLang('ja');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('大きすぎて');
    tooLarge.mockReturnValue(false);
    report!(false);
    expect(root.querySelector('[role=alert]')).toBeNull();
  } finally {
    render(nothing, root);
    root.remove();
    setPlayerLang(original);
    vi.restoreAllMocks();
  }
});
