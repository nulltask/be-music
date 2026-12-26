import { describe, expect, it } from 'vite-plus/test';
import type { PlayerUIFrameNote } from '@be-music/player-engine/signals';
import type { PlayJudgment } from '@be-music/player-scene-model';
import { MissedNotes } from './missed-notes.ts';

const note = (channel: string, seconds: number): PlayerUIFrameNote => ({
  channel,
  beat: seconds * 2,
  seconds,
  judged: true,
});

const judgment = (judge: PlayJudgment['judge'], channel: string, seconds: number, deltaMs?: number): PlayJudgment => ({
  judge,
  channel,
  seconds,
  ...(deltaMs !== undefined ? { deltaMs } : {}),
});

describe('MissedNotes', () => {
  const notes = [note('11', 1), note('12', 1), note('11', 2), note('13', 2.1)];

  it('finds the note of each BAD and POOR by its lane and time', () => {
    const missed = new MissedNotes();
    missed.follow([judgment('POOR', '12', 1.2, 200), judgment('GREAT', '11', 1.02, 20)], notes);
    expect(notes.map((entry) => missed.has(entry))).toEqual([false, true, false, false]);
  });

  it('finds the note of a judgment the page took in some frames after the engine made it', () => {
    const missed = new MissedNotes();
    // Missed 200 ms late, at 1.2 and 2.3 s; the page's clock had gone on, or was still behind.
    missed.follow([judgment('POOR', '11', 1.233, 200), judgment('POOR', '13', 2.285, 200)], notes);
    expect(notes.map((entry) => missed.has(entry))).toEqual([true, false, false, true]);
  });

  it('gives each of two close misses on a lane a note of its own', () => {
    const missed = new MissedNotes();
    const stream = [note('11', 1), note('11', 1.04), note('11', 1.5)];
    missed.follow([judgment('POOR', '11', 1.225, 200), judgment('POOR', '11', 1.265, 200)], stream);
    expect(stream.map((entry) => missed.has(entry))).toEqual([true, true, false]);
  });

  it('takes the judgments added since and keeps the earlier ones', () => {
    const missed = new MissedNotes();
    const first = [judgment('POOR', '11', 1.2, 200)];
    missed.follow(first, notes);
    missed.follow([...first, judgment('BAD', '13', 1.95, -150)], notes);
    expect(notes.map((entry) => missed.has(entry))).toEqual([true, false, false, true]);
  });

  it('starts over after a seek and for other notes', () => {
    const missed = new MissedNotes();
    missed.follow([judgment('POOR', '11', 1.2, 200)], notes);
    missed.follow([], notes);
    expect(notes.some((entry) => missed.has(entry))).toBe(false);
    const round = notes.map((entry) => ({ ...entry }));
    missed.follow([judgment('POOR', '11', 2.2, 200)], round);
    expect(round.map((entry) => missed.has(entry))).toEqual([false, false, true, false]);
  });

  it('skips an empty POOR, which has no note', () => {
    const missed = new MissedNotes();
    missed.follow([judgment('POOR', '11', 1.5)], notes);
    expect(notes.some((entry) => missed.has(entry))).toBe(false);
  });
});
