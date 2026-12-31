// The player's best records, handed to the select skins through `resolveChartBestRecord` / `resolveCourseBestRecord`: the keys
// they are kept under — one record per chart (or course) and judge ruleset — and their persistence across reloads. The
// rules they are kept by — merging a play, what a play contributes, which plays count — are `@be-music/player-engine/records`.

import {
  chartProgramCopiesChart,
  courseStageKeepsRecord,
  playKeepsRecord,
  type BestRecord,
  type RecordEarlyLate,
  type RecordJudgments,
  type RecordSlot,
} from '@be-music/player-engine/records';
import { compileChartPlayOptions, detectFootPedal, resolveOptionWordFlags } from '@be-music/chart-model';
import { isClearLamp, RULESET_IDS, type RulesetId } from '@be-music/player-engine/ruleset';
import { resolveLibraryChartPlayVariant, resolveListedChart, type LibraryChart } from '@be-music/player-scene-model';
import { LOCAL_STORAGE } from './player-storage.ts';
import { isPlaceholderChart } from './services/library-chart-fingerprint.ts';

/** `localStorage` key of the best records. */
export const CHART_BEST_RECORDS_STORAGE_KEY = 'be-music.chart-best-records';
/**
 * The stored map's revision. `0` while the shape is still being defined: it may change incompatibly without the number
 * moving. The current shape keys every record by its judge ruleset ({@link rulesetRecordKey}). Any other stamp is
 * unreadable.
 */
const STORAGE_VERSION = LOCAL_STORAGE[CHART_BEST_RECORDS_STORAGE_KEY].document.version;

const JUDGE_RULESETS: readonly RulesetId[] = RULESET_IDS;

/**
 * Which rule a play's record is kept by, by its kind (`PLAY_RULES`): a play's own, a course stage's, or none. A course keeps
 * its own record as a run.
 */
export type RecordRule = 'play' | 'course-stage' | 'none';

/** What the key of a play's record is made of beside its chart. */
export interface RecordedPlay {
  readonly record: RecordRule;
  /** The tempo the play ran at: another than the chart's own is practice. */
  readonly tempo: number;
  /** The judge ruleset the play ran under: it keeps that ruleset's record. */
  readonly judgeRuleset: RulesetId;
}

/** A play the player played: what else keeps no record is the {@link RecordRule}'s to say. */
const PLAYED = { autoPlay: false, replay: false } as const;

/**
 * The key a record is stored under: the judge ruleset it was played under, then the chart's key ({@link chartBestRecordKey})
 * or the course's (`courseBestRecordKey`), e.g. `lr2:sha256:…`. Each ruleset has its own lamps, BP and scoring, so a chart
 * keeps one record per ruleset.
 */
export function rulesetRecordKey(ruleset: RulesetId, key: string): string {
  return `${ruleset}:${key}`;
}

/** The judge ruleset a {@link rulesetRecordKey} keeps its record under, or `undefined` for a key that names none. */
export function recordKeyRuleset(key: string): RulesetId | undefined {
  return JUDGE_RULESETS.find((ruleset) => key.startsWith(`${ruleset}:`));
}

/**
 * The key of a record slot beside a chart's ordinary record (`RecordPolicy.recordSlot`): an LR2 separate lamp (D-BATTLE,
 * SP TO DP, EXTRA MODE) as `lr2:d-battle:sha256:…`. The ordinary slot keeps the key itself.
 */
export function slotRecordKey(key: string, slot: RecordSlot): string {
  const ruleset = recordKeyRuleset(key);
  if (slot === 'main' || ruleset === undefined) return key;
  return `${ruleset}:${slot}:${key.slice(ruleset.length + 1)}`;
}

/** The records of one judge ruleset, looked up by a chart's or a course's own key (as `lookupCourseBestRecord` reads them). */
export function rulesetRecords<T>(
  records: { get(key: string): T | undefined },
  ruleset: RulesetId,
): { get(key: string): T | undefined } {
  return { get: (key) => records.get(rulesetRecordKey(ruleset, key)) };
}

type RecordChart = Pick<LibraryChart, 'chartPath'> & Partial<Pick<LibraryChart, 'chart'>>;
const recordProfiles = new WeakMap<LibraryChart['chart'], { path: string; prefix: string }>();

/** The {@link scoreProfile} of a chart not read yet, which {@link BestRecordKeyIndex} matches with any other. */
export const UNREAD_SCORE_PROFILE = 'v0:?:';

/**
 * What a record key says of the way its chart is scored, before the chart's hash: empty for a chart with nothing special
 * about its layout or scoring. `v0` is the version of the profile; a record kept under another version is not found again.
 */
export function scoreProfile({ chart, chartPath }: RecordChart): string {
  if (chart === undefined) return '';
  if (isPlaceholderChart(chart)) return UNREAD_SCORE_PROFILE;
  // Before any other field of the chart: a library chart unpacks its events and parses its headers when they are read.
  const cached = recordProfiles.get(chart);
  if (cached?.path === chartPath) return cached.prefix;
  if (!chart.events || !chart.bms) return '';
  const variant = resolveLibraryChartPlayVariant({ chart, chartPath });
  // As the variant, the pedal is the one the song list shows: a `#DEFAULT` branch can bring it in.
  const pedal = detectFootPedal(resolveListedChart(chart), variant, chartPath);
  const conditional =
    chart.prepared?.conditionalBlocks?.length ||
    chart.bmson?.conditional?.blocks.length ||
    chart.bms.controlFlow?.some((entry) => entry.kind === 'directive' && entry.command === 'CONDITIONAL');
  const changed =
    pedal ||
    conditional ||
    chart.bms.keyMode ||
    resolveOptionWordFlags(chart).strictMine ||
    chart.events.some(({ channel }) => ['SF', 'SG', 'SH', 'SI'].includes(channel));
  const prefix = changed ? 'v0:' + (pedal ? 'fp' + pedal : variant) + ':' : '';
  recordProfiles.set(chart, { path: chartPath, prefix });
  return prefix;
}

/**
 * The key a play's result is recorded under — its chart's, under the judge ruleset the play ran under — or `undefined`
 * when the play leaves the records alone: one whose kind keeps none, or keeps a stage's ({@link courseStageRecordKey}), and
 * a play at another tempo (`playKeepsRecord`).
 */
export function playRecordKey(
  chartEntry: RecordChart,
  chartSHA256: string | undefined,
  { record, tempo, judgeRuleset }: RecordedPlay,
): string | undefined {
  return record === 'play' && playKeepsRecord({ ...PLAYED, course: false, tempo })
    ? rulesetRecordKey(judgeRuleset, chartBestRecordKey(chartEntry, chartSHA256))
    : undefined;
}

/**
 * The key an EXPERT / GRADE course stage also updates its chart's record under (under the judge ruleset the stage ran
 * under), or `undefined` when it leaves the chart's record alone: a play whose kind keeps no stage record, a play at
 * another tempo, and a stage that plays without the chart's own NOTES COPY (`courseStageKeepsRecord`).
 */
export function courseStageRecordKey(
  chartEntry: RecordChart,
  chartSHA256: string | undefined,
  { record, tempo, judgeRuleset, chartCopyLeftOut }: RecordedPlay & { readonly chartCopyLeftOut: boolean },
): string | undefined {
  return record === 'course-stage' && courseStageKeepsRecord({ ...PLAYED, tempo, chartCopyLeftOut })
    ? rulesetRecordKey(judgeRuleset, chartBestRecordKey(chartEntry, chartSHA256))
    : undefined;
}

/**
 * Whether a chart's own `774:NOTES_COPY` / `DBLCOPY` makes it a double-play chart outside a course (#932): its record is
 * then of the double-play chart, which a course stage (keeping its key mode, without the copy) must not update
 * (`RecordPlayKind.chartCopyLeftOut`). Read from the declarations outside `#RANDOM`, as a stage starts.
 */
export function chartCopiesItself(chartEntry: LibraryChart): boolean {
  const { bms } = chartEntry.chart;
  const program = compileChartPlayOptions({ initial: bms.options ?? [] });
  return (
    program.options.notes !== undefined && chartProgramCopiesChart(program, resolveLibraryChartPlayVariant(chartEntry))
  );
}

/**
 * The key a chart's record is stored under, before its judge ruleset ({@link rulesetRecordKey}): its chart-file SHA-256
 * when known (stable across sessions, machines, and file moves — the same hash the replays record), else its chart
 * path inside the dropped library.
 */
export function chartBestRecordKey(chartEntry: RecordChart, chartSHA256: string | undefined): string {
  return scoreProfile(chartEntry) + chartSourceKey(chartEntry, chartSHA256);
}

/** A {@link chartBestRecordKey} without its {@link scoreProfile}: which chart it is, whatever way it is scored. */
export function chartSourceKey(chartEntry: Pick<LibraryChart, 'chartPath'>, chartSHA256: string | undefined): string {
  return chartSHA256 !== undefined && chartSHA256.length > 0 ? `sha256:${chartSHA256}` : `path:${chartEntry.chartPath}`;
}

/** The profile each chart hash of a record key carries (`''` for none, `?` for a chart not read yet), and the key without. */
function splitScoreProfiles(key: string): { name: string; profiles: string[] } {
  const profiles: string[] = [];
  const name = key
    .split(',')
    .map((part) => {
      const found = /(?:^|:)v0:([^:]+):/.exec(part);
      profiles.push(found?.[1] ?? '');
      return part.replace(/(^|:)v0:[^:]+:/, '$1');
    })
    .join(',');
  return { name, profiles };
}

/** A chart record's key without its {@link scoreProfile}: its ruleset, slot and {@link chartSourceKey}. */
function chartRecordName(key: string): string {
  const path = key.indexOf(':path:');
  // The text of a path may look like a profile, so only what stands before it is read.
  if (path >= 0) return key.slice(0, path).replace(/:v0:[^:]+$/, '') + key.slice(path);
  return splitScoreProfiles(key).name;
}

const countUnread = (profiles: readonly string[]): number => profiles.filter((profile) => profile === '?').length;

/** How many of a record key's charts were not read as the key was made. */
export function unreadScoreProfiles(key: string): number {
  return key.includes(UNREAD_SCORE_PROFILE) ? countUnread(splitScoreProfiles(key).profiles) : 0;
}

/**
 * Finds the stored key of a chart's or course's record when a chart of it was not read, either now (a Registry chart is
 * listed before it loads) or as the record was kept (a course run that ended before its last stages loaded): such a chart
 * matches every profile of its hash.
 */
export class BestRecordKeyIndex {
  private readonly records: ReadonlyMap<string, unknown>;
  private byName = new Map<string, { key: string; profiles: string[] }[]>();
  /** The {@link chartRecordName} of every record. */
  private chartNames = new Set<string>();
  /** The number of records indexed. Records are only added one by one or cleared, so another number means other keys. */
  private indexed = 0;

  public constructor(records: ReadonlyMap<string, unknown>) {
    this.records = records;
  }

  /** Drops the index after a record moved to another key. */
  public reset(): void {
    this.byName = new Map();
    this.chartNames = new Set();
    this.indexed = 0;
  }

  /**
   * Whether a chart has a record at all, however it is scored. `name` is its ruleset and {@link chartSourceKey}
   * (`rulesetRecordKey`). A select screen looks up every chart of the library, and most have no record: this tells them
   * apart without reading the chart, which its {@link scoreProfile} needs.
   */
  public hasChart(name: string): boolean {
    if (this.indexed !== this.records.size) this.build();
    return this.chartNames.has(name);
  }

  /** The key `key`'s record is stored under, or `key` itself when there is none. */
  public resolve(key: string): string {
    // A path names a file of the library, which is read; its text may look like a profile.
    if (this.records.has(key) || key.includes(':path:')) return key;
    if (this.indexed !== this.records.size) this.build();
    const { name, profiles } = splitScoreProfiles(key);
    let best: { key: string; known: number; unread: number } | undefined;
    for (const stored of this.byName.get(name) ?? []) {
      if (!stored.profiles.every((profile, i) => profile === profiles[i] || profile === '?' || profiles[i] === '?'))
        continue;
      const unread = countUnread(stored.profiles);
      const known = stored.profiles.filter((profile) => profile !== '').length - unread;
      // A stored profile shows that the chart is scored in a revised way, so its record goes before one without a profile.
      if (best === undefined || known > best.known || (known === best.known && unread < best.unread))
        best = { key: stored.key, known, unread };
    }
    return best?.key ?? key;
  }

  private build(): void {
    this.reset();
    for (const key of this.records.keys()) {
      this.chartNames.add(chartRecordName(key));
      const { name, profiles } = splitScoreProfiles(key);
      const stored = this.byName.get(name);
      if (stored === undefined) this.byName.set(name, [{ key, profiles }]);
      else stored.push({ key, profiles });
    }
    this.indexed = this.records.size;
  }
}

/** A stored list of `length` counts, or `undefined` for anything else. */
function storedCounts(value: unknown, length: number): number[] | undefined {
  return Array.isArray(value) && value.length === length && value.every(isStoredCount)
    ? (value as number[])
    : undefined;
}

function isStoredCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

const JUDGMENT_KINDS = ['PERFECT', 'GREAT', 'GOOD', 'BAD', 'POOR'] as const;

/** The judgments of a record as a list, best first and the empty POORs last: the store holds a record per played chart. */
function packJudgments({ perfect, great, good, bad, poor, emptyPoor }: RecordJudgments): number[] {
  return [perfect, great, good, bad, poor, emptyPoor];
}

function unpackJudgments(value: unknown): RecordJudgments | undefined {
  const counts = storedCounts(value, 6);
  if (counts === undefined) return undefined;
  const [perfect, great, good, bad, poor, emptyPoor] = counts as [number, number, number, number, number, number];
  return { perfect, great, good, bad, poor, emptyPoor };
}

/** The early and the late hits of each judgment, best first: `[early, late, early, late, …]`. */
function packEarlyLate(earlyLate: RecordEarlyLate): number[] {
  return JUDGMENT_KINDS.flatMap((kind) => [earlyLate[kind].early, earlyLate[kind].late]);
}

function unpackEarlyLate(value: unknown): RecordEarlyLate | undefined {
  const counts = storedCounts(value, JUDGMENT_KINDS.length * 2);
  if (counts === undefined) return undefined;
  const count = (index: number) => ({ early: counts[index * 2]!, late: counts[index * 2 + 1]! });
  return { PERFECT: count(0), GREAT: count(1), GOOD: count(2), BAD: count(3), POOR: count(4) };
}

function readCount(value: unknown): number | undefined {
  return isStoredCount(value) ? value : undefined;
}

/**
 * How each field of a stored record but its lamp is read; `undefined` leaves a malformed one out. A field added to
 * {@link BestRecord} does not compile until it has an entry, so no record loses it when the page is loaded again.
 */
const RECORD_FIELDS: {
  readonly [Field in keyof Omit<Required<BestRecord>, 'lamp'>]: (value: unknown) => BestRecord[Field];
} = {
  exScore: readCount,
  maxCombo: readCount,
  missCount: readCount,
  playCount: readCount,
  clearCount: readCount,
  failCount: readCount,
  score: readCount,
  lastPlayedAtMs: readCount,
  lr2ClearOptions: readCount,
  judgments: unpackJudgments,
  earlyLate: unpackEarlyLate,
};

/**
 * Parses stored records, keyed by {@link rulesetRecordKey}. Entries whose lamp is unknown (or whose key names no judge
 * ruleset) are dropped and malformed counts are left out, so a hand-edited or stale store can't hand a skin junk;
 * anything unreadable yields no records.
 */
export function parseChartBestRecords(raw: string | null | undefined): Map<string, BestRecord> {
  const records = new Map<string, BestRecord>();
  if (!raw) return records;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return records;
  }
  if (typeof parsed !== 'object' || parsed === null) return records;
  const { version, records: stored } = parsed as { version?: unknown; records?: unknown };
  if (version !== STORAGE_VERSION || typeof stored !== 'object' || stored === null) return records;
  for (const [key, entry] of Object.entries(stored)) {
    if (!JUDGE_RULESETS.some((ruleset) => key.startsWith(`${ruleset}:`))) continue;
    if (typeof entry !== 'object' || entry === null) continue;
    const { lamp } = entry as { lamp?: unknown };
    if (!isClearLamp(lamp)) continue;
    const record: BestRecord = { lamp };
    const fields = entry as Record<string, unknown>;
    for (const [field, read] of Object.entries(RECORD_FIELDS)) {
      const value = read(fields[field]);
      if (value !== undefined) Object.assign(record, { [field]: value });
    }
    records.set(key, record);
  }
  return records;
}

/**
 * Serializes records as `{ version: 0, records: { [rulesetRecordKey]: BestRecord } }`, the judgments and the early / late
 * hits as lists of counts.
 */
export function serializeChartBestRecords(records: ReadonlyMap<string, BestRecord>): string {
  const stored = Array.from(records, ([key, { judgments, earlyLate, ...record }]) => [
    key,
    {
      ...record,
      ...(judgments !== undefined ? { judgments: packJudgments(judgments) } : {}),
      ...(earlyLate !== undefined ? { earlyLate: packEarlyLate(earlyLate) } : {}),
    },
  ]);
  return JSON.stringify({ version: STORAGE_VERSION, records: Object.fromEntries(stored) });
}
