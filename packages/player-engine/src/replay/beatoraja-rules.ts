import type { BeatorajaRules } from '../ruleset/beatoraja-rules.ts';
import type { ReplayPlay } from './format.ts';

/** The beatoraja release a replay was played by: those of 0.8.9 when it names none, as it is from before replays did. */
export function resolveReplayBeatorajaRules(play: Pick<ReplayPlay, 'beatorajaRules'>): BeatorajaRules {
  return play.beatorajaRules ?? '0.8.9';
}
