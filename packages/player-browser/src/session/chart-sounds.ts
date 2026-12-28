import { layerChartSystemSound, type SystemSound } from '@be-music/player-scene-model';

/**
 * Plays a screen's sound where a chart may bring its own (KaleidBeat's `#SONGSOUNDMODE`): with `mix`, the theme's at
 * once and the chart's once read; otherwise the chart's in place of the theme's, or the theme's when the chart's file
 * cannot be read. A sound read after the screen left (`live` false) does not play.
 */
export function playChartLayeredSound(
  play: (sound: SystemSound) => void,
  theme: SystemSound | undefined,
  chart: Promise<SystemSound | undefined> | undefined,
  mix: boolean,
  live: () => boolean,
): void {
  if (chart === undefined) {
    if (theme !== undefined) play(theme);
    return;
  }
  if (mix && theme !== undefined) play(theme);
  void chart.then((loaded) => {
    if (!live()) return;
    for (const sound of layerChartSystemSound(mix ? undefined : theme, loaded, false)) play(sound);
  });
}
