import type { ReplayChart } from './format.ts';

/**
 * The time an input at `timeUs` is judged at: its own, or past an LR2 negative-BPM reversal R (#134) the mirrored
 * `2R - timeUs` (OpenLR2 `LR2f.cpp:12624,12931`), exactly as the engine judges it.
 */
export function resolveReplayJudgedAtUs(
  chart: Pick<ReplayChart, 'reversalTimeUs' | 'reversalActivationUs'>,
  timeUs: number,
): number {
  const activationUs = chart.reversalActivationUs ?? chart.reversalTimeUs;
  return activationUs !== undefined && timeUs > activationUs ? 2 * activationUs - timeUs : timeUs;
}
