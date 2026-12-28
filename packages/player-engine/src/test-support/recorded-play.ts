import type { BeMusicJSON } from '@be-music/chart-source';
import { manualPlay, LATE_TIMERS } from './virtual-player.ts';
import type { PlayerOptions, PlayerSummary } from '../core/engine.ts';
import type { BeMusicReplay, ReplayInputEvent, ReplayInputSource } from '../replay/format.ts';
import type { RulesetId } from '../ruleset/index.ts';

/**
 * Drive the engine from exact recorded input timestamps and capture its newly written replay. The host's timers run late
 * ({@link LATE_TIMERS}), so a play sees its inputs after their time, as a live one does.
 */
interface ReplayRun {
  summary: PlayerSummary;
  replay: BeMusicReplay;
}

/**
 * A table naming every source id `inputs` use, for inputs written without one: each id a controller button of its own,
 * so a scratch hold it starts plays the lenient single-source rule, and the replay recorded from it names the same
 * sources.
 */
export function defaultInputSources(inputs: readonly ReplayInputEvent[]): ReplayInputSource[] {
  return [...new Set(inputs.map((input) => input.source))]
    .sort((left, right) => left - right)
    .map((id) => ({ id, kind: 'button', device: 'controller', label: `test-${id}` }));
}

export async function runRecordedPlay(
  json: BeMusicJSON,
  inputs: readonly ReplayInputEvent[],
  ruleset: RulesetId,
  extra: PlayerOptions = {},
): Promise<ReplayRun> {
  let replay: BeMusicReplay | undefined;
  const summary = await manualPlay(
    json,
    {
      // The play's log goes to stdout unless a test reads it.
      writeOutput: () => undefined,
      ...extra,
      speed: 16,
      leadInMs: 0,
      audio: false,
      tui: false,
      judgeRuleset: ruleset,
      replayInputs: inputs,
      replayInputSources: extra.replayInputSources ?? defaultInputSources(inputs),
      recordReplay: extra.recordReplay ?? {},
      onReplayRecorded: (recorded) => {
        replay = recorded;
      },
    },
    LATE_TIMERS,
  );
  return { summary, replay: replay! };
}
