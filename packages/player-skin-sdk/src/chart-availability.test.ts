import { expect, test } from 'vite-plus/test';
import {
  CHART_AVAILABILITY_LABELS,
  describeChartAvailability,
  describeChartUnavailability,
} from './chart-availability.ts';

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

test('says a chart tried is online, as one of the library’s is', () => {
  expect(CHART_AVAILABILITY_LABELS.trial).toBe(CHART_AVAILABILITY_LABELS.online);
  for (const availability of ['online', 'trial'] as const) {
    expect(describeChartAvailability({ availability })).toBe('Online');
    expect(describeChartAvailability({ availability }, 'ja')).toBe('オンライン');
  }
});

test('says how a chart stands, or why it cannot be played', () => {
  expect(describeChartAvailability({})).toBeUndefined();
  expect(describeChartAvailability({ availability: 'candidates' })).toBe('Choose a version');
  expect(describeChartAvailability({ availability: 'looking' }, 'ja')).toBe('検索中');
  expect(describeChartAvailability({ availability: 'unresolved' })).toBe('Chart not found');
  expect(describeChartAvailability({ availability: 'unavailable', unavailableReason: 'taken-down' })).toBe(
    'Its release was taken down',
  );
  expect(describeChartAvailability({ availability: 'unsupported' })).toBe('This player cannot play this chart');
});
