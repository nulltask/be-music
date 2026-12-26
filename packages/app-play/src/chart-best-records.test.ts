import { describe, expect, it } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import type { BestRecord } from '@be-music/player-engine/records';
import type { LibraryChart } from '@be-music/player-scene-model';
import { LEGACY_DX_RULESET_ID } from '@be-music/player-engine/ruleset';
import { seedPlaceholderChartFingerprint } from './services/library-chart-fingerprint.ts';
import {
  BestRecordKeyIndex,
  chartCopiesItself,
  courseStageRecordKey,
  parseChartBestRecords,
  playRecordKey,
  recordKeyRuleset,
  rulesetRecordKey,
  rulesetRecords,
  serializeChartBestRecords,
  slotRecordKey,
  chartBestRecordKey,
  unreadScoreProfiles,
} from './chart-best-records.ts';

describe('chartBestRecordKey', () => {
  it('prefers the chart SHA-256 and falls back to the chart path', () => {
    expect(chartBestRecordKey({ chartPath: 'a/b.bms' }, 'abc123')).toBe('sha256:abc123');
    expect(chartBestRecordKey({ chartPath: 'a/b.bms' }, undefined)).toBe('path:a/b.bms');
    expect(chartBestRecordKey({ chartPath: 'a/b.bms' }, '')).toBe('path:a/b.bms');
  });
});

describe('rulesetRecordKey / rulesetRecords', () => {
  it('keys a chart’s or course’s record by the judge ruleset first', () => {
    expect(rulesetRecordKey('lr2', 'sha256:abc')).toBe('lr2:sha256:abc');
    expect(rulesetRecordKey('beatoraja', 'course:grade::a,b')).toBe('beatoraja:course:grade::a,b');
  });

  it('reads the ruleset back, and keys an LR2 separate lamp beside the ordinary record', () => {
    expect(recordKeyRuleset('lr2:sha256:abc')).toBe('lr2');
    expect(recordKeyRuleset('dx:path:a.bms')).toBe('dx');
    expect(recordKeyRuleset('plugout:sha256:abc')).toBe('plugout');
    expect(recordKeyRuleset('sha256:abc')).toBeUndefined();
    expect(slotRecordKey('lr2:sha256:abc', 'main')).toBe('lr2:sha256:abc');
    expect(slotRecordKey('lr2:sha256:abc', 'd-battle')).toBe('lr2:d-battle:sha256:abc');
    expect(slotRecordKey('lr2:path:a.bms', 'extra')).toBe('lr2:extra:path:a.bms');
    // A slot key still parses as its ruleset's record.
    const stored = serializeChartBestRecords(new Map([['lr2:sp-to-dp:sha256:abc', { lamp: 'HARD' as const }]]));
    expect(parseChartBestRecords(stored).get('lr2:sp-to-dp:sha256:abc')).toEqual({ lamp: 'HARD' });
    expect(
      parseChartBestRecords(
        serializeChartBestRecords(new Map([['beatoraja:sha256:abc', { lamp: 'LIGHT_ASSIST_EASY' as const }]])),
      ).get('beatoraja:sha256:abc'),
    ).toEqual({ lamp: 'LIGHT_ASSIST_EASY' });
  });

  it('reads one ruleset’s records by the chart’s or course’s own key', () => {
    const records = new Map([
      ['lr2:sha256:abc', { lamp: 'FULL_COMBO' as const }],
      ['beatoraja:sha256:abc', { lamp: 'MAX' as const }],
    ]);
    expect(rulesetRecords(records, 'lr2').get('sha256:abc')?.lamp).toBe('FULL_COMBO');
    expect(rulesetRecords(records, 'beatoraja').get('sha256:abc')?.lamp).toBe('MAX');
    expect(rulesetRecords(records, 'dx').get('sha256:abc')).toBeUndefined();
  });
});

describe('parseChartBestRecords / serializeChartBestRecords', () => {
  it('round-trips records of every ruleset', () => {
    const records = new Map([
      ['lr2:sha256:abc', { lamp: 'FULL_COMBO' as const, exScore: 900, maxCombo: 450, missCount: 0, playCount: 2 }],
      ['beatoraja:sha256:abc', { lamp: 'MAX' as const, exScore: 910, playCount: 1 }],
      ['dx:path:x.bms', { lamp: 'FAILED' as const, playCount: 1 }],
      ['plugout:sha256:abc', { lamp: 'PERFECT' as const, exScore: 880, playCount: 3 }],
    ]);
    expect(JSON.parse(serializeChartBestRecords(records)).version).toBe(0);
    expect(parseChartBestRecords(serializeChartBestRecords(records))).toEqual(records);
    const current = new Map([['beatoraja:a', { lamp: 'EX_HARD' as const }]]);
    expect(parseChartBestRecords(serializeChartBestRecords(current))).toEqual(current);
  });

  it('round-trips the counts and facts of the plays', () => {
    const records = new Map<string, BestRecord>([
      [
        'lr2:sha256:abc',
        {
          lamp: 'HARD',
          exScore: 900,
          playCount: 3,
          clearCount: 2,
          failCount: 1,
          score: 180_000,
          judgments: { perfect: 400, great: 100, good: 10, bad: 3, poor: 2, emptyPoor: 7 },
          earlyLate: {
            PERFECT: { early: 200, late: 200 },
            GREAT: { early: 60, late: 40 },
            GOOD: { early: 4, late: 6 },
            BAD: { early: 1, late: 2 },
            POOR: { early: 0, late: 2 },
          },
          lastPlayedAtMs: 1_700_000_000_000,
          lr2ClearOptions: 0x10102,
        },
      ],
    ]);
    expect(parseChartBestRecords(serializeChartBestRecords(records))).toEqual(records);
  });

  it('drops judgment counts that are not a whole list of counts, and keeps the rest of the record', () => {
    const record = (fields: object) =>
      JSON.stringify({ version: 0, records: { 'lr2:a': { lamp: 'HARD', ...fields } } });
    for (const fields of [
      { judgments: [1, 2, 3] },
      { judgments: [1, 2, 3, 4, 5, -6] },
      { judgments: { perfect: 1 } },
      { earlyLate: [1, 2] },
      { earlyLate: 'x' },
      { lastPlayedAtMs: 'yesterday', lr2ClearOptions: -1 },
    ])
      expect(parseChartBestRecords(record(fields)).get('lr2:a')).toEqual({ lamp: 'HARD' });
  });

  it('yields no records for missing, unreadable, or older data', () => {
    expect(parseChartBestRecords(null).size).toBe(0);
    expect(parseChartBestRecords('{not json').size).toBe(0);
    expect(parseChartBestRecords('[]').size).toBe(0);
    for (const version of [1, 2, 3, 4]) {
      expect(parseChartBestRecords(JSON.stringify({ version, records: { 'lr2:a': { lamp: 'MAX' } } })).size).toBe(0);
    }
  });

  it('drops entries whose key names no judge ruleset, whose lamp is unknown, or whose counts are malformed', () => {
    const raw = JSON.stringify({
      version: 0,
      records: {
        'sha256:abc': { lamp: 'HARD' },
        'lr2:bad': { lamp: 'SUPER_CLEAR', exScore: 10 },
        'lr2:ok': { lamp: 'HARD', exScore: -1, maxCombo: 1.5, missCount: '3', playCount: 4 },
      },
    });
    expect([...parseChartBestRecords(raw)]).toEqual([['lr2:ok', { lamp: 'HARD', playCount: 4 }]]);
  });
});

describe('playRecordKey', () => {
  const chartEntry = { chartPath: 'Songs/a/main.bms' };
  const played = { autoPlay: false, replay: false, course: false, tempo: 1, judgeRuleset: 'lr2' as const };

  it('records a played chart under its hash and the judge ruleset it ran under', () => {
    expect(playRecordKey(chartEntry, 'abc', played)).toBe('lr2:sha256:abc');
    expect(playRecordKey(chartEntry, undefined, played)).toBe('lr2:path:Songs/a/main.bms');
    expect(playRecordKey(chartEntry, 'abc', { ...played, judgeRuleset: 'dx' })).toBe('dx:sha256:abc');
  });

  it('leaves the records alone for auto play, a replay, a course stage and another tempo', () => {
    expect(playRecordKey(chartEntry, 'abc', { ...played, autoPlay: true })).toBeUndefined();
    expect(playRecordKey(chartEntry, 'abc', { ...played, replay: true })).toBeUndefined();
    expect(playRecordKey(chartEntry, 'abc', { ...played, course: true })).toBeUndefined();
    expect(playRecordKey(chartEntry, 'abc', { ...played, tempo: 1.1 })).toBeUndefined();
  });
});

describe('course stage records', () => {
  const chartEntry = { chartPath: 'Songs/a/main.bms' };

  it('keys an EXPERT / GRADE stage under its chart, not when auto-played, replayed or at another tempo', () => {
    const played = { autoPlay: false, replay: false, tempo: 1, judgeRuleset: 'beatoraja' as const };
    expect(courseStageRecordKey(chartEntry, 'abc', played)).toBe('beatoraja:sha256:abc');
    expect(courseStageRecordKey(chartEntry, 'abc', { ...played, autoPlay: true })).toBeUndefined();
    expect(courseStageRecordKey(chartEntry, 'abc', { ...played, replay: true })).toBeUndefined();
    expect(courseStageRecordKey(chartEntry, 'abc', { ...played, tempo: 0.9 })).toBeUndefined();
  });
});

describe('chartCopiesItself', () => {
  const entry = (header: string, chartPath = 'song/chart.bms') =>
    ({ chartPath, chart: parseBMS(`#BPM 120\n${header}\n#00111:01\n#00116:01\n`) }) as LibraryChart;

  it('is true for a single-play chart whose NOTES COPY / DBLCOPY makes it double play (#932)', () => {
    expect(chartCopiesItself(entry('#OPTION 774:NOTES_COPY'))).toBe(true);
    expect(chartCopiesItself(entry('#OPTION 774:NOTES_DBLCOPY'))).toBe(true);
  });

  it('is false without a copy, or where a copy does nothing', () => {
    expect(chartCopiesItself(entry(''))).toBe(false);
    expect(chartCopiesItself(entry('#OPTION 774:NOTES_DOUBLE'))).toBe(false);
    expect(chartCopiesItself(entry('#OPTION 774:NOTES_COPY\n#OPTION 774:NOTES_OFF'))).toBe(false);
    expect(chartCopiesItself(entry('#OPTION 774:NOTES_COPY', 'song/chart.pms'))).toBe(false);
  });
});

it('reads the pedal of a #DEFAULT branch, as the song list shows the chart', () => {
  const body = (pedal: string) =>
    parseBMS(`#BPM 120\n#CONDITIONAL 1\n#WHEN COMBO>=9\n#DEFAULT\n${pedal}\n#ENDCONDITIONAL\n#00111:01\n#00118:01`);
  expect(chartBestRecordKey({ chart: body('#00119:01'), chartPath: 'song.bms' }, 'abc')).toBe('v1:7:sha256:abc');
  expect(chartBestRecordKey({ chart: body('#00126:01'), chartPath: 'song.bms' }, 'abc')).toBe('v1:fp26:sha256:abc');
  expect(chartBestRecordKey({ chart: body('#00117:01'), chartPath: 'FP/song.bms' }, 'abc')).toBe('v1:fp17:sha256:abc');
});

it('isolates pedal records by interpretation and keeps legacy scores readable', () => {
  const chart = parseBMS('#BPM 120\n#00111:01\n#00217:01');
  const pedal = chartBestRecordKey({ chart, chartPath: 'FP/song.bms' }, 'abc');
  expect(pedal).toBe('v1:fp17:sha256:abc');
  expect(chartBestRecordKey({ chart, chartPath: 'song.bms' }, 'abc')).toBe('sha256:abc');
  const records = new Map([
    ['lr2:sha256:abc', { lamp: 'HARD' as const }],
    ['lr2:' + pedal, { lamp: 'EASY' as const }],
  ]);
  expect(parseChartBestRecords(serializeChartBestRecords(records))).toEqual(records);
});
it.each(['#4K', '#OPTION STRICTMINE', '#CONDITIONAL 1\n#DEFAULT\n#00111:01\n#ENDCONDITIONAL', '#001SF:01'])(
  'separates affected records for %s',
  (declaration) => {
    const entry = { chartPath: 'song.bms', chart: parseBMS('#BPM 120\n' + declaration) };
    expect(chartBestRecordKey(entry, undefined)).toMatch(/^v1:.*:path:song.bms$/);
  },
);

describe('BestRecordKeyIndex', () => {
  const index = (...keys: string[]) => new BestRecordKeyIndex(new Map(keys.map((key) => [key, {}])));

  it('marks a chart that is listed before it is read', () => {
    const chart = parseBMS('#BPM 120');
    seedPlaceholderChartFingerprint(chart, 'bmfp0:x');
    const key = chartBestRecordKey({ chart, chartPath: 'a.bms' }, 'abc');
    expect(key).toBe('v1:?:sha256:abc');
    expect(unreadScoreProfiles(`lr2:${key}`)).toBe(1);
    expect(unreadScoreProfiles('lr2:v1:7:sha256:abc')).toBe(0);
    expect(unreadScoreProfiles('lr2:course:grade::v1:7:a,v1:?:b,v1:?:c')).toBe(2);
  });

  it('tells whether a chart has a record without its profile', () => {
    const records = index(
      'lr2:v1:7:sha256:abc',
      'lr2:d-battle:sha256:def',
      'lr2:v1:fp17:path:FP/a.bms',
      'lr2:path:v1:7:b.bms',
    );
    expect(records.hasChart('lr2:sha256:abc')).toBe(true);
    expect(records.hasChart('beatoraja:sha256:abc')).toBe(false);
    expect(records.hasChart('lr2:sha256:def')).toBe(false);
    expect(records.hasChart('lr2:path:FP/a.bms')).toBe(true);
    // A path that reads like a profile is still a path.
    expect(records.hasChart('lr2:path:v1:7:b.bms')).toBe(true);
    expect(records.hasChart('lr2:path:b.bms')).toBe(false);
  });

  it('finds the record of an unread chart by its hash, a revised one before a legacy one', () => {
    const unread = 'lr2:v1:?:sha256:abc';
    expect(index('lr2:sha256:abc').resolve(unread)).toBe('lr2:sha256:abc');
    expect(index('lr2:sha256:abc', 'lr2:v1:fp17:sha256:abc').resolve(unread)).toBe('lr2:v1:fp17:sha256:abc');
    // Another chart's, another ruleset's and a separate lamp's records are not the chart's.
    const others = index('lr2:v1:7:sha256:def', 'beatoraja:v1:7:sha256:abc', 'lr2:d-battle:v1:7:sha256:abc');
    expect(others.resolve(unread)).toBe(unread);
  });

  it('keeps the records of a chart that is read apart', () => {
    const records = index('lr2:sha256:abc', 'lr2:v1:7:sha256:abc');
    expect(records.resolve('lr2:sha256:abc')).toBe('lr2:sha256:abc');
    expect(records.resolve('lr2:v1:fp17:sha256:abc')).toBe('lr2:v1:fp17:sha256:abc');
    expect(index('lr2:v1:7:sha256:abc').resolve('lr2:sha256:abc')).toBe('lr2:sha256:abc');
    expect(index('lr2:v1:7:path:a.bms').resolve('lr2:path:a.bms')).toBe('lr2:path:a.bms');
  });

  it('matches a course stage by stage', () => {
    const stored = 'lr2:course:grade:hcn:a,v1:7:b,v1:?:c';
    const records = index(stored);
    expect(records.resolve('lr2:course:grade:hcn:v1:?:a,v1:?:b,v1:?:c')).toBe(stored);
    expect(records.resolve('lr2:course:grade:hcn:a,v1:7:b,v1:fp26:c')).toBe(stored);
    for (const other of ['hcn:a,b,c', 'hcn:v1:7:a,v1:7:b,c', 'hcn:a,v1:7:b', 'ln:a,v1:7:b,c'])
      expect(records.resolve(`lr2:course:grade:${other}`)).toBe(`lr2:course:grade:${other}`);
    // A NONSTOP key goes on after its last stage.
    const nonstop = 'lr2:course:nonstop::v1:7:a,b:fade:intended';
    expect(index(nonstop).resolve('lr2:course:nonstop::v1:?:a,v1:?:b:fade:intended')).toBe(nonstop);
    expect(index(nonstop).resolve('lr2:course:nonstop::v1:?:a,v1:?:b:fade:lr2')).not.toBe(nonstop);
  });

  it('sees records added and cleared after the first look', () => {
    const records = new Map<string, object>([['lr2:sha256:def', {}]]);
    const keys = new BestRecordKeyIndex(records);
    expect(keys.resolve('lr2:v1:?:sha256:abc')).toBe('lr2:v1:?:sha256:abc');
    records.set('lr2:v1:7:sha256:abc', {});
    expect(keys.resolve('lr2:v1:?:sha256:abc')).toBe('lr2:v1:7:sha256:abc');
    records.clear();
    expect(keys.resolve('lr2:v1:?:sha256:abc')).toBe('lr2:v1:?:sha256:abc');
  });
});

it("reads a record stored under DX Mode's earlier id (ADR 0067)", () => {
  const stored = serializeChartBestRecords(
    new Map([
      [`${LEGACY_DX_RULESET_ID}:sha256:abc`, { lamp: 'HARD' as const }],
      ['lr2:sha256:abc', { lamp: 'EASY' as const }],
    ]),
  );
  const records = parseChartBestRecords(stored);
  expect([...records.keys()]).toEqual(['dx:sha256:abc', 'lr2:sha256:abc']);
  expect(records.get('dx:sha256:abc')).toEqual({ lamp: 'HARD' });
  expect(serializeChartBestRecords(records)).not.toContain(LEGACY_DX_RULESET_ID);
});
