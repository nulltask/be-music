import { describe, expect, test } from 'vite-plus/test';
import { leavesPage, opensElsewhere } from './submit-target.ts';

describe('opensElsewhere', () => {
  test('leaves a submission to another window to the browser', () => {
    expect(opensElsewhere('_blank', '')).toBe(true);
    expect(opensElsewhere(null, '_blank')).toBe(true);
  });

  test('sends a submission to this page in place', () => {
    expect(opensElsewhere(null, '')).toBe(false);
    expect(opensElsewhere('_self', '_blank')).toBe(false);
    expect(opensElsewhere(null, '_self')).toBe(false);
  });
});

test('a button that sends the form as a GET opens another page outside htmx', () => {
  const button = (attributes: Record<string, string>) =>
    ({ getAttribute: (name: string) => attributes[name] ?? null }) as unknown as Element;
  expect(leavesPage(button({ formmethod: 'get' }), '')).toBe(true);
  expect(leavesPage(button({ formtarget: 'play' }), '')).toBe(true);
  expect(leavesPage(button({}), '')).toBe(false);
  expect(leavesPage(null, '')).toBe(false);
});
