import { normalizeChannel, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { isPMSChartPath } from './play-variant.ts';

/** The second digit of the BME-type channels of keys 6 to 9, and of the PMS-STD channels on the other side. */
const PMS_STD_DIGITS: Readonly<Record<string, string>> = { '8': '2', '9': '3', '6': '4', '7': '5' };
/** Visible, invisible, `#LNTYPE` and mine channels of 1P, and the same of 2P. */
const SECOND_SIDE: Readonly<Record<string, string>> = { '1': '2', '3': '4', '5': '6', D: 'E' };
const PMS_STD_CHANNEL = /^[246E][2-5]$/;

/** Whether an object is on `22`-`25` or their invisible, long-note or mine channels. */
export function isPMSStdOnlyChannel(channel: string): boolean {
  return PMS_STD_CHANNEL.test(normalizeChannel(channel));
}

/** The PMS-STD channel of keys 6 to 9 for a BME-type one (`16`-`19`), or `undefined` for any other channel. */
export function pmsStdChannelOf(channel: string): string | undefined {
  const normalized = normalizeChannel(channel);
  const side = SECOND_SIDE[normalized[0]!];
  const digit = PMS_STD_DIGITS[normalized[1]!];
  return side === undefined || digit === undefined ? undefined : side + digit;
}

/**
 * A `.pms` chart in the PMS-STD layout (`22`-`25`) with its objects on `16`-`19` moved to the keys they are in the
 * BME-type layout, as LR2 plays them: `18`, `19`, `16` and `17` are keys 6 to 9, which PMS-STD has on `22`-`25`. Kept
 * apart, they would be lanes beyond the nine keys. A chart that uses one layout only comes back as it is, and so does a
 * 9 KEY chart without `.pms`, which LR2 does not play as one. The input keeps the authored channels.
 */
export function unifyPMSLanes(chart: BeMusicJSON, chartPath: string | undefined): BeMusicJSON {
  if (chart.sourceFormat === 'bmson' || !isPMSChartPath(chartPath)) return chart;
  if (!chart.events.some((event) => isPMSStdOnlyChannel(event.channel))) return chart;
  const move = (source: readonly BeMusicEvent[]): BeMusicEvent[] =>
    source.map((event) => {
      const channel = pmsStdChannelOf(event.channel);
      return channel === undefined ? event : { ...event, channel };
    });
  const controlFlow = chart.bms.controlFlow.map((entry) =>
    entry.kind === 'object'
      ? { ...entry, channel: pmsStdChannelOf(entry.channel) ?? entry.channel, events: move(entry.events) }
      : entry,
  );
  return { ...chart, events: move(chart.events), bms: { ...chart.bms, controlFlow } };
}
