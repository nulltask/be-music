import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { manualPlay } from '@be-music/player-engine';
import { buildNonstopCourseReplay, parseLR2CourseFile } from '@be-music/player-engine/course';
import type { BeMusicReplay, ReplayInputEvent } from '@be-music/player-engine/replay';
import { simulateReplay } from '@be-music/player-engine/replay';
import type { LibraryChart, LibraryCourse } from '@be-music/player-scene-model';
import type { BrowserAssetSource } from '@be-music/player-browser/collection';
import { describe, expect, test } from 'vite-plus/test';
import { courseStageChartFingerprint, prepareCourseScoreboardSubmission } from './scoreboard.ts';
import { prepareNonstopPlay } from './nonstop-course.ts';

const MD5 = ['1', '2'].map((digit) => digit.repeat(32));

function chartEntry(id: string, text: string): { chart: LibraryChart; source: BrowserAssetSource } {
  const chartPath = `${id}/${id}.bms`;
  return {
    chart: {
      id,
      sourceId: `src-${id}`,
      sourceLabel: id,
      sourceKind: 'directory',
      chartPath,
      directoryLabel: id,
      fileLabel: `${id}.bms`,
      title: id.toUpperCase(),
      totalNotes: 3,
      chart: parseChart(text, 'bms'),
    },
    source: {
      id: `src-${id}`,
      kind: 'directory',
      label: id,
      files: new Map([[`${id}/${id}.wav`, new Uint8Array([1])]]),
    },
  };
}

const STAGE_A = chartEntry('a', ['#BPM 240', '#WAV01 a.wav', '#00111:0101', '#00212:01'].join('\n'));
const STAGE_B = chartEntry('b', ['#BPM 240', '#WAV01 b.wav', '#00211:00010000', '#00312:00010001'].join('\n'));

function course(): LibraryCourse {
  // A NONSTOP course (type 1) with a CUT connection after stage 1.
  const header = `2${'0'.repeat(9)}1${'0'.repeat(21)}`;
  const [definition] = parseLR2CourseFile(
    `<courselist><course><title>Nonstop</title><type>1</type><hash>${header}${MD5.join('')}</hash></course></courselist>`,
  );
  return {
    id: 'ns#0',
    definition: definition!,
    stages: [STAGE_A, STAGE_B].map(({ chart: entry }) => ({ title: entry.title, chart: entry })),
    playable: true,
  };
}

/** Presses every note of `chart` dead on. */
function presses(chart: LibraryChart['chart']): ReplayInputEvent[] {
  const events: ReplayInputEvent[] = [];
  for (const note of resolveChart(chart).notes) {
    const timeUs = Math.round(note.seconds * 1_000_000);
    events.push({ seq: 0, timeUs, action: 'down', channels: [note.channel], source: 0 });
    events.push({ seq: 0, timeUs: timeUs + 40_000, action: 'up', channels: [note.channel], source: 0 });
  }
  return events.sort((left, right) => left.timeUs - right.timeUs).map((event, seq) => ({ ...event, seq }));
}

const sourceOf = (entry: LibraryChart) => [STAGE_A, STAGE_B].find((stage) => stage.chart.id === entry.id)?.source;

describe('prepareNonstopPlay', () => {
  test("stitches the stages into one song played from the stages' own files", async () => {
    const prepared = await prepareNonstopPlay(course(), { sourceOf, random: () => 0 });
    if (!prepared.ok) throw new Error(prepared.reason);
    const { chart: stitched, source } = prepared.prepared;
    const { map, connections } = prepared.prepared.stitched;
    expect(connections).toEqual(['cut']);
    expect(stitched).toMatchObject({ title: 'Nonstop', chartPath: 'nonstop.bms', sourceId: source.id, totalNotes: 6 });
    expect([...source.files.keys()].sort()).toEqual(['s0/a/a.wav', 's1/b/b.wav']);
    expect(map.stages).toHaveLength(2);
  });

  test('refuses a course with a stage missing from the collection', async () => {
    const entry = course();
    entry.stages = [entry.stages[0]!, { title: 'gone' }];
    expect(await prepareNonstopPlay(entry, { sourceOf })).toEqual({ ok: false, reason: 'missing-stage', stage: 1 });
  });
});

describe('a NONSTOP run in the player', () => {
  test('records the stitched play with each stage cut out of it, named by its chart and file hashes', async () => {
    const prepared = await prepareNonstopPlay(course(), {
      sourceOf,
      random: () => 0,
      hashesOf: (chartEntry) => ({ md5: chartEntry.id.repeat(32) }),
    });
    if (!prepared.ok) throw new Error(prepared.reason);
    const chart = prepared.prepared.chart.chart;
    let replay: BeMusicReplay | undefined;
    await manualPlay(chart, {
      writeOutput: () => undefined,
      speed: 16,
      leadInMs: 0,
      audio: false,
      tui: false,
      replayInputs: presses(chart),
      course: { kind: 'nonstop' },
      recordReplay: {},
      onReplayRecorded: (recorded) => {
        replay = recorded;
      },
    });
    const log = buildNonstopCourseReplay(course().definition, prepared.prepared.stitched, replay!, {
      createdAt: '2026-10-15T00:00:00.000Z',
    });
    expect(log.nonstop?.connections).toEqual(['cut']);
    expect(log.stages.map((entry) => entry.played)).toEqual([true, true]);
    const [first, second] = log.stages;
    expect(first!.played && first!.replay.chart).toMatchObject({ title: 'A', md5: 'a'.repeat(32) });
    expect(second!.played && second!.replay.chart.notes).toHaveLength(3);
    expect(log.results?.native).toMatchObject({ noteCount: 6, stagesPlayed: 2 });
    expect(simulateReplay(log.nonstop!.replay, { ruleset: 'lr2' }).noteCount).toBe(6);
    // Each stage names its chart, which keys the course on the Scoreboard.
    expect(log.stages.map((entry) => entry.played && entry.replay.chart.chartFingerprint)).toEqual(
      [STAGE_A, STAGE_B].map(({ chart: entry }) => courseStageChartFingerprint(entry)),
    );

    // The Scoreboard gets every stage chart to stitch again, and no documents.
    const submission = prepareCourseScoreboardSubmission(
      log,
      [STAGE_A, STAGE_B].map(({ chart: entry }) => ({ chart: entry.chart, chartPath: entry.chartPath })),
    );
    expect(submission).toMatchObject({ ok: true, submission: { stages: [] } });
    expect(submission.ok && submission.submission.stageCharts.map((stage) => stage.stage)).toEqual([0, 1]);
  });
});
