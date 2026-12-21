import { expect, test } from 'vite-plus/test';
import { describeChartUnavailability } from './chart-availability.ts';

test('says why a chart cannot be played, in the player’s language', () => {
  expect(describeChartUnavailability({ availability: 'unavailable', unavailableReason: 'taken-down' })).toBe(
    'Its release was taken down',
  );
  expect(describeChartUnavailability({ availability: 'unavailable' }, 'ja')).toBe(
    'プレイしたときのフォルダが開かれていません',
  );
  expect(describeChartUnavailability({ availability: 'unavailable', unavailableReason: 'offline' }, 'ja')).toContain(
    'インターネット接続',
  );
  expect(describeChartUnavailability({ availability: 'unsupported' }, 'ja')).toBe('このプレイヤーでは遊べない譜面です');
});

test('says nothing of a chart that can be played, or is still to be found', () => {
  for (const availability of [undefined, 'online', 'trial', 'candidates', 'looking', 'unresolved'] as const) {
    expect(describeChartUnavailability({ availability, unavailableReason: 'unreachable' })).toBeUndefined();
  }
});
