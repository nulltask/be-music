import { expect, test } from 'vite-plus/test';
import { html, renderHTML } from '@be-music/service-web-theme/server';
import { formatBytes, formatDate, formatRecent, withValue } from './format.ts';

test('formatBytes picks bytes, KiB or MiB', () => {
  expect([formatBytes(512), formatBytes(2048), formatBytes(3 * 1024 * 1024)]).toEqual(['512 B', '2.0 KiB', '3.0 MiB']);
});

test('formatDate writes UTC for the server and asks the browser for the viewer’s zone', () => {
  const english = renderHTML(formatDate('2026-10-13T20:00:00.000Z', 'en'));
  expect(english).toContain('precision="datetime"');
  expect(english).toContain('locale="en-GB"');
  expect(english).toContain('>13 Oct 2026, 20:00 UTC</time>');
  const japanese = renderHTML(formatDate('2026-10-13T20:00:00.000Z', 'ja', true));
  expect(japanese).toContain('precision="date"');
  expect(japanese).toContain('locale="ja-JP"');
  expect(japanese).toContain('>2026/10/13 UTC</time>');
});

test('formatRecent asks the browser for a relative time within a week, and writes the UTC date without script', () => {
  const english = renderHTML(formatRecent('2026-10-13T20:00:00.000Z', 'en'));
  expect(english).toContain('precision="recent"');
  expect(english).toContain('locale="en-GB"');
  expect(english).toContain('utc="13 Oct 2026 UTC"');
  expect(english).toContain('>13 Oct 2026</time>');
  expect(renderHTML(formatRecent('2026-10-13T20:00:00.000Z', 'ja'))).toContain('>2026/10/13</time>');
});

test('withValue puts a template where a message takes its string', () => {
  const output = renderHTML(withValue((at) => `Runs again at ${at}.`, html`<b>noon</b>`));
  expect(output).toBe('Runs again at <b>noon</b>.');
  expect(renderHTML(withValue((at) => `${at} に取り下げました。`, html`<b>今日</b>`))).toBe(
    '<b>今日</b> に取り下げました。',
  );
});
