import { expect, test } from 'vite-plus/test';
import { updateDiscoveryShortcuts } from './select-start.ts';

test('shows only shortcuts with a Registry folder and removes them when discovery is disabled', () => {
  const visible = new Set<string>();
  const classes = {
    toggle(name: string, show = false) {
      if (show) visible.add(name);
      else visible.delete(name);
      return show;
    },
  };
  updateDiscoveryShortcuts(classes, { newest: { charts: [], loading: true }, packages: { packages: [] } });
  expect([...visible]).toEqual(['has-newest']);
  updateDiscoveryShortcuts(classes, {
    newest: { charts: [] },
    packages: { packages: [{ label: 'First', charts: [], moreId: 'first' }] },
  });
  expect([...visible]).toEqual(['has-packages']);
  updateDiscoveryShortcuts(classes, undefined);
  expect(visible.size).toBe(0);
});
