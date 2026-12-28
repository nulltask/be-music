import { describe, expect, test } from 'vite-plus/test';
import { firstScoreCaption, namesPlayersOnScore, secondScoreCaption } from './score-caption.ts';

const rect = { x: 0, y: 0, w: 10, h: 10 };
const secondSide = { gauge: rect, score: rect, hiSpeed: rect };

describe('score captions', () => {
  test('a single playfield shows SCORE, whoever plays', () => {
    const cabinet = { doublePlay: false };
    expect(namesPlayersOnScore(cabinet)).toBe(false);
    expect(firstScoreCaption(cabinet, { playerName: 'Player One' })).toBe('SCORE');
  });

  test('the wide layout keeps the names on its plates', () => {
    const cabinet = { doublePlay: false, secondSide };
    expect(firstScoreCaption(cabinet, { playerName: 'Player One' })).toBe('1P SCORE');
    expect(secondScoreCaption(cabinet, { secondPlayer: { name: 'Rival One' } as never })).toBe('2P SCORE');
  });

  test('the narrow double-play layout names each side’s player on its score panel', () => {
    const cabinet = { doublePlay: true, secondSide };
    expect(namesPlayersOnScore(cabinet)).toBe(true);
    expect(firstScoreCaption(cabinet, { playerName: 'Player One' })).toBe('1P Player One');
    expect(secondScoreCaption(cabinet, { secondPlayer: { name: 'Rival One' } as never })).toBe('2P Rival One');
    expect(firstScoreCaption(cabinet, {})).toBe('1P SCORE');
    expect(secondScoreCaption(cabinet, { secondPlayer: { name: ' ' } as never })).toBe('2P SCORE');
  });

  test('a double-play chart played alone keeps its name in the chart panel', () => {
    expect(namesPlayersOnScore({ doublePlay: true })).toBe(false);
  });
});
