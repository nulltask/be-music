/** The colour a key is drawn in: the turntable, or one of the seven keys' two rows. */
export type ChartLane = 'scratch' | 'white' | 'black';

/** One line of BMS source: the sounds of one key in one measure, at equal steps. */
export interface ChartLine {
  /** What comes before the data, as written (`#00111:`). */
  label: string;
  lane: ChartLane;
  /** Two characters each; `00` is a rest. */
  objects: string[];
}

/** The 1P channels of a 7-key chart (docs/bms-spec.md). */
const LANES: Readonly<Record<string, ChartLane>> = {
  '16': 'scratch',
  '11': 'white',
  '12': 'black',
  '13': 'white',
  '14': 'black',
  '15': 'white',
  '18': 'black',
  '19': 'white',
};

export const REST = '00';

/** Read the 7-key note lines of `source` in their written order. Other lines are left out. */
export function readChartLines(source: string): ChartLine[] {
  const lines: ChartLine[] = [];
  for (const line of source.split('\n')) {
    const match = /^(#\d{3}(\d{2}):)((?:[0-9A-Z]{2})+)$/i.exec(line.trim());
    const lane = match === null ? undefined : LANES[match[2]!];
    if (match === null || lane === undefined) continue;
    lines.push({ label: match[1]!, lane, objects: match[3]!.match(/../g)! });
  }
  return lines;
}

/** One measure of a 7-key chart, written for the introduction page. */
export const INTRODUCTION_CHART = `
#00116:01000000000000000100000002000000
#00111:1A00000000000000000000003A000000
#00112:001B00000000000000002C0000004A00
#00113:00001C0000000000000000003B000000
#00114:0000001D00000000002B000000004B00
#00115:000000001E0000002A0000003C000000
#00118:00000000001F00000000002D00004C00
#00119:0000000000001G0000002E000000004D
`;
