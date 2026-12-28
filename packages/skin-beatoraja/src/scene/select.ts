import {
  DIFFICULTY_FILTER_CYCLE,
  resolveCourseView,
  type ChartRanking,
  type BrowseListOptions,
  type DifficultyFilter,
  type CourseView,
  type FolderLampCounts,
  type KeysFilter,
  type LibraryCourse,
  type LibraryEntry,
  type PlayOptions,
  type ReplayAutoSaveRule,
  scoreTargetLabel,
} from '@be-music/player-scene-model';
import { BEATORAJA_BUTTON, BEATORAJA_OP, BEATORAJA_TEXT } from '../runtime-ids.ts';
import { resolveBeatorajaChartOps } from './chart-ops.ts';
import { beatorajaMissingCourseStages, resolveBeatorajaCourseBarOps, resolveBeatorajaCourseText } from './course.ts';
import type { BeatorajaChartFacts, BeatorajaWallClock } from './inputs.ts';
import { BEATORAJA_HIDDEN_INDEX } from './option-index.ts';
import { beatorajaSelectRankingOps } from './ranking.ts';
import { beatorajaReplayAutoSaveIndex, resolveBeatorajaSelectReplayOps } from './replay-slots.ts';
import { beatorajaKeysFilterIndex, beatorajaSortIndex } from './list-buttons.ts';
import { resolveBeatorajaScreenOps, type BeatorajaScreenOpInput } from './screen-ops.ts';
import { resolveBeatorajaScreenText, type BeatorajaScreenTextInput } from './screen-text.ts';
import type { BeatorajaPlayConfigOptions, BeatorajaScreenNumberInput } from './screen-numbers.ts';
import { resolveBeatorajaSelectRecordOps, type BeatorajaSelectRecord } from './select-record.ts';
import { joinBeatorajaText, resolveBeatorajaChartText, type BeatorajaChartTextInput } from './chart-text.ts';

const KEYS_FILTER_BY_VARIANT: Readonly<Record<string, KeysFilter>> = {
  '5': 'KEYS_5',
  '7': 'KEYS_7',
  '9': 'KEYS_9',
  '10': 'KEYS_10',
  '14': 'KEYS_14',
  '24': 'KEYS_24',
  '48': 'KEYS_48',
};

/**
 * A play variant's place on beatoraja's MODE button (`'5'` 1, `'7'` 2, `'10'` 3, `'14'` 4, `'9'` 5, `'24'` 6, `'48'`
 * 7): the filter that lists a chart of that variant. 0 (ALL) for an unknown variant.
 */
export function beatorajaKeyModeIndex(playVariant: string | undefined): number {
  const filter = playVariant !== undefined ? KEYS_FILTER_BY_VARIANT[playVariant] : undefined;
  return filter !== undefined ? beatorajaKeysFilterIndex(filter) : 0;
}

/**
 * The LNMODE button's index (0 LN, 1 CN, 2 HCN) for a chart's `#LNMODE`, which counts from 1 (1 LN, 2 CN, 3 HCN).
 * Charts without the directive, or with a value outside 1..3, read as LN.
 */
export function beatorajaLNModeIndex(lnMode: number | undefined): 0 | 1 | 2 {
  if (lnMode === 2) return 1;
  if (lnMode === 3) return 2;
  return 0;
}

/**
 * What the select screen's skin reads: the bar under the cursor (with its chart's facts when it is a chart bar), where
 * the list is and how it is shaped, the options the screen keeps, the focused bar's record, and the clock.
 */
export interface BeatorajaSelectInput
  extends BeatorajaScreenNumberInput, BeatorajaScreenOpInput, Omit<BeatorajaScreenTextInput, 'result'> {
  readonly focused?: LibraryEntry;
  /** The facts of the focused chart; read only on a chart bar. */
  readonly chart?: BeatorajaChartFacts;
  /** The label of the folder the list is in; empty at the root. */
  readonly folderLabel: string;
  /** The search text as typed. */
  readonly searchText: string;
  readonly list: Pick<BrowseListOptions, 'keysFilter' | 'sort'> & { readonly difficultyFilter?: DifficultyFilter };
  /** The player's LN MODE (0 LN, 1 CN, 2 HCN), which the LNMODE button steps; the focused chart's `#LNMODE` when absent. */
  readonly lnMode?: 0 | 1 | 2;
  /** The player's options, whose list options {@link list} stands in for. */
  readonly options?: Partial<PlayOptions>;
  /** The player's name (text 2). */
  readonly playerName?: string;
  /** The rule each replay slot is saved by after a play (images 321-324). */
  readonly replayAutoSave?: readonly ReplayAutoSaveRule[];
  /** The skin config's judge timing offset (ms). */
  readonly judgeTiming: number;
  /** The play options the hi-speed and note display time numbers show (10, 310-313). */
  readonly playConfig?: BeatorajaPlayConfigOptions;
  /** Whether a play shows its BGA; neither BGA op is lit when absent. */
  readonly bga?: boolean;
  /** The cursor's place in the list, which the list slider and graph (1) follow. */
  readonly position?: { readonly index: number; readonly count: number };
  /** The focused chart's or course's best record; absent for a bar never played. */
  readonly record?: BeatorajaSelectRecord;
  /** The local date and time of the record's last play (244-249). */
  readonly lastPlayed?: BeatorajaWallClock;
  /** The hashes of the focused chart's file, when the host knows them (1030 / 1031). */
  readonly hashes?: { readonly md5?: string; readonly sha256?: string };
  /** The internet ranking of the focused chart with the rival's best on it; offline when absent. */
  readonly ranking?: ChartRanking;
  /** The focused folder's charts by the best lamp on them (`countFolderLamps`). */
  readonly folderLamps?: FolderLampCounts;
  /** The focused folder's charts by the rank of their best score (`countBeatorajaFolderRanks`). */
  readonly folderRanks?: readonly number[];
  /** Whether the focused chart's music and the chart itself are favourites (images 89 / 90). */
  readonly favorites?: { readonly music: boolean; readonly chart: boolean };
  /** The focused bar's best clear lamp, as its op (`beatorajaClearLampOp`); NO PLAY when absent. */
  readonly lampOp?: number;
  /** Which of the focused chart's or course's replay slots hold a replay; none when absent. */
  readonly replaySlots?: readonly boolean[];
  /** The replay slot REPLAY plays (0-3), or −1 for none. */
  readonly selectedReplaySlot?: number;
}

/**
 * The ops the select screen lights on any bar and on none: every screen's ({@link resolveBeatorajaScreenOps}), how the
 * reading of the ranking stands and whether there is a rival to compare with ({@link beatorajaSelectRankingOps}).
 * beatoraja's rival is picked for the whole list; Be-Music's is the one with a score on the focused chart.
 */
export function resolveBeatorajaSelectScreenOps(input: BeatorajaSelectInput): number[] {
  const { ranking } = input;
  return [
    ...resolveBeatorajaScreenOps({ ...input, online: ranking !== undefined && ranking.state !== 'offline' }),
    ...beatorajaSelectRankingOps(ranking),
  ];
}

/**
 * The ops the select screen lights for the bar under the cursor, none without one. With a bar: `BGA_ON` or `BGA_OFF`,
 * `FOLDERBAR` on a folder bar, the course bar ops on a course bar ({@link resolveBeatorajaCourseBarOps}), and on a
 * chart bar `SONGBAR`, `PLAYABLEBAR`, the chart's ({@link resolveBeatorajaChartOps}) and its clear lamp. A chart or
 * course bar also lights its record's rank ops ({@link resolveBeatorajaSelectRecordOps}) and its replay slot ops
 * ({@link resolveBeatorajaSelectReplayOps}). The play's own ops (`LOADED`, `REPLAY_OFF`) are the play screen's alone.
 */
export function resolveBeatorajaSelectBarOps(input: BeatorajaSelectInput): number[] {
  const entry = input.focused;
  if (entry === undefined) return [];
  const ops: number[] = [];
  if (input.bga !== undefined) ops.push(input.bga ? BEATORAJA_OP.BGA_ON : BEATORAJA_OP.BGA_OFF);
  switch (entry.kind) {
    case 'folder':
      ops.push(BEATORAJA_OP.FOLDERBAR);
      break;
    case 'course':
      ops.push(...resolveBeatorajaCourseBarOps(entry.course, input.lampOp));
      ops.push(...resolveBeatorajaSelectRecordOps(input));
      ops.push(...resolveBeatorajaSelectReplayOps(input.replaySlots ?? [], input.selectedReplaySlot ?? -1));
      break;
    case 'chart': {
      ops.push(BEATORAJA_OP.SONGBAR, BEATORAJA_OP.PLAYABLEBAR);
      const chart = input.chart;
      if (chart !== undefined) ops.push(...resolveBeatorajaChartOps(chart));
      ops.push(input.lampOp ?? BEATORAJA_OP.CLEAR_LAMP_NOPLAY);
      ops.push(...resolveBeatorajaSelectRecordOps(input));
      ops.push(...resolveBeatorajaSelectReplayOps(input.replaySlots ?? [], input.selectedReplaySlot ?? -1));
      break;
    }
  }
  return ops;
}

const COURSE_VIEWS = new WeakMap<LibraryCourse, { view: CourseView; missing: ReadonlySet<number> }>();

function courseView(course: LibraryCourse): { view: CourseView; missing: ReadonlySet<number> } {
  let cached = COURSE_VIEWS.get(course);
  if (cached === undefined) {
    cached = { view: resolveCourseView(course), missing: beatorajaMissingCourseStages(course) };
    COURSE_VIEWS.set(course, cached);
  }
  return cached;
}

/** What the song's and the screen's texts read of an input, made once for all the texts of a frame. */
interface SelectTextSources {
  readonly song: BeatorajaChartTextInput;
  readonly screen: BeatorajaScreenTextInput;
}

const TEXT_SOURCES = new WeakMap<BeatorajaSelectInput, SelectTextSources>();

function textSources(input: BeatorajaSelectInput): SelectTextSources {
  let sources = TEXT_SOURCES.get(input);
  if (sources === undefined) {
    const chart = input.focused?.kind === 'chart' ? input.focused.chart : undefined;
    sources = {
      song: {
        title: chart?.title,
        subtitle: chart?.subtitle,
        genre: chart?.genre,
        artist: chart?.artist,
        subartist: chart !== undefined ? input.chart?.subartist : undefined,
        ...(chart !== undefined ? input.hashes : {}),
      },
      screen: {
        skin: input.skin,
        host: input.host,
        judgeRuleset: input.judgeRuleset,
        options: { ...input.options, ...input.list },
      },
    };
    TEXT_SOURCES.set(input, sources);
  }
  return sources;
}

/**
 * The select screen's text for the bar under the cursor. A course bar names its stages on 150-159, marking the ones the
 * library lacks. The title and full title read a folder bar's label and a course bar's title (`StringPropertyFactory`);
 * the other song texts read empty off a chart bar. The folder text is the chart's folder, else the folder the list is
 * in; the search word is the search text; the difficulty-table texts read empty; the player's name (2) is theirs, the
 * rival's (1) the one's with a score on the chart and the target's (3) the option's. The filters and the sort (60-62)
 * are the list's own, and the rest every screen's ({@link resolveBeatorajaScreenText}).
 */
export function resolveBeatorajaSelectText(id: number, input: BeatorajaSelectInput): string | undefined {
  const entry = input.focused;
  if (entry?.kind === 'course') {
    const { view, missing } = courseView(entry.course);
    const courseText = resolveBeatorajaCourseText(id, view, { missingStages: missing });
    if (courseText !== undefined) return courseText;
  }
  const chartEntry = entry?.kind === 'chart' ? entry.chart : undefined;
  const barTitle =
    entry?.kind === 'folder' ? entry.folder.label : entry?.kind === 'course' ? entry.course.definition.name : undefined;
  switch (id) {
    case BEATORAJA_TEXT.TITLE:
      return barTitle ?? chartEntry?.title ?? '';
    case BEATORAJA_TEXT.FULLTITLE:
      return barTitle ?? joinBeatorajaText(chartEntry?.title, chartEntry?.subtitle);
    case BEATORAJA_TEXT.SEARCHWORD:
      return input.searchText;
    case BEATORAJA_TEXT.PLAYER:
      return input.playerName ?? '';
    case BEATORAJA_TEXT.RIVAL:
      return input.ranking?.rival?.name ?? '';
    case BEATORAJA_TEXT.TARGET: {
      const { scoreTarget, scoreTargetRate } = input.options ?? {};
      return scoreTarget !== undefined ? scoreTargetLabel(scoreTarget, scoreTargetRate) : '';
    }
    case BEATORAJA_TEXT.DIRECTORY:
      return chartEntry?.directoryLabel ?? input.folderLabel;
  }
  const { song, screen } = textSources(input);
  return resolveBeatorajaChartText(id, song) ?? resolveBeatorajaScreenText(id, screen);
}

/**
 * The image an image set with a `ref` picks on the select screen: the MODE button's filter (11), the SORT button's sort
 * (12), the difficulty filter (10), the replay slots' auto-save rules (321-324), the player's LN MODE (308, else the
 * focused chart's `#LNMODE`) and the favourite marks (89 the music, 90 the chart; hidden off a chart bar). 0 (the first
 * image) for any other ref.
 */
export function resolveBeatorajaSelectRefValue(ref: number, input: BeatorajaSelectInput): number {
  switch (ref) {
    case BEATORAJA_BUTTON.MODE:
      return beatorajaKeysFilterIndex(input.list.keysFilter);
    case BEATORAJA_BUTTON.SORT:
      return beatorajaSortIndex(input.list.sort);
    case BEATORAJA_BUTTON.DIFFICULTY_FILTER:
      return Math.max(0, DIFFICULTY_FILTER_CYCLE.indexOf(input.list.difficultyFilter ?? 'ALL'));
    case BEATORAJA_BUTTON.LNMODE:
      return input.lnMode ?? beatorajaLNModeIndex(input.focused?.kind === 'chart' ? input.chart?.lnMode : undefined);
    case BEATORAJA_BUTTON.FAVORITTE_SONG:
      return input.favorites !== undefined ? Number(input.favorites.music) : BEATORAJA_HIDDEN_INDEX;
    case BEATORAJA_BUTTON.FAVORITTE_CHART:
      return input.favorites !== undefined ? Number(input.favorites.chart) : BEATORAJA_HIDDEN_INDEX;
    default:
      return beatorajaReplayAutoSaveIndex(ref, input.replayAutoSave) ?? 0;
  }
}
