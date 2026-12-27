// The player's best records and the chart hashes they are keyed by: each chart's SHA-256 and MD5, hashed once per chart,
// and the record keys of the play in flight, latched as it takes the stage. `chart-best-records.ts` keys and stores the
// records; `@be-music/player-engine/records` says how a play merges into them.

import {
  computeChartFileHashes,
  resolveChartSource,
  seededChartFileHashes,
  type BrowserChartCollection,
  type ChartFileHashes,
} from '@be-music/player-browser/collection';
import {
  addPlayToTotals,
  applyRecordPolicyLamp,
  mergeBestRecord,
  mergeCourseStageRecord,
  resolveLR2ClearOptions,
  resolveReplayRecordPolicy,
  EMPTY_PLAYER_TOTALS,
  type AssistReplay,
  type BestRecord,
  type DanRank,
  type LR2ClearOptionsReplay,
  type LR2RecordSlot,
  type PlayerTotals,
  type RecordPlay,
  type RecordPolicy,
} from '@be-music/player-engine/records';
import { isRulesetId, type RulesetId } from '@be-music/player-engine/ruleset';
import { isAutoPlayResult, type LibraryChart, type LibraryCourse, type PlayResult } from '@be-music/player-scene-model';
import type { BeMusicChartBestRecord, BeMusicDanRank } from '@be-music/player-skin-sdk';
import {
  BestRecordKeyIndex,
  CHART_BEST_RECORDS_STORAGE_KEY,
  parseChartBestRecords,
  recordKeyRuleset,
  serializeChartBestRecords,
  slotRecordKey,
  rulesetRecords,
  chartBestRecordKey,
  chartSourceKey,
  rulesetRecordKey,
  unreadScoreProfiles,
} from '../chart-best-records.ts';
import { courseBestRecordKey } from '../course-result.ts';
import {
  addResultToTotals,
  parsePlayerTotals,
  PLAYER_TOTALS_STORAGE_KEY,
  serializePlayerTotals,
  type TotaledPlayKind,
  type TotaledPlayResult,
} from '../player-totals.ts';
import { DAN_RANKS_STORAGE_KEY, listDanRanks, mergeDanRank, parseDanRanks, serializeDanRanks } from '../dan-ranks.ts';
import { SharedStore, type ExclusiveRun } from '../shared-store.ts';

export interface RecordsServiceOptions {
  /** The library the charts are hashed from: the sources their files are in. */
  readonly collection: () => BrowserChartCollection;
  /** The judge ruleset whose records the select screen shows (Options dialog → Judgment windows). */
  readonly judgeRuleset: () => RulesetId;
  /** The wall clock, in ms since the epoch, a record's last play is dated by. */
  readonly now?: () => number;
  /** Runs a save while no other tab runs one (`withPageLock` in the page). Without it a save runs at once. */
  readonly exclusive?: ExclusiveRun;
}

const LR2_RECORD_SLOTS: readonly LR2RecordSlot[] = ['d-battle', 'sp-to-dp', 'extra'];

/** What a record reads of a play's replay. */
export type RecordReplay = AssistReplay & LR2ClearOptionsReplay;

/** The judge ruleset a result names (`PlayResult.judgeRuleset`), LR2's when it names none, as a replay's. */
function playedRuleset(judgeRuleset: string | undefined): RulesetId {
  return isRulesetId(judgeRuleset) ? judgeRuleset : 'lr2';
}

/** The storage of the records, the dan ranks and the totals, which every open tab writes ({@link SharedStore}). */
const pageStorage = () => window.localStorage;

/**
 * Makes `entries` the stored ones of `text`, in the same map. A text that holds none and does not read as an empty store
 * (`empty`) is another revision's, which leaves the entries as they are.
 */
function takeStoredEntries<T>(
  entries: Map<string, T>,
  text: string | null,
  parse: (text: string | null) => Map<string, T>,
  empty: string,
): void {
  const stored = parse(text);
  if (stored.size === 0 && text !== null && text !== empty) return;
  entries.clear();
  for (const [key, entry] of stored) entries.set(key, entry);
}

/** The best records, kept per chart and course and judge ruleset, and the chart-file hashes they are keyed by. */
export class RecordsService {
  /** Best record per chart ({@link chartBestRecordKey}), persisted in `localStorage` and shown to Be-Music select skins. */
  public readonly chartBestRecords = new Map<string, BestRecord>();
  /** Finds the records of charts and courses that are not read yet. */
  private readonly recordKeys = new BestRecordKeyIndex(this.chartBestRecords);
  private readonly recordStore = new SharedStore({
    key: CHART_BEST_RECORDS_STORAGE_KEY,
    storage: pageStorage,
    read: (text) => {
      takeStoredEntries(this.chartBestRecords, text, parseChartBestRecords, serializeChartBestRecords(new Map()));
      this.recordKeys.reset();
    },
    write: () => serializeChartBestRecords(this.chartBestRecords),
    exclusive: (name, action) => this.exclusive(name, action),
  });
  /** The highest dan cleared per judge ruleset and key mode (`danRankKey`), persisted in `localStorage`. */
  public readonly danRanks = new Map<string, DanRank>();
  /** {@link currentDanRanks}'s answer, kept until a rank changes or the judge ruleset does. */
  private danRankList: { ruleset: RulesetId; list: readonly BeMusicDanRank[] } | undefined;
  private readonly danRankStore = new SharedStore({
    key: DAN_RANKS_STORAGE_KEY,
    storage: pageStorage,
    read: (text) => {
      takeStoredEntries(this.danRanks, text, parseDanRanks, serializeDanRanks(new Map()));
      this.danRankList = undefined;
    },
    write: () => serializeDanRanks(this.danRanks),
    exclusive: (name, action) => this.exclusive(name, action),
  });
  /** What the player has played on this device over every chart and ruleset, persisted in `localStorage`. */
  private totals: PlayerTotals = EMPTY_PLAYER_TOTALS;
  private readonly totalsStore = new SharedStore({
    key: PLAYER_TOTALS_STORAGE_KEY,
    storage: pageStorage,
    read: (text) => {
      const stored = parsePlayerTotals(text);
      // A text that cannot be read (another revision's) leaves the totals as they are.
      if (stored === EMPTY_PLAYER_TOTALS && text !== null) return false;
      this.totals = stored;
      return true;
    },
    write: () => serializePlayerTotals(this.totals),
    exclusive: (name, action) => this.exclusive(name, action),
  });
  /** The results counted into the totals, so that one shown on a second screen counts once. */
  private readonly totaled = new WeakSet<object>();
  /**
   * Record key of the play in flight when it counts towards the chart's best record, latched at song start. `undefined`
   * for autoplay and replay plays, which never touch the records.
   */
  public activePlayRecordKey: string | undefined;
  /**
   * Record key of the running EXPERT / GRADE course stage's chart, latched at stage start ({@link courseStageRecordKey}):
   * as LR2 does, the stage also updates that chart's best EX score, max combo, BP and FULL COMBO lamp.
   */
  public activeStageRecordKey: string | undefined;
  /** Per-entry chart-file hash cache (`null` = lookup failed) — see {@link resolveChartHashes}. */
  private readonly chartHashCache = new Map<string, ChartFileHashes | null>();
  /** In-flight {@link resolveChartHashes} lookups, so a chart is hashed once however often it is asked for. */
  private readonly chartHashPending = new Map<string, Promise<ChartFileHashes | undefined>>();
  private readonly collection: () => BrowserChartCollection;
  private readonly judgeRuleset: () => RulesetId;
  private readonly now: () => number;
  private readonly exclusive: ExclusiveRun;

  public constructor(options: RecordsServiceOptions) {
    this.collection = options.collection;
    this.judgeRuleset = options.judgeRuleset;
    this.now = options.now ?? Date.now;
    this.exclusive = options.exclusive ?? ((_name, action) => action());
  }

  /** Takes over the records, dan ranks and totals another tab kept: call it when that tab's writes are announced. */
  public takeOtherTabs(): void {
    this.recordStore.refresh();
    this.danRankStore.refresh();
    this.totalsStore.refresh();
  }

  /** Stores what still waits for its turn to be stored: call it when the page is put away. */
  public flush(): void {
    this.recordStore.flush();
    this.danRankStore.flush();
    this.totalsStore.flush();
  }

  /** Makes a change to the records as every tab keeps them, and stores them. */
  private changeRecords<T>(change: () => T): T {
    const changed = this.recordStore.change(change);
    this.recordStore.save();
    return changed;
  }

  /**
   * SHA-256 and MD5 (lowercase hex) of a song's source chart file, cached per entry id — the hashes feed the replay
   * recording (`chart.sha256` / `chart.md5`) and dropped-log matching, and chart files are small enough that hashing
   * the whole library on a dropped log stays cheap.
   */
  public async resolveChartHashes(chartEntry: LibraryChart): Promise<ChartFileHashes | undefined> {
    // The hashes the load kept with the chart, when it hashed the file or took its parse from the cache.
    const seeded = seededChartFileHashes(chartEntry.chart);
    if (seeded !== undefined) return seeded;
    const cached = this.chartHashCache.get(chartEntry.id);
    if (cached !== undefined) {
      return cached ?? undefined;
    }
    const pending = this.chartHashPending.get(chartEntry.id);
    if (pending !== undefined) {
      return pending;
    }
    const lookup = computeChartFileHashes(resolveChartSource(this.collection(), chartEntry), chartEntry.chartPath)
      .catch(() => undefined)
      .then((hashes) => {
        this.chartHashCache.set(chartEntry.id, hashes ?? null);
        return hashes;
      })
      .finally(() => this.chartHashPending.delete(chartEntry.id));
    this.chartHashPending.set(chartEntry.id, lookup);
    return lookup;
  }

  /** The SHA-256 half of {@link resolveChartHashes}. */
  public async resolveChartSHA256(chartEntry: LibraryChart): Promise<string | undefined> {
    return (await this.resolveChartHashes(chartEntry))?.sha256;
  }

  /**
   * A chart's best record for the select skin's `frame.chartBestRecord`. Records are keyed by chart hash, which is only known
   * once the chart has been hashed: the first lookup starts hashing it and answers from the path key meanwhile (where a
   * chart that could not be hashed keeps its record), so a skin sees the record a frame or two later.
   */
  public lookupChartBestRecord(chartEntry: LibraryChart): BeMusicChartBestRecord | undefined {
    if (this.chartBestRecords.size === 0) {
      return undefined;
    }
    if (seededChartFileHashes(chartEntry.chart) === undefined && !this.chartHashCache.has(chartEntry.id)) {
      void this.resolveChartHashes(chartEntry);
    }
    return this.peekChartBestRecord(chartEntry);
  }

  /**
   * A chart's best record as far as its hash is known already, without hashing it: by its hash once it is known (kept
   * with the chart by its load, or hashed by {@link lookupChartBestRecord} or {@link resolveChartHashes}), by its path
   * before. For readers that must start nothing, such as the test hook.
   */
  public peekChartBestRecord(chartEntry: LibraryChart): BeMusicChartBestRecord | undefined {
    if (this.chartBestRecords.size === 0) {
      return undefined;
    }
    const hashes = seededChartFileHashes(chartEntry.chart) ?? this.chartHashCache.get(chartEntry.id);
    if (!this.recordKeys.hasChart(rulesetRecordKey(this.judgeRuleset(), chartSourceKey(chartEntry, hashes?.sha256)))) {
      return undefined;
    }
    return this.currentRulesetRecords().get(chartBestRecordKey(chartEntry, hashes?.sha256));
  }

  /** A chart's hashes when they are known already, without hashing it. */
  public peekChartHashes(chartEntry: LibraryChart): ChartFileHashes | undefined {
    return seededChartFileHashes(chartEntry.chart) ?? this.chartHashCache.get(chartEntry.id) ?? undefined;
  }

  /**
   * The chart's records of the plays LR2 keeps a lamp of their own for (D-BATTLE, SP TO DP, EXTRA MODE), under the
   * current judge ruleset; `undefined` without any. Like {@link peekChartBestRecord} it hashes nothing.
   */
  public separateLampRecords(chartEntry: LibraryChart): Partial<Record<LR2RecordSlot, BestRecord>> | undefined {
    if (this.chartBestRecords.size === 0) return undefined;
    const key = rulesetRecordKey(
      this.judgeRuleset(),
      chartBestRecordKey(chartEntry, this.peekChartHashes(chartEntry)?.sha256),
    );
    let found: Partial<Record<LR2RecordSlot, BestRecord>> | undefined;
    for (const slot of LR2_RECORD_SLOTS) {
      const record = this.chartBestRecords.get(this.recordKeys.resolve(slotRecordKey(key, slot)));
      if (record !== undefined) found = { ...found, [slot]: record };
    }
    return found;
  }

  /** The best records of the current judge ruleset, by chart or course key: the ones the select screen shows. */
  public currentRulesetRecords(): { get(key: string): BeMusicChartBestRecord | undefined } {
    return rulesetRecords(
      { get: (key) => this.chartBestRecords.get(this.recordKeys.resolve(key)) },
      this.judgeRuleset(),
    );
  }

  /**
   * The record a play of the chart is compared with when it kept none itself (a replay, an AUTO play, a play at another
   * tempo): the one stored under the play's judge ruleset, in the slot its options would record it in. A play that kept
   * a record is compared with the one it replaced, which {@link recordActivePlay} and {@link recordActiveCourseStage}
   * return.
   */
  public peekPlayRecord(
    chartEntry: LibraryChart,
    judgeRuleset: string | undefined,
    replay?: AssistReplay,
  ): BestRecord | undefined {
    if (this.chartBestRecords.size === 0) return undefined;
    const ruleset = playedRuleset(judgeRuleset);
    const hashes = seededChartFileHashes(chartEntry.chart) ?? this.chartHashCache.get(chartEntry.id);
    const key = rulesetRecordKey(ruleset, chartBestRecordKey(chartEntry, hashes?.sha256));
    const slot = replay === undefined ? 'main' : resolveReplayRecordPolicy(replay, ruleset).recordSlot;
    return this.chartBestRecords.get(this.recordKeys.resolve(slotRecordKey(key, slot)));
  }

  /**
   * The record a course run is compared with when it kept none itself, as {@link peekPlayRecord} answers for a play. A
   * course replay names each stage by both hashes of its chart, where the course that kept the record may name it by its
   * MD5 alone, so that key is looked up too.
   */
  public peekCourseRecord(
    course: LibraryCourse,
    judgeRuleset: string | undefined,
    placement?: 'intended' | 'lr2',
  ): BestRecord | undefined {
    if (this.chartBestRecords.size === 0) return undefined;
    const { definition } = course;
    const byMD5 = definition.stages.map((stage) => (stage.md5 === undefined ? stage : { ...stage, sha256: undefined }));
    for (const named of [course, { ...course, definition: { ...definition, stages: byMD5 } }]) {
      const key = rulesetRecordKey(playedRuleset(judgeRuleset), courseBestRecordKey(named, placement));
      const record = this.chartBestRecords.get(this.recordKeys.resolve(key));
      if (record !== undefined) return record;
    }
    return undefined;
  }

  /**
   * Records the running play's result under its chart, when the play counts ({@link playRecordKey}). Returns the record
   * as it was before the play (`previous`, absent for a first play), or `undefined` when the play did not count.
   */
  public recordActivePlay(play: RecordPlay, replay?: RecordReplay): { previous: BestRecord | undefined } | undefined {
    const key = this.activePlayRecordKey;
    this.activePlayRecordKey = undefined;
    return key === undefined ? undefined : this.recordPlayUnder(key, play, replay);
  }

  /**
   * Takes the record key of the play in flight, for a play whose replay comes later (one given up with ESC): pass it to
   * {@link recordPlayUnder} once the replay is there.
   */
  public takeActivePlayRecordKey(): string | undefined {
    const key = this.activePlayRecordKey;
    this.activePlayRecordKey = undefined;
    return key;
  }

  /**
   * Records a play under `key` by its record policy (`resolveReplayRecordPolicy`, #602): a play whose options' source
   * saves nothing keeps no record, an LR2 separate-lamp play keeps its own slot ({@link slotRecordKey}), and an assisted
   * play moves only its limited lamp, its counts and the options it cleared with. Without a replay the play counts as
   * unassisted, and says nothing of its options.
   */
  public recordPlayUnder(
    key: string,
    play: RecordPlay,
    replay?: RecordReplay,
  ): { previous: BestRecord | undefined } | undefined {
    const policy = replay === undefined ? undefined : resolveReplayRecordPolicy(replay, recordKeyRuleset(key));
    if (policy !== undefined && !policy.keepsRecord) return undefined;
    const slotKey = slotRecordKey(key, policy?.recordSlot ?? 'main');
    // A separate lamp's play says which lamp it is by its slot, not by its options (LR2's ops 143-145).
    const kept =
      policy?.recordSlot === undefined || policy.recordSlot === 'main'
        ? this.dated(play, replay, policy)
        : this.dated(play);
    return this.changeRecords(() => {
      const previous = this.chartBestRecords.get(slotKey);
      this.chartBestRecords.set(slotKey, mergeBestRecord(previous, kept, policy));
      return { previous };
    });
  }

  /** The player's totals as they stand now. */
  public get playerTotals(): PlayerTotals {
    return this.totals;
  }

  /**
   * Counts a finished play, or a stage of a running course, into the player's totals, once per result. LR2 counts every
   * play the player made, one at another tempo too, but no AUTO play, replay or play whose options save nothing
   * (`isNosave`); a practice play counts for nothing either.
   */
  public countPlay(
    result: TotaledPlayResult & Pick<PlayResult, 'practice' | 'fromReplay' | 'autoPlay' | 'replay' | 'judgeRuleset'>,
    kind: TotaledPlayKind = 'play',
  ): void {
    if (this.totaled.has(result) || result.practice === true || result.fromReplay === true) return;
    if (isAutoPlayResult(result)) return;
    const { replay } = result;
    if (replay !== undefined && !resolveReplayRecordPolicy(replay, playedRuleset(result.judgeRuleset)).keepsRecord)
      return;
    this.totaled.add(result);
    const { score, judgedPoor, judgments, cleared, playSeconds, secondPlayer } = result;
    const played = { score, judgedPoor, judgments, cleared, playSeconds, secondPlayer };
    this.changeTotals((totals) => addResultToTotals(totals, played, kind));
  }

  /** Counts a course run that ended as one play; its stages counted their judgments and time as they were played. */
  public countCourseRun(cleared: boolean): void {
    this.changeTotals((totals) => addPlayToTotals(totals, { cleared }));
  }

  /** Adds to the totals as every tab keeps them, and stores them. */
  private changeTotals(add: (totals: PlayerTotals) => PlayerTotals): void {
    this.totalsStore.change(() => {
      this.totals = add(this.totals);
    });
    this.totalsStore.save();
  }

  /** `play` with its date, and with the options it cleared with when its replay is there. */
  private dated(play: RecordPlay, replay?: RecordReplay, policy?: Pick<RecordPolicy, 'lamp'>): RecordPlay {
    const lr2ClearOptions =
      replay === undefined
        ? play.lr2ClearOptions
        : resolveLR2ClearOptions(replay, policy === undefined ? play.lamp : applyRecordPolicyLamp(play.lamp, policy));
    return { ...play, playedAtMs: this.now(), ...(lr2ClearOptions !== undefined ? { lr2ClearOptions } : {}) };
  }

  /**
   * Folds the running course stage into its chart's record ({@link mergeCourseStageRecord}), when the stage counts: an
   * assisted stage (`RecordPolicy.keepsCourseRecord`) writes nothing, as LR2 saves none (`CheckScoreSaveConditon`).
   * Returns the chart's record as it was before the stage, or `undefined` when the stage did not count.
   */
  public recordActiveCourseStage(
    play: RecordPlay,
    replay?: RecordReplay,
  ): { previous: BestRecord | undefined } | undefined {
    const key = this.activeStageRecordKey;
    this.activeStageRecordKey = undefined;
    if (key === undefined) return undefined;
    if (replay !== undefined && !resolveReplayRecordPolicy(replay, recordKeyRuleset(key)).keepsCourseRecord) {
      return undefined;
    }
    const kept = this.dated(play, replay);
    return this.changeRecords(() => {
      const previous = this.chartBestRecords.get(key);
      this.chartBestRecords.set(key, mergeCourseStageRecord(previous, kept));
      return { previous };
    });
  }

  /**
   * Keeps a course run's best lamp, EX score, course max combo and BP under the course's key, when the run keeps a
   * record ({@link resolveCourseBestRecordUpdate}). Returns the record as it was before the run, or `undefined` when
   * the run kept none. A record kept before every stage was read moves to the run's key once that says more of them.
   */
  public recordCourseResult(
    update: { key: string; play: RecordPlay } | undefined,
  ): { previous: BestRecord | undefined } | undefined {
    if (update === undefined) return undefined;
    const { key } = update;
    const kept = this.dated(update.play);
    return this.changeRecords(() => {
      const stored = this.recordKeys.resolve(key);
      const previous = this.chartBestRecords.get(stored);
      const moves = unreadScoreProfiles(stored) > unreadScoreProfiles(key);
      if (moves) {
        this.chartBestRecords.delete(stored);
        this.recordKeys.reset();
      }
      this.chartBestRecords.set(moves ? key : stored, mergeBestRecord(previous, kept));
      return { previous };
    });
  }

  /**
   * Keeps the dan rank a GRADE course run certified (`resolveDanRankUpdate`), when it is higher than the one held in its
   * key mode. Returns the rank as it was before, or `undefined` when the run certified none.
   */
  public recordDanRank(
    update: { key: string; rank: DanRank } | undefined,
  ): { previous: DanRank | undefined } | undefined {
    if (update === undefined) return undefined;
    const kept = this.danRankStore.change(() => mergeDanRank(this.danRanks, update));
    this.danRankList = undefined;
    this.danRankStore.save();
    return kept;
  }

  /** The dan ranks of the current judge ruleset, by key mode: the ones the select screen shows. */
  public currentDanRanks(): readonly BeMusicDanRank[] {
    const ruleset = this.judgeRuleset();
    if (this.danRankList?.ruleset !== ruleset) {
      this.danRankList = { ruleset, list: listDanRanks(this.danRanks, ruleset) };
    }
    return this.danRankList.list;
  }
}
