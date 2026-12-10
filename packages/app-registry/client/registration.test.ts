import { describe, expect, test } from 'vite-plus/test';
import { isRegistrationAction } from './registration.ts';

describe('isRegistrationAction', () => {
  test("matches only a draft's registration form", () => {
    expect(isRegistrationAction('/drafts/0190a0b0-0000-7000-8000-000000000000/settings')).toBe(true);
    expect(isRegistrationAction('/drafts/0190a0b0-0000-7000-8000-000000000000/rights')).toBe(false);
    expect(isRegistrationAction('/drafts/0190a0b0-0000-7000-8000-000000000000/settings/extra')).toBe(false);
    expect(isRegistrationAction('/drafts/new/settings')).toBe(false);
  });
});
