import {
  CLASSIC_HI_SPEED_STEPS,
  DEFAULT_PLAY_OPTIONS,
  HISPEED_MAX,
  HISPEED_MIN,
  HISPEED_STEP,
  browseEntryCount,
  canStartCourse,
  describeBestRecord,
  describeChartScoreboard,
  formatGaugeLabel,
  formatPlayVariantLabel,
  type BeMusicChartBestRecord,
  type BeMusicFolderLamps,
  type BeMusicSelectActions,
  type BeMusicSelectFrame,
  type BestRecordSummary,
  type ChartScoreboardSummary,
  type LibraryEntry,
} from '@be-music/player-skin-sdk';

/** What the select screens of the built-in Pixi skins say and allow, apart from how each of them draws it. */

/**
 * What the list shows, as its header names it: search results, the folders of the root or of a folder of folders, or
 * the charts (or courses) of a folder.
 */
export function listScope(
  searchQuery: string | undefined,
  folderLabel: string | undefined,
  entries: readonly LibraryEntry[],
): 'SEARCH RESULTS' | 'CHARTS' | 'FOLDERS' {
  if (searchQuery) return 'SEARCH RESULTS';
  if (!folderLabel) return 'FOLDERS';
  return entries.length > 0 && entries.every((entry) => entry.kind === 'folder') ? 'FOLDERS' : 'CHARTS';
}

/**
 * Whether PLAY and AUTO can start something from the bar under the cursor: a chart or a course. A folder, or no bar at
 * all, starts nothing, so the buttons are drawn faint and take no click, as PRACTICE is without a chart; so does a
 * chart that is gone or not supported. One the server could not be reached for stays enabled, to try again. A course
 * whose stages are missing stays enabled: starting it says why it cannot run.
 */
export function canStartFocusedEntry(focused: {
  readonly chart?: { readonly availability?: string; readonly unavailableReason?: string };
  readonly course?: unknown;
}): boolean {
  const { chart, course } = focused;
  if (chart === undefined) return course !== undefined;
  if (chart.availability === 'unavailable') return chart.unavailableReason === 'unreachable';
  return chart.availability !== 'unsupported';
}

/**
 * Whether a bar is drawn faint in the list: a folder being read, a course with a stage missing, a difficulty table's
 * chart not found, and a chart out of reach or not supported.
 */
export function isFaintEntry(entry: LibraryEntry): boolean {
  if (entry.kind === 'folder') return entry.folder.disabled === true;
  if (entry.kind === 'course') return !canStartCourse(entry.course);
  const { availability } = entry.chart;
  return (
    availability === 'unresolved' ||
    availability === 'looking' ||
    availability === 'unavailable' ||
    availability === 'unsupported'
  );
}

/** The folder under the cursor as the info card shows it: its name, its size, and the player's lamps in it. */
export interface FocusedFolder {
  title: string;
  detail: string;
  lamps: BeMusicFolderLamps | undefined;
}

/** The focused folder, or `undefined` on a chart or a course, and on a bar that only says something. */
export function focusedFolder(
  frame: Pick<BeMusicSelectFrame, 'entries' | 'selectedIndex' | 'lang' | 'folderLamps'>,
): FocusedFolder | undefined {
  const entry = frame.entries[frame.selectedIndex];
  if (entry?.kind !== 'folder' || entry.folder.kind === 'loading' || entry.folder.kind === 'section') return undefined;
  return {
    title: entry.folder.label,
    detail: browseEntryCount(entry, frame.lang) ?? '',
    lamps: frame.folderLamps?.(entry.folder),
  };
}

type RecordFrame = Pick<BeMusicSelectFrame, 'chartBestRecord' | 'courseBestRecord'>;

/** The player's best record on a bar's chart or course, when the host keeps one. */
export function entryBestRecord(frame: RecordFrame, entry: LibraryEntry): BeMusicChartBestRecord | undefined {
  if (entry.kind === 'chart') return frame.chartBestRecord(entry.chart);
  if (entry.kind === 'course') return frame.courseBestRecord?.(entry.course);
  return undefined;
}

/** The best record on the focused chart (with its rate and DJ Rank) or course, as the info card shows it. */
export function focusedBestRecord(
  frame: RecordFrame & Pick<BeMusicSelectFrame, 'focusedChart' | 'focusedCourse'>,
): BestRecordSummary | undefined {
  if (frame.focusedChart !== undefined) {
    return describeBestRecord(frame.chartBestRecord(frame.focusedChart), frame.focusedChart.totalNotes);
  }
  return frame.focusedCourse !== undefined
    ? describeBestRecord(frame.courseBestRecord?.(frame.focusedCourse))
    : undefined;
}

/** What the Scoreboard knows of the chart under the cursor, in words for the card. */
export function focusedScoreboard(
  frame: Pick<BeMusicSelectFrame, 'chartScoreboard' | 'chartBestRecord' | 'focusedChart' | 'lang'>,
): ChartScoreboardSummary | undefined {
  const chart = frame.focusedChart;
  if (chart === undefined) return undefined;
  return describeChartScoreboard(frame.chartScoreboard?.(chart), frame.chartBestRecord(chart), frame.lang);
}

/** One play option the select screen changes in place. */
export interface QuickPlayOption {
  readonly label: string;
  readonly value: string;
  /** Moves to the next (1) or the previous (-1) choice; absent while another option rules this one. */
  readonly step?: (direction: -1 | 1) => void;
  /** Back to the default. */
  readonly reset?: () => void;
}

const DOUBLE_MODES = new Set(['10 KEYS', '14 KEYS', '24d KEYS']);

/** The play options along the select screen's foot: six, and two more for the 2P side on a double play chart. */
export function resolveQuickPlayOptions(
  frame: Pick<BeMusicSelectFrame, 'playOptions' | 'actions' | 'focusedChart'>,
): QuickPlayOption[] {
  const { playOptions: options, actions, focusedChart } = frame;
  const double = focusedChart !== undefined && DOUBLE_MODES.has(formatPlayVariantLabel(focusedChart));
  const coverMode = options.hiddenSudden1P;
  const sudden = options.laneCover && (coverMode === 'SUDDEN' || coverMode === 'HID+SUD');
  const hidden = coverMode === 'HIDDEN' || coverMode === 'HID+SUD';
  const measured = options.floatingHiSpeed || options.normalHiSpeedLevel > 0;
  const cycle = (key: Parameters<BeMusicSelectActions['cyclePlayOption']>[0]) => ({
    step: (direction: -1 | 1) => actions.cyclePlayOption(key, direction),
    reset: () => actions.setPlayOption(key, DEFAULT_PLAY_OPTIONS[key]),
  });
  const stepHiSpeed = (direction: -1 | 1): void => {
    if (options.floatingHiSpeed) {
      actions.setPlayOption('hiSpeed', stepNumber(options.hiSpeed, direction * 0.5, 0.5, 10));
    } else if (options.normalHiSpeedLevel > 0) {
      actions.setPlayOption('normalHiSpeedLevel', stepNumber(options.normalHiSpeedLevel, direction, 1, 20));
    } else if (options.classicHiSpeed) {
      const steps = CLASSIC_HI_SPEED_STEPS;
      const index = steps.indexOf(options.hiSpeed);
      const next =
        index < 0 ? (direction === 1 ? 0 : steps.length - 1) : (index + direction + steps.length) % steps.length;
      actions.setPlayOption('hiSpeed', steps[next]!);
    } else {
      actions.setPlayOption('hiSpeed', stepNumber(options.hiSpeed, direction * HISPEED_STEP, HISPEED_MIN, HISPEED_MAX));
    }
  };
  const setSudden = (enabled: boolean): void => {
    if (enabled && !options.laneCover) actions.setPlayOption('laneCover', true);
    actions.setPlayOption('hiddenSudden1P', enabled ? (hidden ? 'HID+SUD' : 'SUDDEN') : hidden ? 'HIDDEN' : 'OFF');
  };
  const items: QuickPlayOption[] = [
    {
      label: double ? 'NOTES 1P' : 'NOTES',
      value: options.random1P === 'OFF' ? 'NORMAL' : options.random1P,
      ...cycle('random1P'),
    },
    { label: 'GAUGE', value: formatGaugeLabel(options.gauge1P) ?? '', ...cycle('gauge1P') },
    {
      label: 'HS-FIX',
      value: options.hsFix,
      ...(measured || options.classicHiSpeed ? {} : cycle('hsFix')),
    },
    {
      label: options.floatingHiSpeed ? 'FLOATING HS' : 'HI-SPEED',
      value:
        options.normalHiSpeedLevel > 0 && !options.floatingHiSpeed
          ? `LV ${options.normalHiSpeedLevel}`
          : String(options.hiSpeed),
      step: stepHiSpeed,
      reset: () => {
        if (options.normalHiSpeedLevel > 0 && !options.floatingHiSpeed)
          actions.setPlayOption('normalHiSpeedLevel', DEFAULT_PLAY_OPTIONS.normalHiSpeedLevel);
        actions.setPlayOption('hiSpeed', DEFAULT_PLAY_OPTIONS.hiSpeed);
      },
    },
    { label: 'SUDDEN+', value: sudden ? 'ON' : 'OFF', step: () => setSudden(!sudden), reset: () => setSudden(false) },
    {
      label: 'COVER HEIGHT',
      value: `${Math.round(options.shutter * 100)}%`,
      step: (direction) => actions.setPlayOption('shutter', stepNumber(options.shutter, direction * 0.05, 0.05, 0.95)),
      reset: () => actions.setPlayOption('shutter', DEFAULT_PLAY_OPTIONS.shutter),
    },
  ];
  if (double)
    items.push(
      {
        label: 'NOTES 2P',
        value: options.random2P === 'OFF' ? 'NORMAL' : options.random2P,
        ...cycle('random2P'),
      },
      { label: 'DP FLIP', value: options.dpFlip ? 'ON' : 'OFF', ...cycle('dpFlip') },
    );
  return items;
}

/** `value` moved by `step` within [`min`, `max`]; a step past an end comes round to the other. */
export function stepNumber(value: number, step: number, min: number, max: number): number {
  if (step > 0 && value >= max) return min;
  if (step < 0 && value <= min) return max;
  return Math.min(max, Math.max(min, value + step));
}
