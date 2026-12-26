import { resolveGaugeBorders, type GaugeBorder, type RulesetId } from '@be-music/player-engine/ruleset';

/** How a play's chart options changed its mode: a live play's prepared chart, or the play a replay recorded. */
export interface ModeChange {
  /** 7 TO 9 turned the 7-key chart into one for 9 keys. */
  readonly sevenToNineApplied?: boolean;
  /** A BATTLE copied the chart onto a second side. */
  readonly battleMode?: string;
}

/**
 * Every gauge of the mode a play runs in when its options changed that from the chart's (beatoraja's
 * `getOriginalMode`), for `resolveBeatorajaGaugeParts`; `undefined` in the chart's own mode. `source` is whose gauges
 * the play runs on, and `laneMode` a lane mode of the chart, on one side or both.
 */
export function changedModeGauges(
  { sevenToNineApplied, battleMode }: ModeChange,
  source: RulesetId,
  laneMode: string,
): readonly GaugeBorder[] | undefined {
  if (sevenToNineApplied === true) return resolveGaugeBorders(source, '9');
  return battleMode === undefined || battleMode === 'OFF' ? undefined : resolveGaugeBorders(source, laneMode);
}
