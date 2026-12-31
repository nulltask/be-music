import {
  computeChartFileHashes,
  seedChartFileHashes,
  type BrowserChartCollection,
} from '@be-music/player-browser/collection';
import { EMPTY_PLAYER_TOTALS, type RecordPlay } from '@be-music/player-engine/records';
import { type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import { createEmptyScore, type RulesetId } from '@be-music/player-engine/ruleset';
import type { LibraryChart, LibraryCourse } from '@be-music/player-scene-model';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { createEmptyJSON } from '@be-music/chart-source';
import { parseBMS } from '@be-music/chart-parser';
import { CHART_BEST_RECORDS_STORAGE_KEY } from '../chart-best-records.ts';
import { DAN_RANKS_STORAGE_KEY } from '../dan-ranks.ts';
import { LOCAL_STORAGE } from '../player-storage.ts';
import { PLAYER_TOTALS_STORAGE_KEY } from '../player-totals.ts';
import { seedPlaceholderChartFingerprint } from './library-chart-fingerprint.ts';
import { RecordsService } from './records.ts';
import { flushSharedStores } from '../shared-store.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));

vi.mock('@be-music/player-browser/collection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@be-music/player-browser/collection')>();
  return { ...actual, computeChartFileHashes: vi.fn(actual.computeChartFileHashes) };
});

const hashChart = vi.mocked(computeChartFileHashes);

// The SHA-256 and MD5 of the bytes `abc`.
const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const ABC_MD5 = '900150983cd24fb0d6963f7d28e17f72';

function chart(id: string, chartPath = `${id}.bms`): LibraryChart {
  return {
    id,
    sourceId: 'src',
    sourceLabel: 'src',
    sourceKind: 'files',
    chartPath,
    directoryLabel: 'src',
    fileLabel: chartPath,
    title: id.toUpperCase(),
    totalNotes: 1,
    chart: {} as LibraryChart['chart'],
  };
}

/** A library whose one source holds `files` (path → text). */
function library(files: Record<string, string>, charts: LibraryChart[] = []): BrowserChartCollection {
  const encoded = new Map(Object.entries(files).map(([path, text]) => [path, new TextEncoder().encode(text)]));
  return { sources: [{ id: 'src', kind: 'files', label: 'src', files: encoded }], charts, errors: [] };
}

/** `localStorage` as the records see it through `window`. */
function stubStorage(entries: Record<string, string> = {}): Map<string, string> {
  const values = new Map(Object.entries(entries));
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    },
  });
  return values;
}

function records(
  collection: BrowserChartCollection,
  ruleset: { current: RulesetId } = { current: 'lr2' },
): RecordsService {
  return new RecordsService({ collection: () => collection, judgeRuleset: () => ruleset.current, now: () => NOW });
}

/** A page whose turn to store ({@link withPageLock}) never comes: other tabs hold every lock. */
function neverMyTurn(asked?: (name: string) => void): void {
  const request = (name: string) => {
    asked?.(name);
    return new Promise(() => {});
  };
  vi.stubGlobal('navigator', { locks: { request } });
}

/** The clock of the records under test. */
const NOW = 1_700_000_000_000;

const PLAY: RecordPlay = { lamp: 'HARD', exScore: 100, maxCombo: 50, missCount: 3 };

beforeEach(() => {
  hashChart.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('RecordsService chart hashes', () => {
  test("hashes a chart's file once, however often and however soon after it is asked again", async () => {
    const service = records(library({ 'a.bms': 'abc' }));
    const chartEntry = chart('a');
    const [first, second] = await Promise.all([
      service.resolveChartHashes(chartEntry),
      service.resolveChartHashes(chartEntry),
    ]);
    const third = await service.resolveChartHashes(chartEntry);
    expect(first).toEqual({ sha256: ABC_SHA256, md5: ABC_MD5 });
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(await service.resolveChartSHA256(chartEntry)).toBe(ABC_SHA256);
    expect(hashChart).toHaveBeenCalledTimes(1);
  });

  test('takes the hashes the load kept with the chart, without reading its file', async () => {
    const service = records(library({ 'a.bms': 'abc' }));
    const chartEntry = chart('a');
    seedChartFileHashes(chartEntry.chart, { sha256: 'f'.repeat(64), md5: 'e'.repeat(32) });
    expect(await service.resolveChartHashes(chartEntry)).toEqual({ sha256: 'f'.repeat(64), md5: 'e'.repeat(32) });
    expect(await service.resolveChartSHA256(chartEntry)).toBe('f'.repeat(64));
    expect(hashChart).not.toHaveBeenCalled();
  });

  test('keeps a chart that cannot be hashed as unhashed, without hashing it again', async () => {
    const service = records(library({}));
    const chartEntry = chart('missing');
    expect(await service.resolveChartHashes(chartEntry)).toBeUndefined();
    expect(await service.resolveChartHashes(chartEntry)).toBeUndefined();
    expect(hashChart).toHaveBeenCalledTimes(1);
  });

  test('hashes each chart from the library as it is when the chart is first asked for', async () => {
    let collection = library({});
    const service = new RecordsService({ collection: () => collection, judgeRuleset: () => 'lr2' });
    collection = library({ 'b.bms': 'abc' });
    expect((await service.resolveChartHashes(chart('b')))?.md5).toBe(ABC_MD5);
  });
});

describe('RecordsService record lookups', () => {
  test('answers no record, and hashes nothing, while no record is kept', () => {
    stubStorage();
    const service = records(library({ 'a.bms': 'abc' }));
    expect(service.lookupChartBestRecord(chart('a'))).toBeUndefined();
    expect(hashChart).not.toHaveBeenCalled();
  });

  test("answers from the chart's path until it is hashed, then from its hash, under the current judge ruleset", async () => {
    const ruleset: { current: RulesetId } = { current: 'lr2' };
    const service = records(library({ 'a.bms': 'abc' }), ruleset);
    service.chartBestRecords.set('lr2:path:a.bms', { lamp: 'EASY' });
    service.chartBestRecords.set(`lr2:sha256:${ABC_SHA256}`, { lamp: 'HARD' });
    service.chartBestRecords.set(`beatoraja:sha256:${ABC_SHA256}`, { lamp: 'EX_HARD' });
    const chartEntry = chart('a');
    // The first lookup starts hashing the chart and answers from its path meanwhile.
    expect(service.lookupChartBestRecord(chartEntry)?.lamp).toBe('EASY');
    expect(hashChart).toHaveBeenCalledTimes(1);
    await service.resolveChartHashes(chartEntry);
    expect(service.lookupChartBestRecord(chartEntry)?.lamp).toBe('HARD');
    expect(hashChart).toHaveBeenCalledTimes(1);
    // Each judge ruleset keeps its own records.
    ruleset.current = 'beatoraja';
    expect(service.lookupChartBestRecord(chartEntry)?.lamp).toBe('EX_HARD');
    expect(service.currentRulesetRecords().get(`sha256:${ABC_SHA256}`)?.lamp).toBe('EX_HARD');
    ruleset.current = 'dx';
    expect(service.lookupChartBestRecord(chartEntry)).toBeUndefined();
  });

  test('answers by the hashes the load kept with the chart at once, without hashing it', () => {
    const service = records(library({ 'a.bms': 'abc' }));
    service.chartBestRecords.set('lr2:path:a.bms', { lamp: 'EASY' });
    service.chartBestRecords.set(`lr2:sha256:${ABC_SHA256}`, { lamp: 'HARD' });
    const chartEntry = chart('a');
    seedChartFileHashes(chartEntry.chart, { sha256: ABC_SHA256, md5: ABC_MD5 });
    expect(service.lookupChartBestRecord(chartEntry)?.lamp).toBe('HARD');
    expect(service.peekChartBestRecord(chartEntry)?.lamp).toBe('HARD');
    expect(hashChart).not.toHaveBeenCalled();
  });
});

describe('RecordsService records of charts not read yet', () => {
  test('reads no chart that has no record, and one that has once', () => {
    stubStorage();
    const read = vi.fn<(id: string) => void>();
    const listed = (id: string, sha256: string): LibraryChart => {
      const entry = chart(id);
      const parsed = parseBMS('#BPM 120\n#4K\n#00111:01');
      const { events } = parsed;
      // A library chart unpacks its events each time they are read.
      Object.defineProperty(parsed, 'events', {
        get: () => {
          read(id);
          return events;
        },
      });
      seedChartFileHashes(parsed, { sha256, md5: ABC_MD5 });
      return { ...entry, chart: parsed };
    };
    const played = listed('played', ABC_SHA256);
    const unplayed = listed('unplayed', 'f'.repeat(64));
    const service = records(library({}));
    service.chartBestRecords.set(`lr2:v0:generic-4:sha256:${ABC_SHA256}`, { lamp: 'HARD' });
    expect(service.lookupChartBestRecord(unplayed)).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
    expect(service.lookupChartBestRecord(played)?.lamp).toBe('HARD');
    read.mockClear();
    expect(service.lookupChartBestRecord(played)?.lamp).toBe('HARD');
    expect(read).not.toHaveBeenCalled();
  });

  test('shows a Registry chart its record before and after it loads', () => {
    const ruleset: { current: RulesetId } = { current: 'lr2' };
    const service = records(library({}), ruleset);
    const row = { ...chart('a'), chart: createEmptyJSON('bms') };
    seedChartFileHashes(row.chart, { sha256: ABC_SHA256, md5: ABC_MD5 });
    seedPlaceholderChartFingerprint(row.chart, 'bmfp0:x');
    service.chartBestRecords.set(`lr2:sha256:${ABC_SHA256}`, { lamp: 'EASY' });
    expect(service.lookupChartBestRecord(row)?.lamp).toBe('EASY');
    service.chartBestRecords.set(`lr2:v0:generic-4:sha256:${ABC_SHA256}`, { lamp: 'HARD' });
    expect(service.lookupChartBestRecord(row)?.lamp).toBe('HARD');
    expect(service.peekChartBestRecord(row)?.lamp).toBe('HARD');
    ruleset.current = 'beatoraja';
    expect(service.lookupChartBestRecord(row)).toBeUndefined();
    ruleset.current = 'lr2';
    // The chart read takes the place of the listed one.
    row.chart = createEmptyJSON('bms');
    row.chart.bms.keyMode = 4;
    seedChartFileHashes(row.chart, { sha256: ABC_SHA256, md5: ABC_MD5 });
    expect(service.lookupChartBestRecord(row)?.lamp).toBe('HARD');
  });

  test('keeps one record for a course whose last stages load in a later run', () => {
    stubStorage();
    const service = records(library({}));
    const course = (stages: string) => `lr2:course:grade::${stages}`;
    const failed: RecordPlay = { ...PLAY, lamp: 'FAILED' };
    service.recordCourseResult({ key: course('v0:7:a,v0:?:b,v0:?:c'), play: failed });
    service.recordCourseResult({ key: course('v0:7:a,b,v0:?:c'), play: failed });
    expect([...service.chartBestRecords.keys()]).toEqual([course('v0:7:a,b,v0:?:c')]);
    const kept = service.recordCourseResult({ key: course('v0:7:a,b,v0:fp17:c'), play: PLAY });
    expect(kept?.previous).toMatchObject({ lamp: 'FAILED', playCount: 2 });
    expect([...service.chartBestRecords]).toEqual([
      [course('v0:7:a,b,v0:fp17:c'), expect.objectContaining({ lamp: 'HARD', playCount: 3 })],
    ]);
    // A later run that ends early goes to the same record.
    service.recordCourseResult({ key: course('v0:7:a,v0:?:b,v0:?:c'), play: failed });
    expect([...service.chartBestRecords]).toEqual([
      [course('v0:7:a,b,v0:fp17:c'), expect.objectContaining({ lamp: 'HARD', playCount: 4 })],
    ]);
    expect(service.currentRulesetRecords().get('course:grade::v0:?:a,v0:?:b,v0:?:c')?.lamp).toBe('HARD');
  });

  test('leaves a legacy course record alone when a stage played is scored in a revised way', () => {
    stubStorage();
    const service = records(library({}));
    service.chartBestRecords.set('lr2:course:grade::a,b', { lamp: 'HARD', playCount: 1 });
    service.recordCourseResult({ key: 'lr2:course:grade::v0:7:a,v0:?:b', play: { ...PLAY, lamp: 'FAILED' } });
    expect(service.chartBestRecords.get('lr2:course:grade::a,b')).toEqual({ lamp: 'HARD', playCount: 1 });
    expect(service.currentRulesetRecords().get('course:grade::v0:?:a,v0:?:b')?.lamp).toBe('FAILED');
  });
});

describe('RecordsService record peeks', () => {
  test('answers from what is hashed already and hashes nothing: by path until the chart is hashed, then by hash', async () => {
    const ruleset: { current: RulesetId } = { current: 'lr2' };
    const service = records(library({ 'a.bms': 'abc' }), ruleset);
    service.chartBestRecords.set('lr2:path:a.bms', { lamp: 'EASY' });
    service.chartBestRecords.set(`lr2:sha256:${ABC_SHA256}`, { lamp: 'HARD' });
    service.chartBestRecords.set(`beatoraja:sha256:${ABC_SHA256}`, { lamp: 'EX_HARD' });
    const chartEntry = chart('a');
    expect(service.peekChartBestRecord(chartEntry)?.lamp).toBe('EASY');
    expect(service.peekChartBestRecord(chartEntry)?.lamp).toBe('EASY');
    expect(hashChart).not.toHaveBeenCalled();
    await service.resolveChartHashes(chartEntry);
    expect(service.peekChartBestRecord(chartEntry)?.lamp).toBe('HARD');
    ruleset.current = 'beatoraja';
    expect(service.peekChartBestRecord(chartEntry)?.lamp).toBe('EX_HARD');
    expect(hashChart).toHaveBeenCalledTimes(1);
  });

  test('keeps answering by path for a chart that could not be hashed', async () => {
    const service = records(library({}));
    service.chartBestRecords.set('lr2:path:missing.bms', { lamp: 'NORMAL' });
    const chartEntry = chart('missing');
    await service.resolveChartHashes(chartEntry);
    expect(service.peekChartBestRecord(chartEntry)?.lamp).toBe('NORMAL');
    expect(hashChart).toHaveBeenCalledTimes(1);
  });
});

describe('RecordsService records a result is compared with', () => {
  const replayOf = (play: object): BeMusicReplay =>
    ({
      chart: { notes: [] },
      play: {
        rules: createReplayRules('lr2'),
        mode: 'manual',
        end: { reason: 'complete' },
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        ...play,
      },
    }) as unknown as BeMusicReplay;

  test("answers the chart's record under the play's own judge ruleset, writing and hashing nothing", async () => {
    const stored = stubStorage();
    const service = records(library({ 'a.bms': 'abc' }), { current: 'dx' });
    const chartEntry = chart('a');
    expect(service.peekPlayRecord(chartEntry, 'lr2')).toBeUndefined();
    service.chartBestRecords.set('lr2:path:a.bms', { lamp: 'EASY' });
    service.chartBestRecords.set(`lr2:sha256:${ABC_SHA256}`, { lamp: 'HARD' });
    service.chartBestRecords.set(`beatoraja:sha256:${ABC_SHA256}`, { lamp: 'EX_HARD' });
    expect(service.peekPlayRecord(chartEntry, 'lr2')?.lamp).toBe('EASY');
    expect(hashChart).not.toHaveBeenCalled();
    await service.resolveChartHashes(chartEntry);
    expect(service.peekPlayRecord(chartEntry, 'lr2')?.lamp).toBe('HARD');
    expect(service.peekPlayRecord(chartEntry, 'beatoraja')?.lamp).toBe('EX_HARD');
    expect(service.peekPlayRecord(chartEntry, 'plugout')).toBeUndefined();
    // A result that names no ruleset is LR2's, as a replay's is.
    expect(service.peekPlayRecord(chartEntry, undefined)?.lamp).toBe('HARD');
    expect(stored.size).toBe(0);
    expect(service.chartBestRecords.size).toBe(3);
  });

  test('answers the slot the options of the play record in', () => {
    const service = records(library({}));
    service.chartBestRecords.set('lr2:path:a.bms', { lamp: 'HARD', exScore: 90 });
    service.chartBestRecords.set('lr2:d-battle:path:a.bms', { lamp: 'EASY' });
    const chartEntry = chart('a');
    expect(service.peekPlayRecord(chartEntry, 'lr2', replayOf({}))?.lamp).toBe('HARD');
    expect(
      service.peekPlayRecord(
        chartEntry,
        'lr2',
        replayOf({ battle: { mode: 'D-BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } } }),
      )?.lamp,
    ).toBe('EASY');
  });

  test('answers the records LR2 keeps apart, and the hashes, as far as they are known', async () => {
    const service = records(library({ 'a.bms': 'abc' }));
    const chartEntry = chart('a');
    expect(service.separateLampRecords(chartEntry)).toBeUndefined();
    service.chartBestRecords.set('lr2:path:a.bms', { lamp: 'HARD' });
    expect(service.separateLampRecords(chartEntry)).toBeUndefined();
    service.chartBestRecords.set('lr2:d-battle:path:a.bms', { lamp: 'EASY' });
    service.chartBestRecords.set('beatoraja:extra:path:a.bms', { lamp: 'EASY' });
    expect(service.separateLampRecords(chartEntry)).toEqual({ 'd-battle': { lamp: 'EASY' } });
    expect(service.peekChartHashes(chartEntry)).toBeUndefined();
    expect(hashChart).not.toHaveBeenCalled();
    await service.resolveChartHashes(chartEntry);
    expect(service.peekChartHashes(chartEntry)).toMatchObject({ md5: ABC_MD5, sha256: ABC_SHA256 });
  });

  test("answers a course's record by either hash its replay names the stages by", () => {
    const service = records(library({}));
    const stage = { sha256: 'a'.repeat(64), md5: '1'.repeat(32) };
    const courseOf = (stages: object[], kind = 'grade'): LibraryCourse =>
      ({
        id: 'dan#0',
        definition: { name: 'Dan', kind, stages, constraints: ['grade'], trophies: [], release: true },
        stages: [{ title: 'a', chart: chart('a') }],
        playable: true,
      }) as unknown as LibraryCourse;
    expect(service.peekCourseRecord(courseOf([stage]), 'lr2')).toBeUndefined();
    service.chartBestRecords.set(`lr2:course:grade:grade:${stage.md5}`, { lamp: 'EASY' });
    expect(service.peekCourseRecord(courseOf([{ md5: stage.md5 }]), 'lr2')?.lamp).toBe('EASY');
    expect(service.peekCourseRecord(courseOf([stage]), 'lr2')?.lamp).toBe('EASY');
    expect(service.peekCourseRecord(courseOf([stage]), 'beatoraja')).toBeUndefined();
    expect(service.peekCourseRecord(courseOf([{ sha256: stage.sha256 }]), 'lr2')).toBeUndefined();
    service.chartBestRecords.set(`lr2:course:grade:grade:${stage.sha256}`, { lamp: 'HARD' });
    expect(service.peekCourseRecord(courseOf([stage]), 'lr2')?.lamp).toBe('HARD');
    // A NONSTOP course keeps a record per placement.
    service.chartBestRecords.set(`lr2:course:nonstop:grade:${stage.sha256}::lr2`, { lamp: 'NORMAL' });
    expect(service.peekCourseRecord(courseOf([stage], 'nonstop'), 'lr2', 'lr2')?.lamp).toBe('NORMAL');
    expect(service.peekCourseRecord(courseOf([stage], 'nonstop'), 'lr2', 'intended')).toBeUndefined();
  });
});

describe('RecordsService record latches', () => {
  test('records a play under the key latched at its start, once, and keeps the records for the next visit', () => {
    const stored = stubStorage();
    const service = records(library({}));
    service.activePlayRecordKey = 'lr2:path:a.bms';
    service.recordActivePlay(PLAY);
    expect(service.activePlayRecordKey).toBeUndefined();
    expect(service.chartBestRecords.get('lr2:path:a.bms')).toEqual({
      ...PLAY,
      playCount: 1,
      clearCount: 1,
      lastPlayedAtMs: NOW,
    });
    // The latch is spent: the same result recorded again (a second result screen) changes nothing.
    service.recordActivePlay({ ...PLAY, exScore: 200 });
    expect(service.chartBestRecords.get('lr2:path:a.bms')?.exScore).toBe(100);

    expect(stored.has('be-music.chart-best-records')).toBe(true);
    expect(records(library({})).chartBestRecords.get('lr2:path:a.bms')).toEqual({
      ...PLAY,
      playCount: 1,
      clearCount: 1,
      lastPlayedAtMs: NOW,
    });
  });

  test('records nothing for a play that latched no key (AUTO, a replay, another tempo)', () => {
    const stored = stubStorage();
    const service = records(library({}));
    expect(service.recordActivePlay(PLAY)).toBeUndefined();
    expect(service.recordActiveCourseStage(PLAY)).toBeUndefined();
    expect(service.chartBestRecords.size).toBe(0);
    expect(stored.size).toBe(0);
  });

  test("folds a course stage into its chart's record as LR2 does, under the stage's latched key, once", () => {
    stubStorage();
    const service = records(library({}));
    service.chartBestRecords.set('lr2:path:a.bms', {
      lamp: 'EASY',
      exScore: 80,
      maxCombo: 60,
      missCount: 5,
      playCount: 2,
    });
    service.activeStageRecordKey = 'lr2:path:a.bms';
    // It hands back the record as it was before the stage.
    expect(service.recordActiveCourseStage(PLAY)).toEqual({
      previous: { lamp: 'EASY', exScore: 80, maxCombo: 60, missCount: 5, playCount: 2 },
    });
    expect(service.activeStageRecordKey).toBeUndefined();
    // The stage keeps the chart's lamp and play count, and takes the better EX score, combo and BP.
    expect(service.chartBestRecords.get('lr2:path:a.bms')).toEqual({
      lamp: 'EASY',
      exScore: 100,
      maxCombo: 60,
      missCount: 3,
      playCount: 2,
      lastPlayedAtMs: NOW,
    });
    service.recordActiveCourseStage({ ...PLAY, exScore: 300 });
    expect(service.chartBestRecords.get('lr2:path:a.bms')?.exScore).toBe(100);
  });

  test("records an assisted play by its ruleset's policy: lamp only, limited, or nothing", () => {
    stubStorage();
    const service = records(library({}));
    const previous = { lamp: 'EASY' as const, exScore: 80, maxCombo: 60, missCount: 5, playCount: 2 };
    const assisted = (play: object): BeMusicReplay =>
      ({
        chart: { notes: [] },
        play: {
          rules: createReplayRules('lr2'),
          mode: 'manual',
          end: { reason: 'complete' },
          autoScratch: { p1: false, p2: false },
          gauge: { p1: 'GROOVE' },
          ...play,
        },
      }) as unknown as BeMusicReplay;
    // beatoraja: H-RANDOM is LIGHT_ASSIST, so a HARD clear is LIGHT ASSIST EASY and the score fields stay.
    service.chartBestRecords.set('beatoraja:path:a.bms', previous);
    service.activePlayRecordKey = 'beatoraja:path:a.bms';
    service.recordActivePlay(PLAY, assisted({ randomLane: { p1: 'H-RANDOM' }, rules: createReplayRules('beatoraja') }));
    expect(service.chartBestRecords.get('beatoraja:path:a.bms')).toEqual({
      ...previous,
      playCount: 3,
      clearCount: 1,
      lastPlayedAtMs: NOW,
    });
    // LR2: AUTO SCRATCH caps the lamp at EASY.
    service.activePlayRecordKey = 'lr2:path:b.bms';
    service.recordActivePlay(PLAY, assisted({ autoScratch: { p1: true, p2: false } }));
    expect(service.chartBestRecords.get('lr2:path:b.bms')).toEqual({
      lamp: 'EASY',
      playCount: 1,
      clearCount: 1,
      lastPlayedAtMs: NOW,
      // Op 142: cleared with AUTO SCRATCH.
      lr2ClearOptions: 1 << 24,
    });
    // LR2 D-BATTLE keeps its own lamp slot.
    service.activePlayRecordKey = 'lr2:path:c.bms';
    service.recordActivePlay(
      PLAY,
      assisted({ battle: { mode: 'D-BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } } }),
    );
    expect(service.chartBestRecords.get('lr2:d-battle:path:c.bms')).toEqual({
      lamp: 'HARD',
      playCount: 1,
      clearCount: 1,
      lastPlayedAtMs: NOW,
    });
    expect(service.chartBestRecords.has('lr2:path:c.bms')).toBe(false);
    // That-Which-Must-Not-Be-Named's BATTLE saves nothing.
    service.activePlayRecordKey = 'dx:path:d.bms';
    expect(
      service.recordActivePlay(
        PLAY,
        assisted({
          battle: { mode: 'BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
          rules: createReplayRules('dx'),
        }),
      ),
    ).toBeUndefined();
    expect(service.chartBestRecords.has('dx:path:d.bms')).toBe(false);
    // An assisted course stage writes nothing into its chart's record.
    service.activeStageRecordKey = 'lr2:path:e.bms';
    service.recordActiveCourseStage(PLAY, assisted({ autoScratch: { p1: true, p2: false } }));
    expect(service.chartBestRecords.has('lr2:path:e.bms')).toBe(false);
  });

  test('records a play given up under the key it took, once its replay is there', () => {
    stubStorage();
    const service = records(library({}));
    service.activePlayRecordKey = 'lr2:path:a.bms';
    const key = service.takeActivePlayRecordKey();
    expect(service.activePlayRecordKey).toBeUndefined();
    service.recordPlayUnder(key!, { ...PLAY, lamp: 'FAILED' });
    expect(service.chartBestRecords.get('lr2:path:a.bms')).toEqual({
      ...PLAY,
      lamp: 'FAILED',
      playCount: 1,
      failCount: 1,
      lastPlayedAtMs: NOW,
    });
  });

  test("keeps a course run's record when the run keeps one", () => {
    stubStorage();
    const service = records(library({}));
    service.recordCourseResult(undefined);
    expect(service.chartBestRecords.size).toBe(0);
    service.recordCourseResult({ key: 'lr2:course:abc', play: PLAY });
    service.recordCourseResult({ key: 'lr2:course:abc', play: { ...PLAY, lamp: 'EASY', exScore: 150 } });
    expect(service.chartBestRecords.get('lr2:course:abc')).toEqual({
      lamp: 'HARD',
      exScore: 150,
      maxCombo: 50,
      missCount: 3,
      playCount: 2,
      clearCount: 2,
      lastPlayedAtMs: NOW,
    });
  });
});

describe('RecordsService player totals', () => {
  const played = (over: object = {}) => ({
    score: { ...createEmptyScore(10), perfect: 6, great: 2, bad: 1, poor: 1, emptyPoor: 1, exScore: 14 },
    judgments: [],
    cleared: true,
    playSeconds: 90.5,
    judgeRuleset: 'lr2',
    replay: {
      play: {
        autoScratch: { p1: false, p2: false },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
        gauge: { p1: 'GROOVE' },
      },
    } as unknown as BeMusicReplay,
    ...over,
  });

  test('counts each play once, and keeps the totals for the next visit', () => {
    const storage = stubStorage();
    const service = records(library({}));
    const result = played();
    service.countPlay(result);
    // The same result shown again (its course's or a second result screen).
    service.countPlay(result);
    service.countPlay(played({ cleared: false }));
    expect(service.playerTotals).toMatchObject({
      plays: 2,
      clears: 1,
      fails: 1,
      judgments: { perfect: 12, great: 4, good: 0, bad: 2, poor: 2, emptyPoor: 2 },
      playSeconds: 180,
    });
    stubStorage(Object.fromEntries(storage));
    expect(records(library({})).playerTotals).toEqual(service.playerTotals);
  });

  test('counts a course as one play, its stages by their judgments and time', () => {
    stubStorage();
    const service = records(library({}));
    service.countPlay(played(), 'course-stage');
    service.countPlay(played({ cleared: false }), 'course-stage');
    expect(service.playerTotals).toMatchObject({ plays: 0, clears: 0, fails: 0, playSeconds: 180 });
    service.countCourseRun(false);
    expect(service.playerTotals).toMatchObject({ plays: 1, clears: 0, fails: 1, judgments: { perfect: 12 } });
  });

  test.each([
    ['a practice play', { practice: true }],
    ['a replay', { fromReplay: true }],
    [
      'an AUTO play',
      {
        replay: {
          play: {
            autoScratch: { p1: false, p2: false },
            gauge: { p1: 'GROOVE' },
            mode: 'auto',
            rules: createReplayRules('lr2'),
            end: { reason: 'complete' },
          },
        },
      },
    ],
    [
      'a play that saves nothing',
      {
        judgeRuleset: 'dx',
        replay: {
          play: {
            autoScratch: { p1: false, p2: false },
            gauge: { p1: 'GROOVE' },
            mode: 'manual',
            end: { reason: 'complete' },
            battle: { mode: 'BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
            rules: createReplayRules('dx'),
          },
        },
      },
    ],
  ])('leaves %s out', (_what, over) => {
    stubStorage();
    const service = records(library({}));
    service.countPlay(played(over));
    expect(service.playerTotals).toEqual(EMPTY_PLAYER_TOTALS);
  });

  test('counts a play at another tempo, as LR2 does', () => {
    stubStorage();
    const service = records(library({}));
    service.countPlay(
      played({
        replay: {
          play: {
            autoScratch: { p1: false, p2: false },
            mode: 'manual',
            rules: createReplayRules('lr2'),
            end: { reason: 'complete' },
            gauge: { p1: 'GROOVE' },
            tempo: 0.8,
          },
        },
      }),
    );
    expect(service.playerTotals.plays).toBe(1);
  });
});

describe('RecordsService dan ranks', () => {
  test('keeps the highest dan per key mode, persists it, and lists the current ruleset’s', () => {
    const storage = stubStorage();
    const ruleset: { current: RulesetId } = { current: 'lr2' };
    const service = records(library({}), ruleset);
    expect(service.currentDanRanks()).toEqual([]);
    expect(service.recordDanRank(undefined)).toBeUndefined();
    expect(service.recordDanRank({ key: 'lr2:7', rank: 'dan-7' })).toEqual({ previous: undefined });
    expect(service.recordDanRank({ key: 'lr2:7', rank: 'dan-3' })).toEqual({ previous: 'dan-7' });
    service.recordDanRank({ key: 'lr2:14', rank: 'dan-1' });
    service.recordDanRank({ key: 'beatoraja:7', rank: 'insane-2' });
    expect(service.currentDanRanks()).toEqual([
      { keyMode: 7, rank: 'dan-7', label: '七段' },
      { keyMode: 14, rank: 'dan-1', label: '初段' },
    ]);
    ruleset.current = 'beatoraja';
    expect(service.currentDanRanks()).toEqual([{ keyMode: 7, rank: 'insane-2', label: '発狂二段' }]);
    // A reload reads the ranks back.
    stubStorage(Object.fromEntries(storage));
    expect(records(library({}), ruleset).currentDanRanks()).toEqual([
      { keyMode: 7, rank: 'insane-2', label: '発狂二段' },
    ]);
  });
});

describe('RecordsService in several tabs', () => {
  const played = (cleared: boolean) => ({
    score: { ...createEmptyScore(10), perfect: 6, great: 2, exScore: 14 },
    judgments: [],
    cleared,
    playSeconds: 60,
    judgeRuleset: 'lr2',
    replay: {
      play: {
        autoScratch: { p1: false, p2: false },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
        gauge: { p1: 'GROOVE' },
      },
    } as unknown as BeMusicReplay,
  });

  test("keeps the records of every tab, and merges the plays of one chart into the other tab's record", () => {
    stubStorage();
    const first = records(library({}));
    const second = records(library({}));
    first.recordPlayUnder('lr2:path:a.bms', PLAY);
    expect(second.recordPlayUnder('lr2:path:b.bms', PLAY)).toEqual({ previous: undefined });
    // The record a play is compared with is the other tab's.
    const { previous } = second.recordPlayUnder('lr2:path:a.bms', { ...PLAY, lamp: 'EASY', exScore: 150 })!;
    expect(previous).toMatchObject({ lamp: 'HARD', exScore: 100, playCount: 1 });
    first.activeStageRecordKey = 'lr2:path:b.bms';
    first.recordActiveCourseStage({ ...PLAY, maxCombo: 80 });
    first.recordCourseResult({ key: 'lr2:course:abc', play: PLAY });
    const kept = records(library({})).chartBestRecords;
    expect([...kept.keys()].sort()).toEqual(['lr2:course:abc', 'lr2:path:a.bms', 'lr2:path:b.bms']);
    expect(kept.get('lr2:path:a.bms')).toMatchObject({ lamp: 'HARD', exScore: 150, playCount: 2 });
    expect(kept.get('lr2:path:b.bms')).toMatchObject({ maxCombo: 80, playCount: 1 });
    expect(first.chartBestRecords).toEqual(kept);
  });

  test('adds up the totals of every tab and keeps the highest dan of each key mode', () => {
    stubStorage();
    const first = records(library({}));
    const second = records(library({}));
    first.countPlay(played(true));
    second.countPlay(played(false));
    second.countCourseRun(true);
    first.countPlay(played(true));
    expect(records(library({})).playerTotals).toMatchObject({
      plays: 4,
      clears: 3,
      fails: 1,
      judgments: { perfect: 18, great: 6 },
      playSeconds: 180,
    });
    first.recordDanRank({ key: 'lr2:7', rank: 'dan-5' });
    expect(second.recordDanRank({ key: 'lr2:7', rank: 'dan-3' })).toEqual({ previous: 'dan-5' });
    second.recordDanRank({ key: 'lr2:14', rank: 'dan-2' });
    first.recordDanRank({ key: 'lr2:7', rank: 'dan-6' });
    expect([...records(library({})).danRanks]).toEqual([
      ['lr2:7', 'dan-6'],
      ['lr2:14', 'dan-2'],
    ]);
  });

  test("shows the other tab's records, ranks and totals once its writes are announced", () => {
    stubStorage();
    const first = records(library({}));
    const second = records(library({}));
    const map = second.chartBestRecords;
    second.chartBestRecords.set('lr2:path:other.bms', { lamp: 'EASY' });
    second.recordPlayUnder('lr2:path:other.bms', PLAY);
    expect(second.lookupChartBestRecord(chart('a'))).toBeUndefined();
    expect(second.currentDanRanks()).toEqual([]);
    // The same number of records under other keys.
    first.takeOtherTabs();
    first.chartBestRecords.delete('lr2:path:other.bms');
    first.recordPlayUnder('lr2:path:a.bms', PLAY);
    first.recordDanRank({ key: 'lr2:7', rank: 'dan-5' });
    first.countPlay(played(true));
    second.takeOtherTabs();
    expect(second.chartBestRecords).toBe(map);
    expect(second.lookupChartBestRecord(chart('a'))).toMatchObject({ lamp: 'HARD' });
    expect(second.currentDanRanks()).toMatchObject([{ keyMode: 7, rank: 'dan-5' }]);
    expect(second.playerTotals.plays).toBe(1);
  });

  test('waits for its turn to store what it kept, and stores it at once when the page is put away', () => {
    const stored = stubStorage();
    const waiting: string[] = [];
    neverMyTurn((name) => waiting.push(name));
    const service = records(library({}));
    service.recordPlayUnder('lr2:path:a.bms', PLAY);
    service.recordDanRank({ key: 'lr2:7', rank: 'dan-5' });
    service.countPlay(played(true));
    expect(service.chartBestRecords.size).toBe(1);
    expect(new Set(waiting).size).toBe(3);
    expect(stored.size).toBe(0);
    flushSharedStores();
    expect([...stored.keys()].sort()).toEqual(waiting.sort());
    const reopened = records(library({}));
    expect(reopened.chartBestRecords.size).toBe(1);
    expect(reopened.danRanks.size).toBe(1);
    expect(reopened.playerTotals.plays).toBe(1);
  });

  test('counts a play that waits for its turn once, also when a text that cannot be read is stored meanwhile', () => {
    const stored = stubStorage();
    neverMyTurn();
    const service = records(library({}));
    service.countPlay(played(true));
    stored.set(PLAYER_TOTALS_STORAGE_KEY, '{"version":99}');
    service.takeOtherTabs();
    flushSharedStores();
    expect(service.playerTotals.plays).toBe(1);
  });

  test('brings back no record another tab cleared, and keeps its own over a store it cannot read', () => {
    const stored = stubStorage();
    const first = records(library({}));
    first.recordPlayUnder('lr2:path:a.bms', PLAY);
    first.countPlay(played(true));
    stored.clear();
    first.recordPlayUnder('lr2:path:b.bms', PLAY);
    first.countPlay(played(true));
    expect([...records(library({})).chartBestRecords.keys()]).toEqual(['lr2:path:b.bms']);
    expect(records(library({})).playerTotals.plays).toBe(1);
    // The records of another revision of the player.
    for (const key of stored.keys()) stored.set(key, '{"version":99}');
    first.recordPlayUnder('lr2:path:c.bms', PLAY);
    first.countPlay(played(true));
    expect([...first.chartBestRecords.keys()]).toEqual(['lr2:path:b.bms', 'lr2:path:c.bms']);
    expect(first.playerTotals.plays).toBe(2);
    // They stay for the player that wrote them.
    expect(new Set(stored.values())).toEqual(new Set(['{"version":99}']));
  });

  /** A play of each kind the three documents hold. */
  const playOfEach = (service: RecordsService): void => {
    service.recordPlayUnder('lr2:path:a.bms', PLAY);
    service.recordDanRank({ key: 'lr2:7', rank: 'dan-5' });
    service.countPlay(played(true));
  };

  test.each([CHART_BEST_RECORDS_STORAGE_KEY, DAN_RANKS_STORAGE_KEY, PLAYER_TOTALS_STORAGE_KEY] as const)(
    'leaves the %s of a newer player as it is, and keeps the visit in memory',
    (key) => {
      const { version, firstStable } = LOCAL_STORAGE[key].document;
      const newer = JSON.stringify({ version: Math.max(version + 1, firstStable), records: {} });
      const stored = stubStorage({ [key]: newer });
      const service = records(library({}));
      playOfEach(service);
      flushSharedStores();
      expect(stored.get(key)).toBe(newer);
      expect(stored.size).toBe(3);
      expect([service.chartBestRecords.size, service.danRanks.size, service.playerTotals.plays]).toEqual([1, 1, 1]);
    },
  );

  test('replaces the best records of a version from before versions started at 0', () => {
    const stored = stubStorage({ [CHART_BEST_RECORDS_STORAGE_KEY]: '{"version":3,"records":{}}' });
    playOfEach(records(library({})));
    expect(JSON.parse(stored.get(CHART_BEST_RECORDS_STORAGE_KEY)!)).toMatchObject({ version: 0 });
  });
});
