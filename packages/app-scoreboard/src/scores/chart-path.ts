/**
 * The text of a replay or a course replay without the chart's path on the player's disk (`play.native.chartPath`), which
 * names their folders. Players before this rule recorded and sent it, so it is left out both of a replay to store and of
 * a stored one to serve. No other field of a replay has that name.
 */
export function withoutChartPath(replayText: string): string {
  if (!replayText.includes('"chartPath"')) return replayText;
  return JSON.stringify(
    JSON.parse(replayText, (key, value: unknown) => (key === 'chartPath' ? undefined : value)) as unknown,
  );
}
