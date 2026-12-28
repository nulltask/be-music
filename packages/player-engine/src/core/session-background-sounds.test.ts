import { createMIDIFileEvent } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { expect, test } from 'vite-plus/test';
import { command, observePlay, tap, type ScriptStep } from './characterization/harness.ts';

/** BPM 240: a measure lasts 1 s. A note at 1 s, 2 s and 3 s, and a background sound at 1 s. */
function chart(): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.resources.wav = { '01': 'key.wav', '02': 'bgm.wav' };
  json.events = [
    { measure: 1, channel: '01', position: [0, 1], value: '02' },
    { measure: 1, channel: '11', position: [0, 1], value: '01' },
    { measure: 2, channel: '11', position: [0, 1], value: '01' },
    { measure: 3, channel: '11', position: [0, 1], value: '01' },
  ];
  return json;
}

const SONG = { event: createMIDIFileEvent(), seconds: 0, path: 'song.mid' };
const PRESSES = [...tap(1000, '11'), ...tap(2010, '11'), ...tap(3020, '11')];

function play(options: { script?: readonly ScriptStep[]; seconds?: number; startAtSeconds?: number } = {}) {
  const { script = PRESSES, seconds = 0, startAtSeconds } = options;
  return observePlay({
    driver: 'manual',
    chart: chart(),
    script,
    ...(startAtSeconds !== undefined ? { options: { startAtSeconds } } : {}),
    audio: { backgroundSounds: [{ ...SONG, seconds }] },
  });
}

/** When the song started, and how far into it. */
function songStarts(audio: readonly string[]): { atMs: number; offset: number }[] {
  return audio
    .filter((entry) => entry.includes(SONG.event.value))
    .map((entry) => ({ atMs: Number.parseFloat(entry), offset: Number(/\+([\d.]+)$/.exec(entry)?.[1] ?? 0) }));
}

test('a session’s own background sound starts once, at its chart second', async () => {
  expect(songStarts((await play()).audio)).toEqual([{ atMs: expect.closeTo(0, -2), offset: 0 }]);
  const later = songStarts((await play({ seconds: 1.5 })).audio);
  expect(later).toHaveLength(1);
  expect(later[0]!.atMs).toBeGreaterThanOrEqual(1500);
  expect(later[0]!.atMs).toBeLessThan(1550);
});

test('a play that starts partway starts it partway, and a seek starts it again from there', async () => {
  const [partway] = songStarts((await play({ startAtSeconds: 1.5 })).audio);
  expect(partway!.offset).toBeCloseTo(1.5, 1);
  const sought = songStarts((await play({ script: [command(2500, { kind: 'seek', seconds: 0.5 })] })).audio);
  expect(sought).toHaveLength(2);
  expect(sought[1]!.offset).toBeCloseTo(0.5, 1);
});

test('a pause holds the session and starts nothing again', async () => {
  const { audio } = await play({
    script: [command(500, { kind: 'toggle-pause' }), command(1500, { kind: 'toggle-pause' })],
  });
  expect(songStarts(audio)).toHaveLength(1);
  expect(audio.filter((entry) => / (?:pause|resume)$/.test(entry))).toHaveLength(2);
});

test('it changes nothing else of the play: judging, replay, end and the chart’s own sounds', async () => {
  const withSong = await play();
  const without = await observePlay({ driver: 'manual', chart: chart(), script: PRESSES });
  expect(withSong.summary).toEqual(without.summary);
  expect(withSong.judges).toEqual(without.judges);
  expect(withSong.endedAtMs).toBe(without.endedAtMs);
  const timeless = ({ replay }: typeof without) => ({ ...replay, createdAt: undefined });
  expect(timeless(withSong)).toEqual(timeless(without));
  expect(withSong.audio.filter((entry) => !entry.includes(SONG.event.value))).toEqual(without.audio);
});
