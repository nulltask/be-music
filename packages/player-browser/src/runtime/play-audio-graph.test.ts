import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { audioOutputBufferLatencyHint, closePlayAudioGraph, startContextOnActivation } from './play-audio-graph.ts';

describe('audioOutputBufferLatencyHint', () => {
  it('asks for an interactive buffer by default and the smallest one with a small buffer', () => {
    expect(audioOutputBufferLatencyHint(undefined)).toBe('interactive');
    expect(audioOutputBufferLatencyHint('standard')).toBe('interactive');
    expect(audioOutputBufferLatencyHint('small')).toBe(0);
  });
});

/** A context that starts only while `activated`, as a browser's autoplay policy has it. */
class FakeContext extends EventTarget {
  state: 'suspended' | 'running' | 'closed' = 'suspended';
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

describe('startContextOnActivation', () => {
  it.each(['pointerup', 'touchend', 'keydown', 'click'])('starts a refused context at the next %s', (type) => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const fake = new FakeContext();
    startContextOnActivation(fake.context);
    expect(fake.resume).toHaveBeenCalledTimes(1);
    expect(fake.state).toBe('suspended');

    fake.activated = true;
    page.dispatchEvent(new Event(type));
    expect(fake.state).toBe('running');
    // Once it has run, whether it runs is up to the play's pause.
    fake.enter('suspended');
    page.dispatchEvent(new Event(type));
    expect(fake.resume).toHaveBeenCalledTimes(2);
  });

  it('leaves the context of a paused play alone', () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const fake = new FakeContext();
    let paused = true;
    startContextOnActivation(fake.context, () => paused);
    fake.activated = true;
    page.dispatchEvent(new Event('click'));
    expect(fake.state).toBe('suspended');
    paused = false;
    page.dispatchEvent(new Event('click'));
    expect(fake.state).toBe('running');
  });

  it('listens no longer once the context is closed', () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const fake = new FakeContext();
    startContextOnActivation(fake.context);
    fake.enter('closed');
    page.dispatchEvent(new Event('click'));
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
