/**
 * The text of a stored replay or course replay without the chart's path on the player's disk (`play.native.chartPath`),
 * which names their folders. Older players recorded and sent it, and what they sent is stored as it was. A replay that
 * holds it now is refused, as one with any other field its reader does not know (docs/adr/0075-replay-unknown-fields.md).
 */
export function withoutChartPath(replayText: string): string {
  if (!replayText.includes('"chartPath"')) return replayText;
  return JSON.stringify(
    JSON.parse(replayText, (key, value: unknown) => (key === 'chartPath' ? undefined : value)) as unknown,
  );
}
