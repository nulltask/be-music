import { describe, expect, test } from 'vite-plus/test';
import { findBestCandidate, findClosestCandidateInWindow, findLaneSoundCandidate } from './judging.ts';

describe('judging helpers', () => {
  test('findClosestCandidateInWindow picks the nearest unconsumed candidate on the requested lane', () => {
    const notes = [
      { channel: '11', seconds: 0.9, hit: false },
      { channel: '12', seconds: 1.0, hit: false },
      { channel: '11', seconds: 1.03, hit: true },
      { channel: '11', seconds: 1.04, hit: false },
      { channel: '11', seconds: 1.2, hit: false },
    ];

    expect(
      findClosestCandidateInWindow(notes, {
        channel: '11',
        nowSec: 1,
        judgeWindowSec: 0.08,
        sortedBySeconds: true,
        isConsumed: (note) => note.hit,
      }),
    ).toBe(notes[3]);
  });

  test('findClosestCandidateInWindow can start at a lower-bound index for sorted scans', () => {
    const notes = [
      { channel: '11', seconds: 0.5 },
      { channel: '11', seconds: 0.9 },
      { channel: '11', seconds: 1.02 },
      { channel: '11', seconds: 1.2 },
    ];

    expect(
      findClosestCandidateInWindow(notes, {
        channel: '11',
        nowSec: 1,
        judgeWindowSec: 0.05,
        startIndex: 2,
        sortedBySeconds: true,
      }),
    ).toBe(notes[2]);
  });

  test('findBestCandidate delegates to the shared closest-candidate rules', () => {
    const channels = new Set(['11']);
    const notes = [
      { channel: '11', seconds: 0.95, judged: true },
      { channel: '11', seconds: 1.03, judged: false },
      { channel: '12', seconds: 1.0, judged: false },
    ];

    expect(findBestCandidate(notes, channels, 1, 0.05)).toBe(notes[1]);
  });

  test('findLaneSoundCandidate keeps the lane sound until the lane gets to the next note', () => {
    const channels = new Set(['11']);
    const notes = [
      { channel: '11', seconds: 1.0, judged: true },
      { channel: '12', seconds: 1.2, judged: false },
      { channel: '11', seconds: 1.5, judged: false },
    ];

    expect(findLaneSoundCandidate(notes, channels, 1.3, 0.05)).toBe(notes[0]);
    expect(findLaneSoundCandidate(notes, channels, 1.46, 0.05)).toBe(notes[0]);
    expect(findLaneSoundCandidate(notes, channels, 1.5, 0.05)).toBe(notes[2]);
  });

  test('findLaneSoundCandidate moves on to a note judged ahead of its time, and to no other', () => {
    const channels = new Set(['11']);
    const notes = [
      { channel: '11', seconds: 1.0, judged: true },
      { channel: '11', seconds: 1.5, judged: true },
      { channel: '11', seconds: 1.52, judged: true, invisible: true },
      { channel: '11', seconds: 1.54, judged: false },
    ];

    expect(findLaneSoundCandidate(notes, channels, 1.46, 0.1)).toBe(notes[1]);
    // Past the reach of a judgment, as after a seek back.
    expect(findLaneSoundCandidate(notes, channels, 1.2, 0.1)).toBe(notes[0]);
    // An invisible note is the lane's sound once it has passed.
    expect(findLaneSoundCandidate(notes, channels, 1.52, 0.1)).toBe(notes[2]);
  });

  test('findLaneSoundCandidate starts at the first note of the lane, never an invisible one', () => {
    const channels = new Set(['11']);
    const notes = [
      { channel: '12', seconds: 0.5, judged: false },
      { channel: '11', seconds: 0.8, judged: false, invisible: true },
      { channel: '11', seconds: 1.0, judged: false },
    ];

    expect(findLaneSoundCandidate(notes, channels, 0.1, 0.05)).toBe(notes[2]);
    expect(findLaneSoundCandidate(notes.slice(0, 2), channels, 0.1, 0.05)).toBeUndefined();
  });

  test('findLaneSoundCandidate passes over the notes that are not on the lane', () => {
    const channels = new Set(['11']);
    const notes = [
      { channel: '11', seconds: 1.0, judged: false, hidden: false },
      { channel: '11', seconds: 1.2, judged: false, hidden: true },
    ];

    expect(findLaneSoundCandidate(notes, channels, 1.3, 0.05)).toBe(notes[1]);
    expect(findLaneSoundCandidate(notes, channels, 1.3, 0.05, (note) => !note.hidden)).toBe(notes[0]);
  });
});
