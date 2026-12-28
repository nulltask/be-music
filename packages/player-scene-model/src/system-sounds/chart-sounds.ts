import type { BMSExtensions } from '@be-music/chart-source';

/**
 * The sounds a chart brings for the screens around its play (KaleidBeat's `#DECIDEFILE`, `#PLAYSTOPFILE`,
 * `#RESULTFILE`, `#RESULTCLEARFILE`, `#RESULTFAILFILE` and `#RESULTFIRSTFILE`, or their bmson `info` fields), each
 * as `T`: a path relative to the chart as written, or the sound once read.
 */
export interface ChartSystemSounds<T> {
  /** In place of the theme's decide jingle (`decideBGM`). */
  readonly decide?: T;
  /** In place of the theme's sound of a play that fails (`playStop`). */
  readonly playStop?: T;
  /** The result sound whatever the outcome. */
  readonly result?: T;
  /** The result sound on a clear. */
  readonly clear?: T;
  /** The result sound on a fail. */
  readonly fail?: T;
  /** The result sound on the first play of the chart. */
  readonly first?: T;
  /**
   * `#SONGSOUNDMODE MIX`: the chart's sound plays with the theme's. Otherwise (`EXCLUSIVE`, the default) it plays in
   * place of the theme's.
   */
  readonly mix: boolean;
}

type ChartSoundSlot = Exclude<keyof ChartSystemSounds<unknown>, 'mix'>;

const HEADER_SLOTS: ReadonlyArray<readonly [ChartSoundSlot, keyof BMSExtensions]> = [
  ['decide', 'decideFile'],
  ['playStop', 'playStopFile'],
  ['result', 'resultFile'],
  ['clear', 'resultClearFile'],
  ['fail', 'resultFailFile'],
  ['first', 'resultFirstFile'],
];

/** Whether a chart brings any of these sounds. */
export function hasChartSystemSounds(sounds: ChartSystemSounds<unknown>): boolean {
  return HEADER_SLOTS.some(([slot]) => sounds[slot] !== undefined);
}

/**
 * The sound paths a chart's headers name (`json.bms`, where the bmson parser puts its `info` fields too), and how they
 * play with the theme's. An empty path names none.
 */
export function resolveChartSystemSoundPaths(
  bms: Partial<Pick<BMSExtensions, (typeof HEADER_SLOTS)[number][1] | 'songSoundMode'>> | undefined,
): ChartSystemSounds<string> {
  const sounds: { -readonly [S in ChartSoundSlot]?: string } & { mix: boolean } = {
    mix: bms?.songSoundMode?.trim().toUpperCase() === 'MIX',
  };
  for (const [slot, key] of HEADER_SLOTS) {
    const value = bms?.[key];
    if (typeof value === 'string' && value.trim().length > 0) sounds[slot] = value.trim();
  }
  return sounds;
}

/**
 * The chart's result sound for a play: the first-play one on the chart's first play, else the clear or the fail one
 * by the verdict, else the generic one. The manual does not order them; this order, from the most specific case to the
 * least, is Be-Music's.
 */
export function resolveChartResultSound<T>(
  sounds: ChartSystemSounds<T>,
  cleared: boolean,
  firstPlay: boolean,
): T | undefined {
  if (firstPlay && sounds.first !== undefined) return sounds.first;
  return (cleared ? sounds.clear : sounds.fail) ?? sounds.result;
}

/** Whether the chart's `slot` sound plays in place of the theme's: the chart names one, and not under MIX. */
export function replacesThemeSystemSound(sounds: ChartSystemSounds<unknown>, slot: ChartSoundSlot): boolean {
  return sounds[slot] !== undefined && !sounds.mix;
}

/**
 * The sounds to play where a theme plays `theme` and the chart brings `chart`: the chart's alone in place of the
 * theme's, both with `mix`, and the theme's when the chart brings none.
 */
export function layerChartSystemSound<T>(theme: T | undefined, chart: T | undefined, mix: boolean): T[] {
  if (chart === undefined) return theme === undefined ? [] : [theme];
  return mix && theme !== undefined ? [theme, chart] : [chart];
}
