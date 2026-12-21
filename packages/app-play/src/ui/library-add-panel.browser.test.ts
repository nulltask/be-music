import { expect, test, vi } from 'vite-plus/test';
import { setPlayerLang } from '../player-copy.ts';
import { RegistryCatalogCharts } from '../services/registry-catalog-charts.ts';
import { RegistryExplore } from '../services/registry-offer.ts';
import { createLibraryAddPanel } from './library-add-panel.ts';

test('hiding and restoring a release never subscribes to the chart', () => {
  const issuer = 'https://test.example';
  const dock = document.createElement('div');
  dock.id = 'auxiliary-panels';
  document.body.append(dock);
  const add = vi.fn();
  const panel = createLibraryAddPanel(add);
  const explore = new RegistryExplore(new RegistryCatalogCharts(vi.fn()), vi.fn(), { origin: () => issuer });
  const offer = { id: 'one', title: 'One', ref: { issuer, releaseId: 'a', chartId: 'c' }, explore };
  try {
    setPlayerLang('en');
    panel.show(offer);
    const button = dock.querySelectorAll('button')[1]!;
    expect(button.textContent).toContain('Not interested');
    button.click();
    expect(explore.isHidden('one')).toBe(true);
    expect(button.textContent).toContain('Show in new releases');
    explore.restoreAll();
    expect(button.textContent).toContain('Not interested');
    setPlayerLang('ja');
    expect(button.textContent).toContain('興味なし');
    button.click();
    expect(button.textContent).toContain('新着に戻す');
    button.click();
    expect(explore.isHidden('one')).toBe(false);
    expect(add).not.toHaveBeenCalled();
  } finally {
    panel.show();
    dock.remove();
    localStorage.removeItem(`be-music.discovery:${issuer}`);
    setPlayerLang('en');
  }
});
