import type { ChartPlayOptionProgram } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { chartToPlaySeconds, createReplayRecorder, parseReplay, serializeReplay } from '@be-music/player-engine/replay';
import { arrangeChartPlayLanes } from '@be-music/player-engine';
import { createEmptyScore } from '@be-music/player-engine/ruleset';
import type { LibraryChart } from '@be-music/player-scene-model';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { resolveReplayRecording } from './play-engine.ts';
import { applyRandomMode } from '@be-music/player-engine/lanes';
import { prepareChart } from './play-chart.ts';
import type { PlaySessionOptions } from './play-options.ts';
import { PlaySession } from './play-session.ts';
import { followTempoChange } from './play-view-settings.ts';

/** Chart-authored RANDOM and ADDMINE (#844) replace the player's lane and mine options when the chart is prepared. */

const entry = (source: string, chartPath = 'song/chart.bme'): LibraryChart => ({
  id: 'chart',
  sourceId: 'source',
  sourceKind: 'directory',
  sourceLabel: 'Source',
  chartPath,
  directoryLabel: 'song',
  fileLabel: 'chart.bme',
  title: 'Chart',
  totalNotes: 0,
  chart: parseBMS(source),
});

const SP = (option: string) => `#BPM 120\n#OPTION ${option}\n#00111:01020000\n#00112:00000300\n#00113:00000004\n`;

function prepare(source: string, options: PlaySessionOptions = {}): PlaySession {
  const play = new PlaySession(options);
  prepareChart(play, entry(source));
  return play;
}

afterEach(() => vi.restoreAllMocks());

test('chart MIRROR wins over the player S-RANDOM and is recorded as played', () => {
  const play = prepare(SP('774:RANDOM_MIRROR'), { random1P: 'S-RANDOM', randomFixedLane1P: 3 });
  expect(play.chartPlay?.program).toEqual({ version: 0, options: { random: 'MIRROR' } });
  expect(play.chartPlay?.selection).toMatchObject({ random1P: 'MIRROR', random2P: 'MIRROR' });
  // A 5 KEY chart's MIRROR: 11 → 15, 12 → 14, 13 stays.
  expect(play.notes.map((note) => note.channel).sort()).toEqual(['13', '14', '15', '15']);
  const recording = resolveReplayRecording(
    { ...play.options, ...play.chartPlay?.selection } as PlaySessionOptions,
    undefined,
    {},
  );
  expect(recording.randomLane).toEqual({ p1: 'MIRROR', p2: 'MIRROR' });
});

test("chart RANDOM+ plays and is recorded as nanasigroove's RANDOM+, not beatoraja's RANDOM-EX (#1244)", () => {
  // Every draw 0.99 takes the last remaining source: the keys and the scratch reverse, so key 1 lands on the scratch.
  vi.spyOn(Math, 'random').mockReturnValue(0.99);
  const play = prepare(SP('774:RANDOM_RANDOM+'), { random1P: 'RANDOM-EX' });
  expect(play.chartPlay?.selection).toMatchObject({ random1P: 'RANDOM+', random2P: 'RANDOM+' });
  expect(play.notes.map((note) => note.channel)).toContain('16');
  const recording = resolveReplayRecording(
    { ...play.options, ...play.chartPlay?.selection } as PlaySessionOptions,
    undefined,
    {},
  );
  expect(recording.randomLane).toEqual({ p1: 'RANDOM+', p2: 'RANDOM+' });
});

test('a chart without gameplay options leaves the player choices', () => {
  const play = prepare('#BPM 120\n#00111:01\n', { random1P: 'MIRROR', mineModifier: 'OFF' });
  expect(play.chartPlay?.program).toEqual({ version: 0, options: {} });
  expect(play.chartPlay?.selection).toMatchObject({ random1P: 'MIRROR', mineModifier: 'OFF' });
  expect(play.notes[0]!.channel).toBe('15');
});

test('chart ALL shuffles across both sides of a DP chart', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const source = '#BPM 120\n#OPTION 774:RANDOM_ALL\n#00111:01\n#00112:01\n#00113:01\n#00114:01\n#00115:01\n';
  const play = new PlaySession({ random1P: 'OFF', random2P: 'OFF' });
  prepareChart(play, entry(`${source}#00121:01\n`));
  expect(play.chartPlay?.selection).toMatchObject({ random1P: 'OFF', random2P: 'OFF' });
  const channels = play.notes.map((note) => note.channel);
  expect(channels).toHaveLength(6);
  // Every note stays on a key lane of either side, and the shuffle moved some 1P notes to the 2P side.
  expect(channels.every((channel) => /^[12][1-589]$/.test(channel))).toBe(true);
  expect(channels.filter((channel) => channel.startsWith('2')).length).toBeGreaterThan(1);
});

test('chart ALL+ draws the same nanasigroove shuffle under every judge ruleset (#1245)', () => {
  const source =
    '#BPM 120\n#OPTION 774:RANDOM_ALL+\n#00111:01\n#00112:01\n#00113:01\n#00116:01\n#00121:01\n#00125:01\n#00126:01\n';
  const channelsUnder = (judgeRuleset: 'lr2' | 'beatoraja' | 'dx') => {
    const play = new PlaySession({ judgeRuleset, randomSeed1P: '42', random1P: 'OFF', random2P: 'OFF' });
    prepareChart(play, entry(source));
    return play.notes.map((note) => note.channel);
  };
  const lr2 = channelsUnder('lr2');
  expect(channelsUnder('beatoraja')).toEqual(lr2);
  expect(channelsUnder('dx')).toEqual(lr2);
  // The draw is the one the browser made before #1245, so a seed keeps its arrangement.
  const values = [0.1, 0.7, 0.3, 0.9, 0.5, 0.2, 0.8, 0.4, 0.6, 0.05, 0.95, 0.15];
  const sequence = () => {
    let index = 0;
    return () => values[index++ % values.length]!;
  };
  const keys = ['11', '12', '13', '14', '15', '21', '22', '23', '24', '25'];
  const before = [...keys, '16', '26'].map((channel) => ({ channel }));
  applyRandomMode(before, keys, 'RANDOM-EX', sequence(), { ruleset: 'lr2', scratchLanes: ['16', '26'] });
  const now = [...keys, '16', '26'].map((channel) => ({ channel }));
  arrangeChartPlayLanes([now], 'ALL+', '10', sequence());
  expect(now).toEqual(before);
});

test("chart ADDMINE, nanasigroove's, wins over the player mine option", () => {
  // Every draw 0.5: each lane's first mine 204 positions (4.25 beats) in.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const play = prepare(SP('774:CRAZY_ADDMINE'), { mineModifier: 'REMOVE' });
  expect(play.chartPlay?.selection.mineModifier).toBe('NANASI_ADD');
  expect(play.mineNotes.length).toBeGreaterThan(0);
});

test("the player's ADDMINE, its own option, plays nanasigroove's mines in place of the Mines choice", () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const play = prepare(SP('774:RANDOM_MIRROR'), { mineModifier: 'REMOVE', crazyAddMine: true });
  expect(play.chartPlay?.selection.mineModifier).toBe('NANASI_ADD');
  expect(play.mineNotes.length).toBeGreaterThan(0);
  expect(prepare(SP('774:RANDOM_MIRROR'), { mineModifier: 'REMOVE' }).chartPlay?.selection.mineModifier).toBe('REMOVE');
});

test("the player's GOOD2BAD and HELLJUDGE join the chart's program, the chart winning within a family", () => {
  const own = prepare(SP('774:RANDOM_MIRROR'), { crazyJudge: 'GREAT2BAD', crazyHellJudge: true });
  expect(own.chartPlay?.program).toEqual({
    version: 0,
    options: { random: 'MIRROR', judge: 'GREAT2BAD', hellJudge: true },
  });
  const chartWins = prepare(SP('774:CRAZY_GOOD2BAD'), { crazyJudge: 'GREAT2BAD' });
  expect(chartWins.chartPlay?.program?.options.judge).toBe('GOOD2BAD');
  expect(prepare(SP('774:RANDOM_MIRROR'), { crazyJudge: 'OFF' }).chartPlay?.program?.version).toBe(0);
  // The replay records which were the player's (#1243): not the chart's own, nor one a course stage left out.
  expect(own.chartPlay?.player).toEqual({ judge: 'GREAT2BAD', hellJudge: true });
  expect(chartWins.chartPlay?.player).toEqual({});
  expect(prepare(COPY(), { crazyNotes: 'COPY' }).chartPlay?.player).toEqual({ notes: 'COPY' });
  expect(prepare(COPY('774:NOTES_COPY'), { crazyNotes: 'COPY' }).chartPlay?.player).toEqual({});
  expect(prepare(COPY(), { crazyNotes: 'DBLCOPY', course: { kind: 'grade' } }).chartPlay?.player).toEqual({
    notes: 'DOUBLE',
  });
});

/** Chart-authored NOTES conversions (#932) run in the engine's chart preparation, on the host's chart. */
const COPY = (...options: string[]) =>
  `#BPM 120\n${options.map((option) => `#OPTION ${option}\n`).join('')}#00111:01020000\n#00112:00000300\n#00116:01\n`;

test('chart COPY plays a 5 KEY chart as 10 KEY over the player battle conversion and DP FLIP', () => {
  const play = prepare(COPY('774:NOTES_COPY'), { battleMode: 'SP-TO-DP', dpFlip: true });
  expect(play.chartPlay?.program).toEqual({ version: 0, options: { notes: 'COPY' } });
  expect(play.chartPlayVariant).toBe('10');
  expect(play.preparedChart?.battleMode).toBe('OFF');
  // 2P mirrors the 1P keys (11 → 25, 12 → 24) and copies the scratch; DP FLIP does not swap the sides.
  expect(play.notes.map((note) => note.channel).sort()).toEqual(['11', '11', '12', '16', '24', '25', '25', '26']);
  expect(play.laneChannels).toEqual(expect.arrayContaining(['21', '25', '26']));
});

test('chart ALL on a copied chart shuffles across both sides of the double-play chart', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const play = prepare(COPY('774:NOTES_COPY', '774:RANDOM_ALL'));
  expect(play.chartPlay?.selection).toMatchObject({ random1P: 'OFF', random2P: 'OFF' });
  expect(play.chartPlayVariant).toBe('10');
});

test('a course stage keeps its key mode: chart COPY is diagnosed and DBLCOPY keeps its DOUBLE', () => {
  const copied = prepare(COPY('774:NOTES_COPY'), { course: { kind: 'grade' } });
  expect(copied.chartPlayVariant).toBe('5');
  expect(copied.chartPlay?.program).toEqual({ version: 0, options: {} });
  expect(copied.chartPlay?.diagnostics).toEqual([{ code: 'unsupported-option', declaration: '774:NOTES_COPY' }]);
  const doubled = prepare(COPY('774:NOTES_DBLCOPY'), { course: { kind: 'grade' } });
  expect(doubled.chartPlay?.program).toEqual({ version: 0, options: { notes: 'DOUBLE' } });
  // nanasigroove's DOUBLE: the 1s reach 3 and 5, the 2 reaches 4; the scratch stays single.
  expect(doubled.notes.map((note) => note.channel).sort()).toEqual([
    '11',
    '11',
    '12',
    '13',
    '13',
    '14',
    '15',
    '15',
    '16',
  ]);
});

test('a replay of a copied chart rebuilds the recorded double-play notes', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.4);
  const source = COPY('774:NOTES_DBLCOPY', '774:CRAZY_ADDMINE');
  const original = prepare(source, { random1P: 'OFF', random2P: 'OFF' });
  const replay = parseReplay(
    serializeReplay(
      createReplayRecorder({
        json: entry(source).chart,
        chart: original.preparedChart!,
        chartPlayOptions: original.chartPlay?.program,
        play: {
          mode: 'auto',
          autoScratch: { p1: false, p2: false },
          judgeRuleset: 'lr2',
          mines: { modifier: 'NANASI_ADD' },
        },
      }).finalize({ summary: { ...createEmptyScore(original.notes.length), fast: 0, slow: 0 } }),
    ),
  );
  expect(replay.chart.chartPlayOptions).toEqual({ version: 0, options: { notes: 'DBLCOPY', addMine: true } });
  expect(replay.chart.laneMode).toBe('5 KEY DP');
  const restored = prepare(source, { replay });
  expect(restored.chartPlayVariant).toBe('10');
  const shape = (play: PlaySession) =>
    [...play.notes, ...play.mineNotes].map((note) => `${note.seconds}:${note.channel}`).sort();
  expect(shape(restored)).toEqual(shape(original));
});

test('BASE-SPEED bypasses the user tempo cap and replays use their recorded program', () => {
  const source = SP('774:CRA-RHS3');
  const original = prepare(source, { tempo: 1.25 });
  expect(original.getTempo()).toBe(1.25);
  expect(original.playbackTempo).toBe(2.5);
  // 10 s of chart take 4 s to play, up to where a change of the player's tempo takes over.
  expect(chartToPlaySeconds(10, original.playedTempo)).toBe(4);
  followTempoChange(original, { seconds: 5, tempo: 0.5 });
  expect(original.playbackTempo).toBe(1);
  expect(chartToPlaySeconds(10, original.playedTempo)).toBe(7);
  const record = (chartPlayOptions: ChartPlayOptionProgram | undefined) =>
    parseReplay(
      serializeReplay(
        createReplayRecorder({
          json: entry(source).chart,
          chart: original.preparedChart!,
          chartPlayOptions,
          play: { mode: 'manual', autoScratch: { p1: false, p2: false }, tempo: 1.25 },
        }).finalize({ summary: { ...createEmptyScore(original.notes.length), fast: 0, slow: 0 } }),
      ),
    );
  const replay = record(original.chartPlay?.program);
  expect(replay.chart.chartPlayOptions).toEqual({ version: 0, options: { baseSpeed: 2 } });
  expect(prepare(source, { replay }).playbackTempo).toBe(2.5);
  expect(chartToPlaySeconds(10, prepare(source, { replay }).playedTempo)).toBe(4);
  expect(prepare(source, { replay: record(undefined) }).playbackTempo).toBe(1.25);
});
