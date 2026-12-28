import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { RATE_LIMITED_WAIT_MS, sendWithinLimit } from './rate-limit-wait.ts';

const refusal = (code: string) => Object.assign(new Error(code), { code });

describe('sendWithinLimit', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  test('sends again once the per-minute limit lets it', async () => {
    const send = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(refusal('rate-limited'))
      .mockRejectedValueOnce(refusal('rate-limited'))
      .mockResolvedValue('started');
    const sent = sendWithinLimit(send, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(RATE_LIMITED_WAIT_MS);
    expect(send).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RATE_LIMITED_WAIT_MS);
    await expect(sent).resolves.toBe('started');
  });

  test('gives up after the limit has refused it for longer than its window', async () => {
    const send = vi.fn(() => Promise.reject(refusal('rate-limited')));
    const sent = expect(sendWithinLimit(send, new AbortController().signal)).rejects.toThrow('rate-limited');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(send.mock.calls.length).toBeGreaterThan(4);
    await vi.runAllTimersAsync();
    await sent;
  });

  test.each([refusal('draft-quota'), new TypeError('Failed to fetch')])('does not repeat %s', async (error) => {
    const send = vi.fn(() => Promise.reject(error));
    await expect(sendWithinLimit(send, new AbortController().signal)).rejects.toBe(error);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('stops waiting when the upload is paused', async () => {
    const controller = new AbortController();
    const send = vi.fn(() => Promise.reject(refusal('rate-limited')));
    const sent = expect(sendWithinLimit(send, controller.signal)).rejects.toThrow('rate-limited');
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    await sent;
    expect(send).toHaveBeenCalledTimes(1);
  });
});
