import type { BestRecord } from '@be-music/player-engine/records';
import { clearLampRank } from '@be-music/player-engine/ruleset';
import type { LibraryChart, LibraryFolder } from '@be-music/player-scene-model';
import type { CatalogEntry } from '@be-music/registry-schema';
import { describe, expect, test, vi } from 'vite-plus/test';
import { playerText } from '../player-copy.ts';
import { OvertakenSeen } from './overtaken-seen.ts';
import { LIST_RETRY_MS, RetryLaterError, type ListPage } from './paged-list.ts';
import { RegistryCatalogCharts } from './registry-catalog-charts.ts';
import type { OfferedEntry } from './registry-offer.ts';
import {
  MAX_UNMOVED_PAGES,
  RIVAL_LISTS_FRESH_MS,
  nearChartNote,
  overtakenNote,
  RivalCharts,
  rivalChartNote,
  rivalChartStands,
  rivalLabels,
  rowName,
} from './rival-charts.ts';
import { ScoreboardCaches } from './scoreboard-caches.ts';
import { NotARivalError, type NearChart, type NearTarget, type Rival, type RivalChart } from './scoreboard-lists.ts';

const HARD = clearLampRank('HARD');
const item = (id: string, mine: number | null, theirs: number): RivalChart => ({
  chartFingerprint: id,
  title: id,
  noteCount: 1000,
  judgmentCount: 1000,
  mine: mine === null ? null : { exScore: mine, clearLamp: HARD },
  rival: { exScore: theirs, clearLamp: HARD },
});
const nearItem = (id: string, exScore: number, near: NearTarget): NearChart => ({
  chartFingerprint: id,
  title: id,
  noteCount: 1000,
  mine: { exScore, clearLamp: clearLampRank('FAILED') },
  near,
});
const uuid = (n: number) => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;
const offer = (n: number, chartFingerprint: string): OfferedEntry => ({
  issuer: 'https://registry.example',
  entry: {
    releaseId: uuid(n),
    distributionId: uuid(200 + n),
    trackId: uuid(300 + n),
    publisher: { id: uuid(400), name: 'Publisher', kind: 'artist' },
    title: `Offered ${n}`,
    artist: 'Artist',
    manifestURL: `https://registry.example/v0/releases/${uuid(n)}/manifest`,
    manifestDigest: 'a'.repeat(64),
    charts: [
      {
        chartId: uuid(100 + n),
        format: 'bms',
        title: `Offered ${n}`,
        sourcePath: 'a.bms',
        sha256: 'a'.repeat(64),
        md5: 'b'.repeat(32),
        chartFingerprint,
        mode: '7',
        requiredCapabilities: ['bms'],
      },
    ],
  } as CatalogEntry,
});

describe('rivalLabels', () => {
  test('tells rivals of one name apart by their handles', () => {
    const rivals = [
      { handle: 'a', displayName: 'Same' },
      { handle: 'b', displayName: 'Same' },
      { handle: 'c', displayName: 'Other' },
      { handle: 'd', displayName: ' ' },
      { handle: 'e', displayName: 'Same (@a)' },
    ];
    const labels = rivalLabels(rivals);
    expect(labels.slice(1, 4)).toEqual(['Same (@b)', 'Other', '@d']);
    expect(new Set(labels).size).toBe(rivals.length);
  });
});

describe('rivalChartStands', () => {
  test("drops what the device's own record disproves", () => {
    const cleared: BestRecord = { lamp: 'EASY', exScore: 900 };
    expect(rivalChartStands('rival-cleared', item('a', null, 800), undefined)).toBe(true);
    expect(rivalChartStands('rival-cleared', item('a', null, 800), { lamp: 'FAILED' })).toBe(true);
    expect(rivalChartStands('rival-cleared', item('a', null, 800), cleared)).toBe(false);
    expect(rivalChartStands('behind', item('a', 700, 800), cleared)).toBe(false);
    expect(rivalChartStands('behind', item('a', 700, 800), { lamp: 'EASY', exScore: 600 })).toBe(true);
    expect(rivalChartStands('overtaken', item('a', 700, 800), cleared)).toBe(false);
    expect(rivalChartStands('overtaken', item('a', 700, 800), { lamp: 'EASY', exScore: 800 })).toBe(false);
    expect(rivalChartStands('overtaken', item('a', 700, 800), undefined)).toBe(true);
    expect(rivalChartStands('close', item('a', 790, 800), cleared)).toBe(false);
    expect(rivalChartStands('close', item('a', 790, 800), { lamp: 'EASY', exScore: 820 })).toBe(true);
    expect(rivalChartStands('recent', item('a', 700, 800), cleared)).toBe(true);
  });

  test('measures how close two scores are by the judgments, as the Scoreboard does', () => {
    // 30 points apart: 1.5 % of the 2,000 that 1,000 notes come to, and 0.75 % of the 4,000 when each is judged twice.
    const record: BestRecord = { lamp: 'EASY', exScore: 770 };
    expect(rivalChartStands('close', item('a', 770, 800), record)).toBe(false);
    expect(rivalChartStands('close', { ...item('a', 770, 800), judgmentCount: 2000 }, record)).toBe(true);
  });
});

describe('rivalChartNote', () => {
  test("says the rival's lamp and who leads by how much", () => {
    expect(rivalChartNote(item('a', null, 800), undefined)).toBe('HARD');
    expect(rivalChartNote(item('a', 776, 800), undefined)).toBe('HARD -24');
    expect(rivalChartNote(item('a', 776, 800), { lamp: 'EASY', exScore: 812 })).toBe('HARD +12');
    expect(rivalChartNote(item('a', 800, 800), undefined)).toBe('HARD ±0');
  });
});

describe('rowName', () => {
  test('cuts only a name too wide for a row', () => {
    expect(rowName('Ann')).toBe('Ann');
    expect(rowName('sixteen letters!')).toBe('sixteen letters!');
    expect(rowName('seventeen letters')).toBe('seventeen lette…');
    expect(rowName('八文字までは全部出す')).toBe('八文字までは全…');
    expect(rowName('八文字は全部出す')).toBe('八文字は全部出す');
  });
});

describe('overtakenNote', () => {
  test('says who leads by how much, and what is new since the folder was last opened', () => {
    const passed = { ...item('a', 776, 800), rival: { exScore: 800, clearLamp: HARD, displayName: 'Ann' }, at: 10 };
    const note = playerText().selectCategories.overtakenBy('Ann', 24);
    expect(overtakenNote(passed, undefined, undefined)).toBe(note);
    expect(overtakenNote(passed, undefined, 10)).toBe(note);
    expect(overtakenNote(passed, undefined, 9)).toBe(`NEW · ${note}`);
    expect(overtakenNote(passed, { lamp: 'EASY', exScore: 790 }, undefined)).toBe(
      playerText().selectCategories.overtakenBy('Ann', 10),
    );
  });
});

describe('nearChartNote', () => {
  const copy = playerText().selectCategories;

  test('rounds the gauge up, and ends with a clear on this device', () => {
    const failed = nearItem('a', 900, { kind: 'clear', gauge: 3.2 });
    expect(nearChartNote(failed, undefined)).toBe(copy.nearClear(4));
    expect(nearChartNote(failed, { lamp: 'FAILED' })).toBe(copy.nearClear(4));
    expect(nearChartNote(failed, { lamp: 'EASY' })).toBeUndefined();
    expect(nearChartNote(nearItem('a', 900, { kind: 'clear', gauge: 4.000000001 }), undefined)).toBe(copy.nearClear(4));
  });

  test('counts in what this device already added to the score', () => {
    const behind = nearItem('a', 900, { kind: 'rank', rank: 11, points: 8 });
    expect(nearChartNote(behind, { lamp: 'EASY', exScore: 850 })).toBe(copy.nearPlace(11, 8));
    expect(nearChartNote(behind, { lamp: 'EASY', exScore: 903 })).toBe(copy.nearPlace(11, 5));
    expect(nearChartNote(behind, { lamp: 'EASY', exScore: 908 })).toBeUndefined();
  });
});

describe('RivalCharts', () => {
  interface Read {
    key: string;
    cursor: string | undefined;
    resolve: (page: ListPage<RivalChart | NearChart>) => void;
    reject: (error: Error) => void;
  }

  async function harness(options: { rivals?: Rival[]; offers?: Map<string, OfferedEntry> | undefined } = {}) {
    let now = 1_000_000;
    const state = {
      ruleset: 'lr2',
      charts: ['mine', 'cleared'].map((id) => ({ id, title: id, totalNotes: 1000 }) as LibraryChart),
      records: {} as Record<string, BestRecord>,
      rivals: options.rivals ?? [{ handle: 'a', displayName: 'Ann' }],
    };
    const reads: Read[] = [];
    const relist = vi.fn();
    const readRivals = vi.fn(async () => state.rivals);
    const readOffers = vi.fn(async () => ('offers' in options ? options.offers : new Map<string, OfferedEntry>()));
    const catalog = new RegistryCatalogCharts(vi.fn());
    const rivals = new RivalCharts({
      caches: new ScoreboardCaches(),
      catalog,
      charts: () => state.charts,
      ruleset: () => state.ruleset,
      bestRecord: ({ id }) => state.records[id],
      relist,
      warn: vi.fn(),
      now: () => now,
      readRivals,
      readOffers,
      readCharts: ({ handle, view, cursor }) =>
        new Promise((resolve, reject) =>
          reads.push({ key: `${handle}:${view}`, cursor, resolve: resolve as Read['resolve'], reject }),
        ),
      readOvertaken: ({ cursor }) =>
        new Promise((resolve, reject) =>
          reads.push({ key: 'overtaken', cursor, resolve: resolve as Read['resolve'], reject }),
        ),
      readNear: ({ cursor }) =>
        new Promise((resolve, reject) =>
          reads.push({ key: 'near', cursor, resolve: resolve as Read['resolve'], reject }),
        ),
      seen: new OvertakenSeen(() => undefined),
      // The fake library's fingerprints are its ids.
      find: async (charts, wanted) =>
        new Map(
          wanted.flatMap(({ chartFingerprint }) => {
            const chart = charts.find(({ id }) => id === chartFingerprint);
            return chart === undefined ? [] : [[chartFingerprint, chart] as const];
          }),
        ),
    });
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    const view = (index: number, rival = 0): LibraryFolder => rivals.folders()[rival]!.folders![index]!;
    const focus = (folder: LibraryFolder) => rivals.focused({ kind: 'folder', folder });
    rivals.setPlayer('me');
    await flush();
    return {
      rivals,
      state,
      reads,
      relist,
      readRivals,
      readOffers,
      catalog,
      flush,
      view,
      focus,
      wait: (ms: number) => (now += ms),
      open: (index: number) => rivals.more(view(index).moreId!),
    };
  }

  test('lists a folder per rival, and none signed out or under an unranked ruleset', async () => {
    const h = await harness({
      rivals: [
        { handle: 'b', displayName: 'Bee' },
        { handle: 'a', displayName: 'Ann' },
      ],
    });
    const copy = playerText().selectCategories;
    expect(h.rivals.folders().map(({ label }) => label)).toEqual(['Bee', 'Ann']);
    expect(h.rivals.folders()[0]!.folders!.map(({ label }) => label)).toEqual([
      copy.rivalBehind,
      copy.rivalClose,
      copy.rivalCleared,
      copy.rivalRecent,
    ]);
    // Nothing is read before a folder is opened.
    expect(h.reads).toHaveLength(0);
    h.state.ruleset = 'plugout';
    expect(h.rivals.folders()).toEqual([]);
    h.state.ruleset = 'lr2';
    h.rivals.setPlayer(undefined);
    expect(h.rivals.folders()).toEqual([]);
  });

  test('keeps the rivals read last, whichever answer comes last', async () => {
    const h = await harness();
    const answers: ((rivals: Rival[]) => void)[] = [];
    h.readRivals.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    h.wait(RIVAL_LISTS_FRESH_MS);
    h.rivals.setPlayer('me');
    // The rival ended it meanwhile: opening their folder says so, and the rivals are read again.
    h.open(0);
    h.reads[0]!.reject(new NotARivalError());
    await h.flush();
    expect(answers).toHaveLength(2);
    answers[1]!([]);
    await h.flush();
    answers[0]!([{ handle: 'a', displayName: 'Ann' }]);
    await h.flush();
    expect(h.rivals.folders()).toEqual([]);
  });

  test('reads a list as its folder opens: the library’s rows, the Registry’s to try, and how many cannot be played', async () => {
    const h = await harness({ offers: new Map([['offered', offer(1, 'offered')]]) });
    expect(h.open(0)).toBe(true);
    expect(h.view(0).loading).toBeDefined();
    h.reads[0]!.resolve({ items: [item('mine', 700, 710), item('offered', 1, 20), item('nowhere', 1, 30)] });
    await h.flush();
    expect(h.readOffers).toHaveBeenCalledWith(['offered', 'nowhere']);
    const folder = h.view(0);
    expect(folder.charts.map(({ id }) => id)).toEqual(['mine', expect.stringContaining(uuid(101))]);
    expect(folder.charts[1]).toMatchObject({ availability: 'trial' });
    expect(folder).toMatchObject({ ordered: true, count: { total: 3, playable: 2 } });
    expect(folder.chartNotes!.get('mine')).toBe('HARD -10');
    expect(folder).not.toHaveProperty('moreId');
    // To try, not in the library.
    expect(h.catalog.charts).toEqual([]);
  });

  test('names the rival whose list is open, with their bests on it', async () => {
    const h = await harness();
    expect(h.rivals.opponentIn([])).toBeUndefined();
    expect(h.rivals.opponentIn([h.view(0)])).toBeUndefined();
    h.open(0);
    h.reads[0]!.resolve({ items: [item('mine', 700, 710)] });
    await h.flush();
    const opponent = h.rivals.opponentIn([{ label: 'Rivals', charts: [] }, h.view(0)]);
    expect(h.reads[0]!.key).toBe(`${opponent!.rival.handle}:behind`);
    expect(opponent!.bestOn('mine')).toEqual({ exScore: 710, clearLamp: HARD });
    expect(opponent!.bestOn('other')).toBeUndefined();
  });

  test('leaves out a chart cleared on this device from those only the rival cleared', async () => {
    const h = await harness();
    h.state.records.cleared = { lamp: 'EASY', exScore: 5 };
    h.open(2);
    h.reads[0]!.resolve({ items: [item('cleared', null, 900), item('mine', null, 800)] });
    await h.flush();
    expect(h.view(2).charts.map(({ id }) => id)).toEqual(['mine']);
    expect(h.view(2)).not.toHaveProperty('count');
  });

  test('says an empty list is empty, and a failed one failed, read again after a while', async () => {
    const h = await harness();
    const copy = playerText().selectCategories;
    expect(h.view(0)).not.toHaveProperty('emptyLabel');
    h.open(0);
    h.reads[0]!.resolve({ items: [] });
    h.open(1);
    h.reads[1]!.reject(new Error('down'));
    await h.flush();
    expect(h.view(0).emptyLabel).toBe(copy.nothingListed);
    expect(h.view(1).emptyLabel).toBe(copy.scoreboardUnread);
    h.open(1);
    expect(h.reads).toHaveLength(2);
    h.wait(LIST_RETRY_MS);
    h.open(1);
    expect(h.reads).toHaveLength(3);
  });

  test('asks for nothing while the Scoreboard wants to be left alone', async () => {
    const h = await harness();
    h.open(0);
    h.reads[0]!.reject(new RetryLaterError(60_000));
    await h.flush();
    h.wait(59_000);
    h.open(1);
    expect(h.reads).toHaveLength(1);
    expect(h.view(1).emptyLabel).toBe(playerText().selectCategories.scoreboardUnread);
    h.wait(1000);
    h.open(1);
    expect(h.reads).toHaveLength(2);
  });

  test('reads a few pages at most while the cursor stays where it is', async () => {
    const h = await harness();
    for (let page = 0; page < MAX_UNMOVED_PAGES + 2; page += 1) {
      h.open(0);
      h.reads[page]?.resolve({ items: [item(`none${page}`, 1, 2)], nextCursor: `c${page}` });
      await h.flush();
    }
    expect(h.reads.map(({ cursor }) => cursor)).toEqual([undefined, 'c0', 'c1']);
    h.rivals.focused({ kind: 'chart', chart: h.state.charts[0]! });
    h.open(0);
    expect(h.reads).toHaveLength(MAX_UNMOVED_PAGES + 1);
  });

  test('reads an old list, or one from before a submission, again once its folder is focused', async () => {
    const h = await harness();
    const readAll = async () => {
      h.open(0);
      h.reads.at(-1)!.resolve({ items: [item('mine', 1, 2)] });
      await h.flush();
    };
    await readAll();
    h.focus(h.view(0));
    expect(h.view(0)).not.toHaveProperty('moreId');
    h.rivals.submitted();
    // The open list stays until its folder is focused again.
    expect(h.view(0).charts).toHaveLength(1);
    h.focus(h.view(0));
    expect(h.view(0)).toMatchObject({ charts: [], moreId: expect.any(String) });
    await readAll();
    h.wait(RIVAL_LISTS_FRESH_MS);
    h.focus(h.view(0));
    expect(h.view(0).charts).toEqual([]);
  });

  test('forgets everything on signing out, an answer on its way included', async () => {
    const h = await harness({ offers: new Map([['offered', offer(1, 'offered')]]) });
    h.open(0);
    h.rivals.setPlayer(undefined);
    h.relist.mockClear();
    h.reads[0]!.resolve({ items: [item('offered', 1, 2)] });
    await h.flush();
    expect(h.relist).not.toHaveBeenCalled();
    expect(h.readOffers).not.toHaveBeenCalled();
    h.rivals.setPlayer('other');
    await h.flush();
    expect(h.view(0).charts).toEqual([]);
  });

  test('drops the folder of a player who is no longer a rival', async () => {
    const h = await harness();
    h.state.rivals = [];
    h.open(0);
    h.reads[0]!.reject(new NotARivalError());
    await h.flush();
    expect(h.rivals.folders()).toEqual([]);
  });

  test('keeps the folders as they were when the rivals cannot be read, and asks again the next time', async () => {
    const h = await harness();
    h.wait(RIVAL_LISTS_FRESH_MS);
    h.readRivals.mockRejectedValueOnce(new Error('down'));
    h.rivals.setPlayer('me');
    await h.flush();
    expect(h.rivals.folders()).toHaveLength(1);
    h.rivals.setPlayer('me');
    expect(h.readRivals).toHaveBeenCalledTimes(3);
  });

  test('finds a listed chart added to the library since', async () => {
    const h = await harness({ offers: new Map([['later', offer(1, 'later')]]) });
    h.open(0);
    h.reads[0]!.resolve({ items: [item('later', 1, 2)] });
    await h.flush();
    expect(h.view(0).charts[0]!.id).not.toBe('later');
    h.state.charts = [...h.state.charts, { id: 'later', title: 'later', totalNotes: 1000 } as LibraryChart];
    h.rivals.folders();
    await h.flush();
    expect(h.view(0).charts.map(({ id }) => id)).toEqual(['later']);
  });

  test('lists where a rival passed the player, marking what came since the folder was last opened', async () => {
    const h = await harness();
    const passed = (id: string, at: number): RivalChart => ({
      ...item(id, 700, 710),
      rival: { exScore: 710, clearLamp: HARD, displayName: 'Ann' },
      at,
    });
    const note = playerText().selectCategories.overtakenBy('Ann', 10);
    const notes = () => [...h.rivals.overtaken()!.chartNotes!.values()];
    const open = async (items: RivalChart[]) => {
      h.rivals.focused({ kind: 'folder', folder: h.rivals.overtaken()! });
      expect(h.rivals.more(h.rivals.overtaken()!.moreId!)).toBe(true);
      expect(h.reads.at(-1)!.key).toBe('overtaken');
      h.reads.at(-1)!.resolve({ items });
      await h.flush();
    };
    await open([passed('mine', 10)]);
    expect(notes()).toEqual([note]);
    h.rivals.submitted();
    await open([passed('cleared', 20), passed('mine', 10)]);
    expect(h.rivals.overtaken()!.charts.map(({ id }) => id)).toEqual(['cleared', 'mine']);
    expect(notes()).toEqual([`NEW · ${note}`, note]);
    // Taking the lead back here takes the chart out, whatever the Scoreboard has heard.
    h.state.records.cleared = { lamp: 'EASY', exScore: 711 };
    expect(notes()).toEqual([note]);
    // No rival's list: the card names the best rival.
    expect(h.rivals.opponentIn([h.rivals.overtaken()!])).toBeUndefined();

    h.state.ruleset = 'plugout';
    expect(h.rivals.overtaken()).toBeUndefined();
    h.state.ruleset = 'lr2';
    h.rivals.setPlayer(undefined);
    expect(h.rivals.overtaken()).toBeUndefined();
  });

  test('adds the goals only the Scoreboard knows after those of this device, moving none', async () => {
    const h = await harness({ rivals: [] });
    const copy = playerText().selectCategories;
    const [mine] = h.state.charts;
    const own: LibraryFolder = {
      label: copy.almostThere,
      kind: 'challenge',
      charts: [mine!],
      chartNotes: new Map([['mine', 'own note']]),
      emptyLabel: copy.nothingListed,
    };
    // Without rivals too; nothing is read before the folder is opened.
    expect(h.rivals.near(own)).toMatchObject({ label: copy.almostThere, kind: 'challenge', charts: [mine] });
    expect(h.reads).toHaveLength(0);
    h.rivals.focused({ kind: 'folder', folder: h.rivals.near(own)! });
    h.rivals.more(h.rivals.near(own)!.moreId!);
    expect(h.reads.map(({ key }) => key)).toEqual(['near']);
    h.reads[0]!.resolve({
      items: [
        nearItem('mine', 900, { kind: 'clear', gauge: 1 }),
        nearItem('cleared', 900, { kind: 'rank', rank: 2, points: 8 }),
        nearItem('nowhere', 900, { kind: 'rank', rank: 2, points: 9 }),
      ],
    });
    await h.flush();
    const folder = h.rivals.near(own)!;
    expect([...folder.chartNotes!]).toEqual([
      ['mine', 'own note'],
      ['cleared', copy.nearPlace(2, 8)],
    ]);
    expect(folder.charts.map(({ id }) => id)).toEqual(['mine', 'cleared']);
    expect(folder.count).toEqual({ total: 3, playable: 2 });
    // Nothing played on this device: the Scoreboard's alone.
    expect(h.rivals.near(undefined)!.charts.map(({ id }) => id)).toEqual(['mine', 'cleared']);

    h.state.ruleset = 'plugout';
    expect(h.rivals.near(own)).toBe(own);
    h.state.ruleset = 'lr2';
    h.rivals.setPlayer(undefined);
    expect(h.rivals.near(own)).toBe(own);
    expect(h.rivals.near(undefined)).toBeUndefined();
  });

  test('leaves other folders’ parts to their readers', async () => {
    const h = await harness();
    expect(h.rivals.more('registry-newest')).toBe(false);
  });
});
