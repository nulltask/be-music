import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { protectUpload } from './upload-guard.ts';

describe('protectUpload', () => {
  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
  });
  afterEach(() => vi.unstubAllGlobals());

  const canLeave = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

  test('asks again after a cancelled navigation and allows the completion reload', async () => {
    expect(canLeave()).toBe(true);
    const upload = protectUpload(async () => {
      expect(canLeave()).toBe(false);
      await Promise.resolve();
      expect(canLeave()).toBe(false);
      return 'done';
    });
    await expect(upload).resolves.toBe('done');
    expect(canLeave()).toBe(true);
  });

  test('keeps other work protected when one transfer fails, and releases on abort', async () => {
    await expect(
      protectUpload(async () => {
        await expect(
          protectUpload(async () => {
            throw new Error('failed');
          }),
        ).rejects.toThrow('failed');
        expect(canLeave()).toBe(false);
        throw new DOMException('paused', 'AbortError');
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(canLeave()).toBe(true);
  });
});
