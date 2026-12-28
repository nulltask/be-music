import { describe, expect, test } from 'vite-plus/test';
import { matchCarriedCharts, type ReleasedChart } from './carried-charts.ts';

const chart = (chartId: string, sourcePath: string, sha256: string): ReleasedChart => ({ chartId, sourcePath, sha256 });
const matched = (charts: ReleasedChart[], earlier: ReleasedChart[]) =>
  Object.fromEntries(matchCarriedCharts(charts, earlier));

describe('matchCarriedCharts', () => {
  test('a chart keeps the ID of the one at its path, or else of the one with its bytes', () => {
    const earlier = [chart('A', 'a.bms', '1'), chart('B', 'b.bms', '2'), chart('C', 'c.bms', '3')];
    expect(
      matched([chart('x', 'a.bms', '9'), chart('y', 'moved.bms', '2'), chart('z', 'new.bms', '8')], earlier),
    ).toEqual({ x: 'A', y: 'B' });
  });

  test('every path is matched before any bytes', () => {
    // A copy of the earlier file, sorted first, does not take the ID of the chart that kept its path.
    expect(matched([chart('copy', '0.bms', '1'), chart('kept', 'a.bms', '7')], [chart('A', 'a.bms', '1')])).toEqual({
      kept: 'A',
    });
  });

  test("the latest Release's match comes first, and each ID is given once", () => {
    const earlier = [chart('NEW', 'a.bms', '2'), chart('OLD', 'a.bms', '1'), chart('NEW', 'b.bms', '1')];
    expect(matched([chart('x', 'a.bms', '1'), chart('y', 'b.bms', '5')], earlier)).toEqual({ x: 'NEW' });
  });

  test('charts with the same bytes take the earlier IDs in their own order', () => {
    const earlier = [chart('A', 'a.bms', '1'), chart('B', 'b.bms', '1'), chart('C', 'c.bms', '1')];
    expect(matched([chart('x', 'x.bms', '1'), chart('y', 'b.bms', '1'), chart('z', 'z.bms', '1')], earlier)).toEqual({
      x: 'A',
      y: 'B',
      z: 'C',
    });
  });
});
