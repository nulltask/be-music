import { describe, expect, it } from 'vite-plus/test';
import { audioOutputBufferLatencyHint } from './play-audio-graph.ts';

describe('audioOutputBufferLatencyHint', () => {
  it('asks for an interactive buffer by default and the smallest one with a small buffer', () => {
    expect(audioOutputBufferLatencyHint(undefined)).toBe('interactive');
    expect(audioOutputBufferLatencyHint('standard')).toBe('interactive');
    expect(audioOutputBufferLatencyHint('small')).toBe(0);
  });
});
