import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { audioOutputBufferLatencyHint, closePlayAudioGraph, keepContextRunning } from './play-audio-graph.ts';

describe('audioOutputBufferLatencyHint', () => {
  it('asks for an interactive buffer by default and the smallest one with a small buffer', () => {
    expect(audioOutputBufferLatencyHint(undefined)).toBe('interactive');
    expect(audioOutputBufferLatencyHint('standard')).toBe('interactive');
    expect(audioOutputBufferLatencyHint('small')).toBe(0);
  });
});

/** A context that starts only while `activated`, as a browser's autoplay policy has it. */
class FakeContext extends EventTarget {
  state: AudioContextState = 'suspended';
  activated = false;
  readonly resume = vi.fn(async () => {
    if (this.activated) this.enter('running');
    else throw new DOMException('refused', 'NotAllowedError');
  });
  readonly close = vi.fn(async () => this.enter('closed'));
  enter(state: FakeContext['state']): void {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
  get context(): AudioContext {
    return this as unknown as AudioContext;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('keepContextRunning', () => {
  it.each(['pointerup', 'touchend', 'keydown', 'click'])('starts a refused context at the next %s', (type) => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const fake = new FakeContext();
    keepContextRunning(fake.context);
    expect(fake.resume).toHaveBeenCalledTimes(1);
    expect(fake.state).toBe('suspended');

    fake.activated = true;
    page.dispatchEvent(new Event(type));
    expect(fake.state).toBe('running');
    // A context that runs is left alone.
    page.dispatchEvent(new Event(type));
    expect(fake.resume).toHaveBeenCalledTimes(2);
  });

  it('leaves the context of a paused play alone', () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const fake = new FakeContext();
    let paused = true;
    keepContextRunning(fake.context, () => paused);
    fake.activated = true;
    page.dispatchEvent(new Event('click'));
    expect(fake.state).toBe('suspended');
    paused = false;
    page.dispatchEvent(new Event('click'));
    expect(fake.state).toBe('running');
  });

  it.each(['suspended', 'interrupted'] as const)('runs a context again that the browser left %s', (state) => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const fake = new FakeContext();
    fake.activated = true;
    keepContextRunning(fake.context);
    expect(fake.state).toBe('running');
    // At once where the browser lets it.
    fake.enter(state);
    expect(fake.state).toBe('running');
    // Else once the page is back, or at the visitor's next activation, and as often as it stops.
    for (const type of ['visibilitychange', 'pageshow', 'focus', 'touchend', 'keydown']) {
      fake.activated = false;
      fake.enter(state);
      expect(fake.state).toBe(state);
      fake.activated = true;
      page.dispatchEvent(new Event(type));
      expect(fake.state).toBe('running');
    }
  });

  it('leaves a context alone that the paused play suspended after it ran', () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const fake = new FakeContext();
    fake.activated = true;
    let paused = false;
    keepContextRunning(fake.context, () => paused);
    paused = true;
    fake.enter('suspended');
    for (const type of ['visibilitychange', 'focus', 'keydown', 'click']) page.dispatchEvent(new Event(type));
    expect(fake.state).toBe('suspended');
    // Interrupted while it is paused, it waits for the play to go on too.
    fake.enter('interrupted');
    page.dispatchEvent(new Event('click'));
    expect(fake.state).toBe('interrupted');
    paused = false;
    page.dispatchEvent(new Event('click'));
    expect(fake.state).toBe('running');
  });

  it('listens no longer once the context is closed', () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const fake = new FakeContext();
    fake.activated = true;
    keepContextRunning(fake.context);
    fake.enter('closed');
    page.dispatchEvent(new Event('click'));
    fake.enter('suspended');
    expect(fake.resume).toHaveBeenCalledTimes(1);
  });
});

describe('closePlayAudioGraph', () => {
  it('closes the context at once when the bus has nothing to end', () => {
    const fake = new FakeContext();
    const dispose = vi.fn(() => undefined);
    closePlayAudioGraph({ audioContext: fake.context, audioBus: { dispose } });
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(fake.state).toBe('closed');
  });

  it('closes the context after the bus has ended', async () => {
    const fake = new FakeContext();
    fake.enter('running');
    let end!: () => void;
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    closePlayAudioGraph({ audioContext: fake.context, audioBus: { dispose: () => ended } });
    await Promise.resolve();
    expect(fake.close).not.toHaveBeenCalled();
    end();
    await vi.waitFor(() => expect(fake.state).toBe('closed'));
    expect(fake.resume).not.toHaveBeenCalled();
  });

  it('lets the context of a paused play render so that the bus can end, and does not wait for ever', async () => {
    vi.useFakeTimers();
    const fake = new FakeContext();
    closePlayAudioGraph({ audioContext: fake.context, audioBus: { dispose: () => new Promise<void>(() => {}) } });
    expect(fake.resume).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(499);
    expect(fake.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.close).toHaveBeenCalledTimes(1);
  });
});
