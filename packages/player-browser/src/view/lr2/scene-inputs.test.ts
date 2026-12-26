import type { ChartRanking } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { LR2FrameRate, lr2ChartFactsOf, lr2ClockNow, lr2RankingTimerStart, lr2ResultRanking } from './scene-inputs.ts';

const RIVAL = { name: 'RIVAL', exScore: 900, lamp: 'HARD' } as const;
const LOADED: ChartRanking = { state: 'loaded', sinceMs: 200, players: 9, rival: RIVAL };

it('reads the local time of day with the month from 1', () => {
  expect(lr2ClockNow(new Date(2026, 11, 26, 14, 5, 9))).toEqual({
    year: 2026,
    month: 12,
    day: 26,
    hour: 14,
    minute: 5,
    second: 9,
  });
});

it('gives the frame rate of the last full second', () => {
  const rate = new LR2FrameRate();
  for (let frame = 0; frame < 50; frame += 1) expect(rate.tick(frame * 20)).toBe(0);
  expect(rate.tick(1000)).toBe(50);
  // Held until the next second is over.
  expect(rate.tick(1010)).toBe(50);
  for (let frame = 0; frame < 24; frame += 1) rate.tick(1040 + frame * 40);
  expect(rate.tick(2000)).toBe(26);
});

describe('the internet ranking on an LR2 skin', () => {
  it('reads the rival of the ranking as the rival', () => {
    expect(lr2ChartFactsOf({ ranking: LOADED })).toEqual({ ranking: LOADED, rival: RIVAL });
    expect(lr2ChartFactsOf({ hashes: { md5: 'aa' } })).toEqual({ hashes: { md5: 'aa' } });
  });

  it('shows a result the ranking its play was sent to, and only the reason for one not sent', () => {
    expect(lr2ResultRanking(undefined)).toEqual({});
    const sent = { ...LOADED, message: 'SENT' };
    expect(lr2ResultRanking(sent)).toEqual({ ranking: sent, rival: RIVAL, rankingMessage: 'SENT' });
    expect(lr2ResultRanking({ state: 'offline', message: 'NOT SENT' })).toEqual({ rankingMessage: 'NOT SENT' });
  });

  it('runs 177 while the reading waits on select, and 172-174 for a skin of beatoraja’s dialect alone', () => {
    const waiting: ChartRanking = { state: 'waiting', sinceMs: 100 };
    expect(lr2RankingTimerStart(177, waiting, 'select', 'lr2')).toBe(100);
    expect(lr2RankingTimerStart(177, waiting, 'result', 'lr2')).toBeUndefined();
    expect(lr2RankingTimerStart(177, LOADED, 'select', 'lr2')).toBeUndefined();
    expect(lr2RankingTimerStart(173, LOADED, 'select', 'lr2')).toBeUndefined();
    expect(lr2RankingTimerStart(173, LOADED, 'select', 'beatoraja')).toBe(200);
    expect(lr2RankingTimerStart(177, waiting, 'select', 'beatoraja')).toBeUndefined();
  });
});
