import type { ReplayPlaybackOptions } from '@be-music/player-engine/replay';
import { optionDefault } from './option-defaults.ts';

const DEFAULT_REPLAY_VIEW: Readonly<ReplayPlaybackOptions> = {
  tempo: optionDefault('replayViewTempo'),
  hiSpeed: optionDefault('replayViewHiSpeed'),
  covers: optionDefault('replayViewCovers'),
  lift: optionDefault('replayViewLift'),
};

/**
 * The Options dialog's "Replay / ghost" settings: which of what a replay recorded the player seeing (tempo, hi-speed,
 * SUDDEN+ / HIDDEN+, LIFT) a replay or ghost reproduces, the rest staying the viewer's own. All on by default;
 * read once per play, at its start.
 */

const KEYS = ['tempo', 'hiSpeed', 'covers', 'lift'] as const satisfies readonly (keyof ReplayPlaybackOptions)[];

/** Stored settings, each toggle checked on its own; on (the default) for anything missing or unreadable. */
export function parseStoredReplayView(raw: string | null | undefined): ReplayPlaybackOptions {
  let stored: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw === null || raw === undefined ? undefined : JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) stored = parsed as Record<string, unknown>;
  } catch {
    // Unreadable: the defaults.
  }
  const settings = { ...DEFAULT_REPLAY_VIEW };
  for (const key of KEYS) {
    if (typeof stored[key] === 'boolean') settings[key] = stored[key];
  }
  return settings;
}
