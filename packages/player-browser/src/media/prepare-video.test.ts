import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { canStreamBGAVideo, openBGAVideoStream } from './bga-stream/stream.ts';
import { prepareVideoStream } from './textures.ts';

vi.mock('./bga-stream/stream.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./bga-stream/stream.ts')>()),
  canStreamBGAVideo: vi.fn(() => true),
  openBGAVideoStream: vi.fn(),
}));

/** A `<video>` that plays nothing: it fails as soon as it is given a file. */
class UnplayableVideo extends EventTarget {
  public readyState = 0;
  public readonly error = { code: 4, message: 'no decoder' };
  public set src(_url: string) {
    queueMicrotask(() => this.dispatchEvent(new Event('error')));
  }
  public pause(): void {}
  public load(): void {}
  public removeAttribute(): void {}
}

const createElement = vi.fn(() => new UnplayableVideo());

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('document', { createElement });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test('opens the stream a later load of the same bytes takes, trying the video as it is once', async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  await prepareVideoStream('decide.avi', bytes);
  await prepareVideoStream('decide.avi', bytes);
  expect(createElement).toHaveBeenCalledOnce();
  const calls = vi.mocked(openBGAVideoStream).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[0]![0]).toBe(calls[1]![0]);
  expect(calls[0]!.slice(1)).toEqual(calls[1]!.slice(1));
});

test('does nothing where the host cannot stream a transcode', async () => {
  vi.mocked(canStreamBGAVideo).mockReturnValueOnce(false);
  await prepareVideoStream('decide.avi', new Uint8Array([1]));
  expect(createElement).not.toHaveBeenCalled();
  expect(openBGAVideoStream).not.toHaveBeenCalled();
});
