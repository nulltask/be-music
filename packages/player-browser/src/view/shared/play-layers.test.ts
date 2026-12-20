import { expect, test, vi } from 'vite-plus/test';
import { SILENT_AUDIO } from '../../runtime/audio-analysis.ts';
import { PlayLayers } from './play-layers.ts';
import type { PlayfieldRuntime } from './playfield/context.ts';

test('analyses the audio only when the frame reads it, once per frame', () => {
  const layers = new PlayLayers({} as PlayfieldRuntime);
  const sample = vi.fn(() => SILENT_AUDIO);
  expect(layers.audioFrame).toBeUndefined();

  // A frame nothing reads the audio in costs no analysis.
  layers.audioSource = () => sample();
  layers.audioSource = () => sample();
  expect(sample).not.toHaveBeenCalled();

  expect(layers.audioFrame).toBe(SILENT_AUDIO);
  expect(layers.audioFrame).toBe(SILENT_AUDIO);
  expect(sample).toHaveBeenCalledTimes(1);

  // The next frame samples again.
  layers.audioSource = () => sample();
  expect(layers.audioFrame).toBeDefined();
  expect(sample).toHaveBeenCalledTimes(2);

  layers.audioSource = undefined;
  expect(layers.audioFrame).toBeUndefined();
});
