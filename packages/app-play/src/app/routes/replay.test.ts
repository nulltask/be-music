import type { ReplayHistoryRecord, ReplaySlotStore } from '../../services/replay-slots.ts';
import { computeChartFingerprint } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import type { BrowserDroppedFile, BrowserChartCollection } from '@be-music/player-browser/collection';
import {
  parseCourseReplay,
  parseReplay,
  type BeMusicCourseReplay,
  type BeMusicReplay,
  type ReplayCourseStageEntry,
  type RulesetChartFacts,
  createReplayRules,
} from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import type { PlayerNavigation } from '../../types.ts';
import { stagelessRouter } from '../test-support.ts';
import { ReplayRoute, type ReplayRouteDeps } from './replay.ts';

vi.mock('@be-music/player-engine/replay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@be-music/player-engine/replay')>()),
  parseReplay: vi.fn(),
  parseCourseReplay: vi.fn(),
}));

function chartEntry(id: string, changes: Partial<LibraryChart> = {}): LibraryChart {
  return {
    id,
    sourceId: 'drop1',
    sourceLabel: 'pack',
    sourceKind: 'directory',
    chartPath: `${id}.bms`,
    directoryLabel: 'pack',
    fileLabel: `${id}.bms`,
    title: id,
    artist: 'artist',
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
    ...changes,
  };
}

/** A replay recorded on `chart` (its SHA-256, title and artist as given), in `mode`; `chartPath` as an old one has it. */
function replay(
  chart: { sha256?: string; chartPath?: string; title?: string; artist?: string },
  mode: 'auto' | 'manual' = 'auto',
): BeMusicReplay {
  return {
    chart: {
      ...(chart.sha256 !== undefined ? { sha256: chart.sha256 } : {}),
      ...(chart.title !== undefined ? { title: chart.title } : {}),
      ...(chart.artist !== undefined ? { artist: chart.artist } : {}),
    },
    play: {
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      rules: createReplayRules('lr2'),
      mode,
      ...(chart.chartPath !== undefined ? { native: { chartPath: chart.chartPath } } : {}),
    },
  } as unknown as BeMusicReplay;
}

const FILE = { name: 'a.bmplay.json', text: async () => '{}' } as unknown as BrowserDroppedFile;

/** The replay route over a library of `a`, `b` and `c` (whose chart files hash to `sha-a`, `sha-b`, `sha-c`). */
function harness() {
  const charts = [
    chartEntry('a'),
    chartEntry('b', { title: 'Twin', artist: 'one' }),
    chartEntry('c', { title: 'Twin', artist: 'two' }),
  ];
  const router = stagelessRouter();
  const deps = {
    router,
    library: { collection: { sources: [], charts, errors: [] } as BrowserChartCollection },
    records: {
      resolveChartSHA256: vi.fn<ReplayRouteDeps['records']['resolveChartSHA256']>(async (chart) => `sha-${chart.id}`),
      resolveChartHashes: vi.fn<ReplayRouteDeps['records']['resolveChartHashes']>(async (chart) => ({
        sha256: `sha-${chart.id}`,
        md5: `md5-${chart.id}`,
      })),
    },
    setStatus: vi.fn<ReplayRouteDeps['setStatus']>(),
    setPlayStatus: vi.fn<ReplayRouteDeps['setPlayStatus']>(),
    playChart: vi.fn<ReplayRouteDeps['playChart']>(async () => {}),
    showSelect: vi.fn<ReplayRouteDeps['showSelect']>(async () => {}),
    // Slot 2 of chart `a` holds a replay; the store is a fake, as the replay module is mocked here.
    replaySlots: {
      targetOf: vi.fn((entry: { kind: string }) => ({ kind: entry.kind as 'chart' | 'course', id: 'bmfp0:a' })),
      store: {
        exists: vi.fn(() => [false, true, false, false]),
        readHistoryText: vi.fn<ReplaySlotStore['readHistoryText']>(async () => '{}'),
        read: vi.fn<ReplaySlotStore['read']>(async () => ({ kind: 'chart', replay: replay({}, 'manual') })),
      } as unknown as ReplaySlotStore,
    },
    startCourseReplay: vi.fn<ReplayRouteDeps['startCourseReplay']>(async () => {}),
    startNonstopCourse: vi.fn<ReplayRouteDeps['startNonstopCourse']>(async () => {}),
    showMissingReplayCharts: vi.fn<ReplayRouteDeps['showMissingReplayCharts']>(),
  };
  return { route: new ReplayRoute(deps), router, deps, charts };
}

/** The navigation a call was handed: the newest one. */
const CURRENT = expect.objectContaining({ current: true }) as PlayerNavigation;

const historyEntry: ReplayHistoryRecord = {
  version: 0,
  key: 'history:fixture',
  target: { kind: 'chart', id: 'bmfp0:a' },
  slots: [],
  savedAt: '2026-10-26T00:00:00.000Z',
  size: 100,
  title: 'a',
  exScore: 0,
  exRate: 0,
  lamp: 'FAILED',
};

describe('ReplayRoute', () => {
  test('plays an unselected history entry on its recorded chart', async () => {
    const h = harness();
    const log = replay({ sha256: 'sha-b' }, 'manual');
    vi.mocked(parseReplay).mockReturnValueOnce(log);
    await h.route.startReplayFromHistory(historyEntry);
    expect(h.deps.replaySlots.store.readHistoryText).toHaveBeenCalledWith(historyEntry.key);
    expect(h.deps.replaySlots.store.read).not.toHaveBeenCalled();
    expect(h.deps.playChart).toHaveBeenCalledWith(CURRENT, h.charts[1], { replay: log });
  });

  test('reports when a history entry cannot be read', async () => {
    const h = harness();
    vi.mocked(h.deps.replaySlots.store.readHistoryText).mockResolvedValueOnce(undefined);
    await h.route.startReplayFromHistory(historyEntry);
    // The play the replay was picked over is gone: the select screen comes back, with the reason.
    expect(h.deps.showSelect).toHaveBeenCalledExactlyOnceWith(CURRENT);
    expect(h.deps.setStatus).toHaveBeenCalledWith('Could not read this replay.');
    expect(h.deps.playChart).not.toHaveBeenCalled();
  });

  test('a replay whose chart is found after a newer start does not play, nor say that it is missing', async () => {
    const h = harness();
    for (const log of [replay({ sha256: 'sha-c' }), replay({ sha256: 'sha-gone', title: 'Gone' })]) {
      vi.mocked(parseReplay).mockReturnValueOnce(log);
      let hashed!: () => void;
      const hashing = new Promise<void>((resolve) => (hashed = resolve));
      h.deps.records.resolveChartSHA256.mockImplementationOnce(async () => {
        await hashing;
        return 'sha-a';
      });
      const starting = h.route.startReplayReplayFromFile(h.router.begin(), FILE);
      h.router.begin();
      hashed();
      await starting;
    }
    expect(h.deps.playChart).not.toHaveBeenCalled();
    expect(h.deps.showSelect).not.toHaveBeenCalled();
    expect(h.deps.setStatus).not.toHaveBeenCalled();
    expect(h.deps.showMissingReplayCharts).not.toHaveBeenCalled();
  });

  test('a replay plays back on its chart, asking for no mode of its own', async () => {
    const h = harness();
    const log = replay({ sha256: 'SHA-B' });
    vi.mocked(parseReplay).mockReturnValueOnce(log);
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith('Replaying: Twin');
    expect(h.deps.playChart).toHaveBeenCalledWith(CURRENT, h.charts[1], { replay: log });

    const manual = replay({ sha256: 'sha-a' }, 'manual');
    vi.mocked(parseReplay).mockReturnValueOnce(manual);
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.playChart).toHaveBeenLastCalledWith(CURRENT, h.charts[0], { replay: manual });
  });

  test('a linked replay finds its chart by hash or fingerprint only, never by path or title', async () => {
    const h = harness();
    expect(await h.route.findRecordedChart(replay({ sha256: 'SHA-B' }))).toBe(h.charts[1]);
    // The Registry delivers another file of the chart: its hash finds it.
    expect(await h.route.findRecordedChart(replay({ sha256: 'other' }), 'sha-c')).toBe(h.charts[2]);
    expect(
      await h.route.findRecordedChart(replay({ sha256: 'other', chartPath: 'a.bms', title: 'a', artist: 'artist' })),
    ).toBeUndefined();
    const fingerprinted = replay({ sha256: 'other', title: 'a' });
    fingerprinted.chart.chartFingerprint = computeChartFingerprint(h.charts[0]!.chart, { chartPath: 'a.bms' });
    expect(await h.route.findRecordedChart(fingerprinted)).toBe(h.charts[0]);
  });

  test('a linked course replay finds each stage by its hashes, then as a linked replay does', async () => {
    const h = harness();
    const chartFingerprint = computeChartFingerprint(h.charts[0]!.chart, { chartPath: 'a.bms' });
    const log = {
      course: { name: 'Dan', kind: 'grade', constraints: [], trophies: [] },
      stages: [
        { played: false, sha256: 'sha-b' },
        { played: false, sha256: 'other' },
        { played: true, replay: { chart: { sha256: 'edited', title: 'a', chartFingerprint } } },
        { played: true, replay: { chart: { sha256: 'gone', title: 'Twin' } } },
      ],
    } as unknown as BeMusicCourseReplay;
    expect(await h.route.findRecordedStageCharts(log, new Map([[1, 'sha-c']]))).toEqual([
      h.charts[1],
      h.charts[2],
      h.charts[0],
      undefined,
    ]);
  });

  test('the chart is found by its file hash first, then by its fingerprint, then by title and artist', async () => {
    const h = harness();
    // The hash wins over a title that names another chart.
    vi.mocked(parseReplay).mockReturnValueOnce(replay({ sha256: 'sha-c', title: 'a' }));
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.playChart).toHaveBeenLastCalledWith(CURRENT, h.charts[2], expect.anything());

    // Of two charts of one title, the fingerprint finds the second.
    h.charts[2]!.chart.events.push({ measure: 1, channel: '11', position: [0, 1], value: '01' });
    const fingerprinted = replay({ sha256: 'sha-gone', title: 'Twin' });
    fingerprinted.chart.chartFingerprint = computeChartFingerprint(h.charts[2]!.chart, { chartPath: 'c.bms' });
    vi.mocked(parseReplay).mockReturnValueOnce(fingerprinted);
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.playChart).toHaveBeenLastCalledWith(CURRENT, h.charts[2], expect.anything());

    // The path an old replay recorded names a folder of its player's, not a chart here.
    vi.mocked(parseReplay).mockReturnValueOnce(replay({ chartPath: 'b.bms', title: 'a' }));
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.playChart).toHaveBeenLastCalledWith(CURRENT, h.charts[0], expect.anything());

    vi.mocked(parseReplay).mockReturnValueOnce(replay({ title: 'Twin', artist: 'two' }));
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.playChart).toHaveBeenLastCalledWith(CURRENT, h.charts[2], expect.anything());

    // A log without an artist takes the first chart of that title.
    vi.mocked(parseReplay).mockReturnValueOnce(replay({ title: 'Twin' }));
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.playChart).toHaveBeenLastCalledWith(CURRENT, h.charts[1], expect.anything());
    expect(h.deps.setStatus).not.toHaveBeenCalled();
  });

  test('a log whose chart is not loaded says so and plays nothing', async () => {
    const h = harness();
    vi.mocked(parseReplay).mockReturnValueOnce(replay({ title: 'Twin', artist: 'three' }));
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('Replay: chart not loaded (Twin)');
    // The select screen comes back, and a dialog names the chart.
    expect(h.deps.showMissingReplayCharts).toHaveBeenLastCalledWith(
      'Load this chart to watch the replay, then drop the replay again.',
      ['Twin / three'],
    );
    vi.mocked(parseReplay).mockReturnValueOnce(replay({}));
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('Replay: chart not loaded (untitled)');
    expect(h.deps.showMissingReplayCharts).toHaveBeenLastCalledWith(expect.any(String), ['untitled chart']);
    expect(h.deps.showSelect).toHaveBeenCalledTimes(2);
    expect(h.deps.playChart).not.toHaveBeenCalled();
    expect(h.deps.setPlayStatus).not.toHaveBeenCalled();
  });

  test('a file that is no replay says so', async () => {
    const h = harness();
    vi.mocked(parseReplay).mockImplementationOnce(() => {
      throw new Error('not a replay');
    });
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.setStatus).toHaveBeenCalledWith('Replay: invalid replay (not a replay)');
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    expect(h.deps.playChart).not.toHaveBeenCalled();
  });

  test('a replay that fails to start says so and goes back to the select screen', async () => {
    const h = harness();
    vi.mocked(parseReplay).mockReturnValueOnce(replay({ sha256: 'sha-a' }));
    h.deps.playChart.mockRejectedValueOnce(new Error('arrangement differs'));
    await h.route.startReplayReplayFromFile(h.router.begin(), FILE);
    expect(h.deps.setStatus).toHaveBeenCalledWith('Replay failed: arrangement differs');
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
  });

  test('a replay slot plays back on its chart, as a dropped replay does', async () => {
    const h = harness();
    expect(h.route.startReplayFromSlot({ kind: 'chart', chart: h.charts[0]! }, 1)).toBe(true);
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledOnce());
    expect(h.deps.playChart).toHaveBeenCalledWith(CURRENT, h.charts[0], {
      replay: replay({}, 'manual'),
    });
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith('Replaying slot 2: a');
  });

  test('an empty slot starts nothing, and a slot that cannot be read says so', async () => {
    const h = harness();
    expect(h.route.startReplayFromSlot({ kind: 'chart', chart: h.charts[0]! }, 0)).toBe(false);
    vi.mocked(h.deps.replaySlots.store.read).mockRejectedValueOnce(new Error('broken'));
    expect(h.route.startReplayFromSlot({ kind: 'chart', chart: h.charts[0]! }, 1)).toBe(true);
    await vi.waitFor(() => expect(h.deps.setStatus).toHaveBeenCalledWith('Replay slot 2 could not be read: broken'));
    expect(h.deps.playChart).not.toHaveBeenCalled();
  });
});

const COURSE_FILE = { name: 'Dan-20260101.bmcourse.json', text: async () => '{}' } as unknown as BrowserDroppedFile;

/** A course replay of `kind` whose stages are `stages` (played on the chart of that SHA-256, or unreached with an MD5). */
function courseReplay(
  kind: 'grade' | 'nonstop',
  stages: Array<{ sha256: string; title?: string } | { md5: string }>,
): BeMusicCourseReplay {
  const file = {
    format: 'be-music-course-replay',
    version: '0.0.0',
    course: { name: 'Dan', kind, constraints: ['grade'], trophies: [] },
  } as const;
  if (kind === 'nonstop') {
    const placement = { offsetUs: 0, windowStartUs: 0, rate: 1 };
    return {
      ...file,
      nonstop: {
        connections: ['cut'],
        placement: 'intended',
        stitch: 0,
        replay: {
          ...replay({}),
          chart: { notes: [] },
          inputs: [],
          play: {
            mode: 'manual',
            rules: createReplayRules('lr2'),
            autoScratch: { p1: false, p2: false },
            gauge: { p1: 'GROOVE' },
            end: { reason: 'complete' },
          },
        } as never,
        stages: stages.map((chart) => ({ chart, ...placement })),
        noteStages: [],
      },
    } as unknown as BeMusicCourseReplay;
  }
  return {
    ...file,
    stages: stages.map((stage): ReplayCourseStageEntry =>
      'sha256' in stage
        ? { played: true, replay: replay({ sha256: stage.sha256, ...(stage.title ? { title: stage.title } : {}) }) }
        : { played: false, md5: stage.md5, facts: {} as RulesetChartFacts },
    ),
  } as unknown as BeMusicCourseReplay;
}

describe('ReplayRoute course replays', () => {
  test('a course replay plays back as its course once every stage chart is found by its hashes', async () => {
    const h = harness();
    const log = courseReplay('grade', [{ sha256: 'sha-c' }, { sha256: 'SHA-A' }, { md5: 'md5-b' }]);
    vi.mocked(parseCourseReplay).mockReturnValueOnce(log);
    await h.route.startReplayReplayFromFile(h.router.begin(), COURSE_FILE);
    expect(h.deps.showMissingReplayCharts).not.toHaveBeenCalled();
    expect(h.deps.startCourseReplay).toHaveBeenCalledOnce();
    const [, course, started] = h.deps.startCourseReplay.mock.calls[0]!;
    expect(started).toBe(log);
    expect(course.stages.map((stage) => stage.chart)).toEqual([h.charts[2], h.charts[0], h.charts[1]]);
    expect(course.definition).toMatchObject({ name: 'Dan', kind: 'grade', constraints: ['grade'] });
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith('Replaying course: Dan');
    expect(h.deps.playChart).not.toHaveBeenCalled();
  });

  test('a NONSTOP course replay plays back as one chart, through its decide screen', async () => {
    const h = harness();
    const log = courseReplay('nonstop', [{ sha256: 'sha-a' }, { sha256: 'sha-b' }]);
    vi.mocked(parseCourseReplay).mockReturnValueOnce(log);
    await h.route.startReplayReplayFromFile(h.router.begin(), COURSE_FILE);
    expect(h.deps.startCourseReplay).not.toHaveBeenCalled();
    expect(h.deps.startNonstopCourse).toHaveBeenCalledWith(
      CURRENT,
      expect.objectContaining({ definition: expect.objectContaining({ kind: 'nonstop', connections: ['cut'] }) }),
      { decide: true, replay: log },
    );
  });

  test('a course replay with a stage chart missing lists the missing charts and does not start', async () => {
    const h = harness();
    vi.mocked(parseCourseReplay).mockReturnValueOnce(
      courseReplay('grade', [{ sha256: 'sha-a' }, { sha256: 'sha-gone', title: 'Gone' }, { md5: 'md5-gone' }]),
    );
    await h.route.startReplayReplayFromFile(h.router.begin(), COURSE_FILE);
    expect(h.deps.showMissingReplayCharts).toHaveBeenCalledWith(
      'Load these charts of Dan to replay the course, then drop its course replay again.',
      ['Stage 2: Gone', 'Stage 3: md5-gone'],
    );
    expect(h.deps.setStatus).toHaveBeenCalledWith('Course replay: 2 of 3 stage charts are not loaded');
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    expect(h.deps.startCourseReplay).not.toHaveBeenCalled();
    expect(h.deps.startNonstopCourse).not.toHaveBeenCalled();
  });

  test('a file that is no course replay says so', async () => {
    const h = harness();
    vi.mocked(parseCourseReplay).mockImplementationOnce(() => {
      throw new Error('not a course replay');
    });
    await h.route.startReplayReplayFromFile(h.router.begin(), COURSE_FILE);
    expect(h.deps.setStatus).toHaveBeenCalledWith('Course replay: invalid course replay (not a course replay)');
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    expect(h.deps.startCourseReplay).not.toHaveBeenCalled();
  });

  test("a course's replay slot plays back as a dropped course replay does, a NONSTOP one stitched again", async () => {
    const h = harness();
    const course = { kind: 'course', course: {} } as unknown as Parameters<typeof h.route.startReplayFromSlot>[0];
    const grade = courseReplay('grade', [{ sha256: 'sha-a' }, { sha256: 'sha-b' }]);
    vi.mocked(h.deps.replaySlots.store.read).mockResolvedValueOnce({ kind: 'course', replay: grade });
    expect(h.route.startReplayFromSlot(course, 1)).toBe(true);
    await vi.waitFor(() => expect(h.deps.startCourseReplay).toHaveBeenCalledOnce());
    expect(h.deps.startCourseReplay.mock.calls[0]![2]).toBe(grade);
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith('Replaying course: Dan');
    const nonstop = courseReplay('nonstop', [{ sha256: 'sha-a' }, { sha256: 'sha-b' }]);
    vi.mocked(h.deps.replaySlots.store.read).mockResolvedValueOnce({ kind: 'course', replay: nonstop });
    h.route.startReplayFromSlot(course, 1);
    await vi.waitFor(() => expect(h.deps.startNonstopCourse).toHaveBeenCalledOnce());
    expect(h.deps.startNonstopCourse.mock.calls[0]![2]).toEqual({ decide: true, replay: nonstop });
  });
});
