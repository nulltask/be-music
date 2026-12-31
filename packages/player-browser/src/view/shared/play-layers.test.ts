import { expect, test, vi } from 'vite-plus/test';
import { SILENT_AUDIO } from '../../runtime/audio-analysis.ts';
import type { PlayFrame } from '../types.ts';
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

test('has the frame being drawn and the playfield it hands over, and no frame before the first draw', () => {
  class View extends PlayLayers {
    public draw(frame: PlayFrame): void {
      this.showFrame(frame);
    }
  }
  const play = {} as PlayfieldRuntime;
  const withGhost = {} as PlayfieldRuntime;
  const view = new View(play);
  expect(view.play).toBe(play);
  expect(() => view.playFrame).toThrow('frame');
  const frame = { playfield: withGhost } as PlayFrame;
  view.draw(frame);
  expect(view.playFrame).toBe(frame);
  expect(view.play).toBe(withGhost);
});
