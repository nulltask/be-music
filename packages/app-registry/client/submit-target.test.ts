import { describe, expect, test } from 'vite-plus/test';
import { opensElsewhere } from './submit-target.ts';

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
