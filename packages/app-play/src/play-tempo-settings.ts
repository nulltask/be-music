import { optionDefault } from './option-defaults.ts';
import { clamp } from '@be-music/shared-utils/core';
/**
 * The Options dialog's play tempo settings: the tempo slider (-50 % .. +50 %), how a tempo change sounds (also for NONSTOP
 * FIT stages) and the keep-pitch stretcher. Remembered in `localStorage` and read once per play, at its start; with the
 * pitch following the tempo, the slider also changes the running play's tempo ({@link allowsLiveTempo}).
 */

/** The slider's range, in percent off the chart's own tempo. */
export const TEMPO_PERCENT_MIN = -50;
export const TEMPO_PERCENT_MAX = 50;

export interface PlayTempoSettings {
  /** Apply the stored tempo percentage; disabling preserves it for later. */
  tempoEnabled: boolean;
  /** The play tempo in percent off the chart's own: 0 plays it as written, -20 at 80 %. */
  tempoPercent: number;
  /**
   * How a tempo change sounds, for the song tempo and a NONSTOP FIT stage alike: `'pitch'` (the default, as LR2) plays
   * the sound faster or slower so the pitch moves too; `'keep-pitch'` stretches the sound and keeps its pitch.
   */
  tempoPitchMode: 'pitch' | 'keep-pitch';
  /** The time stretcher keep pitch uses: WSOLA (the default) or Signalsmith Stretch. */
  tempoStretchAlgorithm: 'signalsmith' | 'wsola';
}

/**
 * The tempo a PRACTICE play runs at, apart from the one every other play does, as beatoraja keeps its practice FREQUENCY:
 * a tempo set to practise a passage would else slow the next regular play, which then keeps no record. The stretcher is
 * {@link PlayTempoSettings}'s for both.
 */
export interface PracticeTempoSettings {
  /** As {@link PlayTempoSettings.tempoEnabled}. */
  practiceTempoEnabled: boolean;
  /** As {@link PlayTempoSettings.tempoPercent}. */
  practiceTempoPercent: number;
  /** As {@link PlayTempoSettings.tempoPitchMode}. */
  practiceTempoPitchMode: PlayTempoSettings['tempoPitchMode'];
}

/** The tempo settings a play reads: PRACTICE's own for a practice play, the Tempo folder's for any other. */
export function tempoSettingsFor(
  settings: Pick<PlayTempoSettings, 'tempoEnabled' | 'tempoPercent' | 'tempoPitchMode'> & PracticeTempoSettings,
  practice: boolean,
): Pick<PlayTempoSettings, 'tempoEnabled' | 'tempoPercent' | 'tempoPitchMode'> {
  return practice
    ? {
        tempoEnabled: settings.practiceTempoEnabled,
        tempoPercent: settings.practiceTempoPercent,
        tempoPitchMode: settings.practiceTempoPitchMode,
      }
    : {
        tempoEnabled: settings.tempoEnabled,
        tempoPercent: settings.tempoPercent,
        tempoPitchMode: settings.tempoPitchMode,
      };
}

export const DEFAULT_PLAY_TEMPO_SETTINGS: Readonly<PlayTempoSettings> = {
  tempoEnabled: optionDefault('tempoEnabled'),
  tempoPercent: optionDefault('tempoPercent'),
  tempoPitchMode: optionDefault('tempoPitchMode'),
  tempoStretchAlgorithm: optionDefault('tempoStretchAlgorithm'),
};

/** `value` as a whole percent within the slider's range; 0 when it is not a finite number. */
export function clampTempoPercent(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.round(clamp(value, TEMPO_PERCENT_MIN, TEMPO_PERCENT_MAX));
}

/** The play tempo multiplier (`tempo` / `speed`) of a slider percent: -20 → 0.8. */
export function tempoFromPercent(percent: number): number {
  return (100 + clampTempoPercent(percent)) / 100;
}

/** The slider percent of a play tempo multiplier: 0.8 → -20. */
export function tempoPercentFromTempo(tempo: number): number {
  return clampTempoPercent(Math.round((tempo - 1) * 100));
}

/**
 * Whether the tempo slider changes a running play's tempo live: only when the pitch follows the tempo (kept pitch
 * stretched the samples to the tempo they loaded at), for a play the player drives (not a replay, which follows its
 * log), at the slider's tempo (not a course stage the course turned the tempo off for).
 */
export function allowsLiveTempo(
  settings: Pick<PlayTempoSettings, 'tempoEnabled' | 'tempoPercent' | 'tempoPitchMode'>,
  play: { replay: boolean; tempo: number },
): boolean {
  return (
    settings.tempoEnabled &&
    settings.tempoPitchMode === 'pitch' &&
    !play.replay &&
    play.tempo === tempoFromPercent(settings.tempoPercent)
  );
}

/**
 * The slider that changes a running play's tempo live ({@link allowsLiveTempo}): the Tempo folder's (`play`), PRACTICE's
 * own (`practice`), or neither.
 */
export type LiveTempo = 'play' | 'practice' | false;

/** Which slider changes the tempo of `play` live. */
export function liveTempoOf(
  settings: Parameters<typeof tempoSettingsFor>[0],
  play: { replay: boolean; practice: boolean; tempo: number },
): LiveTempo {
  if (!allowsLiveTempo(tempoSettingsFor(settings, play.practice), play)) return false;
  return play.practice ? 'practice' : 'play';
}

/** The tempo for a status line (`tempo -20%`, `tempo +5%`), or `undefined` at the chart's own tempo. */
export function describeTempo(percent: number): string | undefined {
  const clamped = clampTempoPercent(percent);
  if (clamped === 0) return undefined;
  return `tempo ${clamped > 0 ? '+' : ''}${clamped}%`;
}

/**
 * The status line of a play starting: `Playing: <title>`, with the notes in parentheses (`Playing (beatoraja, tempo
 * -20%): <title>`).
 */
export function describePlayingStatus(
  title: string,
  options: { family?: string; tempoPercent?: number; replay?: boolean } = {},
): string {
  const notes = [options.family, describeTempo(options.tempoPercent ?? 0)].filter((note) => note !== undefined);
  return `${options.replay === true ? 'Replaying' : 'Playing'}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}: ${title}`;
}

/** Stored settings, each field checked on its own; the defaults for anything missing or unreadable. */
export function parseStoredPlayTempoSettings(raw: string | null | undefined): PlayTempoSettings {
  let stored: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw === null || raw === undefined ? undefined : JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) stored = parsed as Record<string, unknown>;
  } catch {
    // Unreadable: the defaults.
  }
  const defaults = DEFAULT_PLAY_TEMPO_SETTINGS;
  const { tempoEnabled, tempoPercent, tempoPitchMode, tempoStretchAlgorithm } = stored;
  return {
    tempoEnabled: typeof tempoEnabled === 'boolean' ? tempoEnabled : defaults.tempoEnabled,
    tempoPercent:
      typeof tempoPercent === 'number' && Number.isFinite(tempoPercent)
        ? clampTempoPercent(tempoPercent)
        : defaults.tempoPercent,
    tempoPitchMode:
      tempoPitchMode === 'keep-pitch' || tempoPitchMode === 'pitch' ? tempoPitchMode : defaults.tempoPitchMode,
    tempoStretchAlgorithm:
      tempoStretchAlgorithm === 'signalsmith' || tempoStretchAlgorithm === 'wsola'
        ? tempoStretchAlgorithm
        : defaults.tempoStretchAlgorithm,
  };
}
