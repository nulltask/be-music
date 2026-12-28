import { describe, expect, test } from 'vite-plus/test';
import { addableRegistryChart, libraryAddOffer, type RegistryChartAddDeps } from './registry-chart-add.ts';
import { registryChartRowId } from './registry-catalog-charts.ts';

const ISSUER = 'https://registry.example';
const RELEASE = '018bcfe5-6800-7000-8000-000000000001';
const CHART = '018bcfe5-6800-7000-8000-000000000002';
const rowId = registryChartRowId(ISSUER, RELEASE, CHART);

const deps = (overrides: Partial<RegistryChartAddDeps> = {}): RegistryChartAddDeps => ({
  inLibrary: () => false,
  triedChartOf: () => undefined,
  registryOrigin: ISSUER,
  ...overrides,
});

describe('addableRegistryChart', () => {
  test('offers a catalog row the library does not hold', () => {
    expect(addableRegistryChart({ id: rowId, chartPath: 'x' }, deps())).toEqual({
      issuer: ISSUER,
      releaseId: RELEASE,
      chartId: CHART,
    });
    expect(addableRegistryChart({ id: rowId, chartPath: 'x' }, deps({ inLibrary: (id) => id === rowId }))).toBe(
      undefined,
    );
  });

  test('offers a chart of a release only tried, by its path', () => {
    const ref = { issuer: ISSUER, releaseId: RELEASE, chartId: CHART };
    const tried = deps({ triedChartOf: (path) => (path === 'Registry/R/a.bms' ? ref : undefined) });
    expect(addableRegistryChart({ id: 'local-1', chartPath: 'Registry/R/a.bms' }, tried)).toEqual(ref);
    expect(addableRegistryChart({ id: 'local-2', chartPath: 'Songs/a.bms' }, tried)).toBeUndefined();
  });

  test("offers nothing from another Registry, which this player's account cannot subscribe to", () => {
    expect(addableRegistryChart({ id: rowId, chartPath: 'x' }, deps({ registryOrigin: 'https://other.example' }))).toBe(
      undefined,
    );
  });
});

describe('libraryAddOffer', () => {
  const library = (ids: string[]) => ({
    collection: { charts: ids.map((id) => ({ id })) },
    registryRoutes: { triedChartOf: () => undefined },
  });

  test('offers a Registry chart outside the library, with its title', () => {
    const chart = { id: rowId, chartPath: 'x', title: 'Song' };
    expect(libraryAddOffer(chart, library([]), ISSUER)).toEqual({
      ref: { issuer: ISSUER, releaseId: RELEASE, chartId: CHART },
      title: 'Song',
    });
    expect(libraryAddOffer(chart, library([rowId]), ISSUER)).toBeUndefined();
    expect(libraryAddOffer(chart, library([]), undefined)).toBeUndefined();
  });
});
