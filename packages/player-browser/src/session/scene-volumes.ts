import type { SceneVolumeChannel, SceneVolumes, SetVolumeIntent } from '../view/types.ts';

/**
 * The player's volume settings, which the host keeps: every screen's frames carry them, and a skin's sliders set one.
 */
export interface SceneVolumeSettings {
  read(): SceneVolumes;
  set(channel: SceneVolumeChannel, value: number): void;
}

/** Sets the volume a view asked for, held within 0 to 1; nothing without settings, or when it has the value already. */
export function setSceneVolume(
  settings: SceneVolumeSettings | undefined,
  { channel, value }: Pick<SetVolumeIntent, 'channel' | 'value'>,
): void {
  if (settings === undefined || !Number.isFinite(value)) return;
  const volume = Math.min(1, Math.max(0, value));
  if (settings.read()[channel] !== volume) settings.set(channel, volume);
}
