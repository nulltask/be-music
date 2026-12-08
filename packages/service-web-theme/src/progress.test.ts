import { expect, test } from 'vite-plus/test';
import { resolveProgress } from './progress-model.ts';
import { progressTemplate } from './progress-template.ts';
import { renderHTML } from './server.ts';

test('the bar fills by the share done, held within the track', () => {
  expect(resolveProgress({ value: 3, max: 8 })).toEqual({ value: 3, max: 8, width: '37.5%' });
  expect(resolveProgress({ value: 1, max: 3 })).toEqual({ value: 1, max: 3, width: '33.33%' });
  expect(resolveProgress({ value: 9, max: 4 })).toEqual({ value: 4, max: 4, width: '100%' });
  expect(resolveProgress({ value: -1, max: 4 })).toEqual({ value: 0, max: 4, width: '0%' });
});

test('a bar with nothing to count, or numbers that are not numbers, is empty', () => {
  expect(resolveProgress({ value: 0, max: 0 })).toEqual({ value: 0, max: 0, width: '0%' });
  expect(resolveProgress({ value: 5, max: -1 })).toEqual({ value: 0, max: 0, width: '0%' });
  expect(resolveProgress({ value: Number.NaN, max: 4 })).toEqual({ value: 0, max: 4, width: '0%' });
  expect(resolveProgress({ value: 2, max: Number.POSITIVE_INFINITY })).toEqual({ value: 0, max: 0, width: '0%' });
});

test('the bar is Basecoat markup that assistive technology reads as a progress bar', () => {
  const bar = renderHTML(progressTemplate({ value: 3, max: 8, label: 'Reading <files>', className: 'mt-2' }));
  expect(bar).toContain('class="progress mt-2"');
  expect(bar).toContain('role="progressbar"');
  expect(bar).toContain('aria-label="Reading &lt;files&gt;"');
  expect(bar).toMatch(/aria-valuemin="0"[^>]* aria-valuemax="8"[^>]* aria-valuenow="3"/);
  expect(bar).toContain('<span style="width:37.5%"></span>');
  expect(bar).not.toContain('<progress');
  expect(renderHTML(progressTemplate({ value: 0, max: 1 }))).not.toContain('aria-label');
});
