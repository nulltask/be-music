import { describe, expect, test, vi } from 'vite-plus/test';
import { insertRegistrationForm, isRegistrationAction } from './registration.ts';

describe('isRegistrationAction', () => {
  test("matches only a draft's registration form", () => {
    expect(isRegistrationAction('/drafts/0190a0b0-0000-7000-8000-000000000000/settings')).toBe(true);
    expect(isRegistrationAction('/drafts/0190a0b0-0000-7000-8000-000000000000/rights')).toBe(false);
    expect(isRegistrationAction('/drafts/0190a0b0-0000-7000-8000-000000000000/settings/extra')).toBe(false);
    expect(isRegistrationAction('/drafts/new/settings')).toBe(false);
  });
});

test.each([
  { uploading: true, insertions: 1 },
  { uploading: false, insertions: 0 },
])('inserts the registration form only while uploading ($uploading)', async ({ uploading, insertions }) => {
  let respond!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => {
    respond = resolve;
  });
  const section = {};
  const parseFromString = vi.fn(() => ({ querySelector: () => section }));
  const after = vi.fn();
  vi.stubGlobal('document', { querySelector: () => null });
  vi.stubGlobal('fetch', () => response);
  vi.stubGlobal(
    'DOMParser',
    class {
      parseFromString = parseFromString;
    },
  );
  let running = true;
  try {
    const insertion = insertRegistrationForm({ after } as unknown as Element, 'draft-id', () => running);
    running = uploading;
    respond(new Response('<section id="settings"></section>'));
    await insertion;
    expect(parseFromString).toHaveBeenCalledTimes(insertions);
    expect(after).toHaveBeenCalledTimes(insertions);
  } finally {
    vi.unstubAllGlobals();
  }
});
