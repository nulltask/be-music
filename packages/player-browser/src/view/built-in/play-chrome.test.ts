import { cabinetStage, resolveScorePace } from '@be-music/player-skin-sdk';
import { Container } from 'pixi.js';
import { expect, test, vi } from 'vite-plus/test';
import {
  renderBuiltInChrome,
  resolveLaneGeometry,
  resolveBeMusicLayout,
  resolveJudgeDetails,
  resolveJudgeOffsetY,
  resolveJudgeTargetDiff,
  collectBGATargets,
  firstBGAVideoSize,
  needsBGALoadingResize,
  type LaneGeometryContext,
  type BeMusicLayoutContext,
  type BGATargetsContext,
  resolveSkinlessGameplayChromeRuntime,
  resolveSongInfoRuntime,
  type BuiltInChromeContext,
  type PlayChromeContext,
  type SkinlessGameplayChromeRuntime,
} from './play-chrome.ts';

const STANDING = {
  score: { total: 100, score: 0, exScore: 0, perfect: 0, great: 0, good: 0, bad: 0, poor: 0 },
  gauge: { current: 20, max: 100, clearThreshold: 80, type: 'GROOVE' },
  lastJudgeUntil: -1,
  judgeSides: { '1P': { until: -1 } },
};

function chromeContext(frame: object = {}): PlayChromeContext {
  const play = {
    resolveChartDurationSeconds: () => 60,
    chartPlayVariant: '7',
    laneChannels: ['11'],
    keyBeamStartedAt: new Map(),
    keyBeamFadeStartedAt: new Map(),
    currentBeat: () => 0,
    nowBPM: () => 150,
    resolveLaneCovers: () => [],
    resolveVisibleMs: () => undefined,
    playClock: () => 0,
    resolveJudgeRuleset: () => 'lr2',
    resolveChartMs: () => 0,
    playMoments: {},
    tempo: 1.25,
  };
  const playFrame = {
    seconds: 0,
    bpm: 150,
    heldLanes: new Set(['11']),
    state: { view: { hiSpeed: { player: 2 } }, combo: 0, maxCombo: 0, judgeTimings: [] },
    standing: STANDING,
    playOptions: { judgePosition: 0 },
    autoPlay: false,
    ...frame,
  };
  return { play, options: {}, audioFrame: undefined, playFrame } as unknown as PlayChromeContext;
}

test('hands the frame’s best record, course, player and lane option to the skin', () => {
  const course = { kind: 'grade', title: 'Dan', stages: [{ title: 'a' }], stageIndex: 0 } as const;
  const runtime = resolveSkinlessGameplayChromeRuntime(
    chromeContext({
      scoreTargets: { bestEXScore: 120 },
      course,
      playerName: 'Taro',
      playOptions: { random1P: 'MIRROR' },
      autoPlay: true,
    }),
  );
  expect(runtime).toMatchObject({
    bestEXScore: 120,
    course,
    playerName: 'Taro',
    random1P: 'MIRROR',
    autoplay: true,
    tempo: 1.25,
    chartBeat: 0,
    keyBeams: { '11': 1 },
  });
  expect(runtime.targetEXScore).toBeUndefined();
});

test('shows the lowest and highest BPM of the readout, and the main BPM the play scrolls at', () => {
  const ctx = chromeContext();
  Object.assign(ctx.play, {
    chartBPMRange: { minBPM: 150, maxBPM: 150, mainBPM: 150 },
    shownBPMRange: { minBPM: 174, maxBPM: 200 },
  });
  expect(resolveSkinlessGameplayChromeRuntime(ctx)).toMatchObject({ minBPM: 174, maxBPM: 200, mainBPM: 150 });
});

test('paces the target and the judgment’s difference by the notes judged, whatever the empty POORs and mine hits', () => {
  // Halfway through a 100-note chart, every note a PGREAT; LR2's POOR counts the presses that hit nothing and the mines.
  const runtimeOf = (emptyPoor: number, minePoor: number) => {
    const hits = { total: 100, score: 0, exScore: 100, perfect: 50, great: 0, good: 0, bad: 0 };
    const score = { ...hits, poor: minePoor, shownPoor: emptyPoor + minePoor, emptyPoor, minePoor };
    const ctx = chromeContext({
      scoreTargets: { targetEXScore: 180, targetLabel: 'RIVAL', bestEXScore: 160 },
      playOptions: { random1P: 'OFF', judgeTargetDiff: true },
      standing: { ...STANDING, score, judgeSides: { '1P': { judge: 'PERFECT', combo: 50, until: 1 } } },
      second: { score, state: { gauge: 20, combo: 0, maxCombo: 0, judgeTimings: [] } },
    });
    return resolveSkinlessGameplayChromeRuntime(ctx);
  };
  const clean = runtimeOf(0, 0);
  const stray = runtimeOf(20, 5);
  expect(resolveScorePace(clean)).toMatchObject({ target: { pace: 90, diff: 10 }, best: { pace: 80 } });
  expect(resolveScorePace(stray)).toMatchObject({ target: { pace: 90, diff: 10 }, best: { pace: 80 } });
  expect(stray.judgeSides?.[0]?.targetDiff).toBeDefined();
  expect(stray.judgeSides?.[0]?.targetDiff).toEqual(clean.judgeSides?.[0]?.targetDiff);
  // The POOR shown keeps them, and so does the BP of either player.
  expect(stray).toMatchObject({ poor: 25, judgmentTotals: { judgedNotes: 50, comboBreaks: 0, missCount: 25 } });
  expect(stray.secondPlayer).toMatchObject({ poor: 25, judgmentTotals: { judgedNotes: 50, missCount: 25 } });
});

test('hands the skin a 9 KEY gauge and its clear border in percent, for either player', () => {
  const gauge = { current: 102, max: 120, clearThreshold: 84, type: 'NORMAL' };
  const state = { combo: 0, maxCombo: 0, judgeTimings: [], gauge: 85 };
  const runtime = resolveSkinlessGameplayChromeRuntime(
    chromeContext({ standing: { ...STANDING, gauge }, second: { score: STANDING.score, state, gauge } }),
  );
  expect(runtime).toMatchObject({ gauge: 85, clearThreshold: 70 });
  expect(runtime.secondPlayer).toMatchObject({ gauge: 85, clearThreshold: 70 });
});

test('leaves out a best record of zero and what a frame does not carry', () => {
  const runtime = resolveSkinlessGameplayChromeRuntime(
    chromeContext({ scoreTargets: { bestEXScore: 0 }, playOptions: { random1P: 'OFF' } }),
  );
  expect(runtime.bestEXScore).toBeUndefined();
  expect(runtime.course).toBeUndefined();
  expect(runtime.playerName).toBeUndefined();
  expect(resolveSkinlessGameplayChromeRuntime(chromeContext()).random1P).toBeUndefined();
});

test('shows a BGA none of whose files loaded as no BGA, so the monitor reads SOUND ONLY', () => {
  const runtimeWith = (play: Record<string, unknown>) => {
    const ctx = chromeContext();
    Object.assign((ctx as unknown as { play: Record<string, unknown> }).play, play);
    return resolveSkinlessGameplayChromeRuntime(ctx).hasBGA;
  };
  expect(runtimeWith({ hasBGA: true })).toBe(true);
  expect(runtimeWith({ hasBGA: true, bgaMissing: false })).toBe(true);
  expect(runtimeWith({ hasBGA: true, bgaMissing: true })).toBe(false);
  expect(runtimeWith({ hasBGA: false })).toBe(false);
  // The camera fills the frame whatever the chart's BGA did.
  expect(runtimeWith({ hasBGA: true, bgaMissing: true, bgaCamera: {} })).toBe(true);
});

test('forwards a draw-local runtime without resolving or mutating it again', () => {
  const pool = () => ({ begin: vi.fn(), end: vi.fn() });
  const ctx = {
    skinLayer: new Container(),
    overlayLayer: new Container(),
    bgaLayer: new Container(),
    skinLayerPool: pool(),
    overlayLayerPool: pool(),
    get play() {
      throw new Error('must use the supplied snapshot');
    },
  } as unknown as BuiltInChromeContext;
  const first = Object.freeze({ score: 10, judgeSides: Object.freeze([]) }) as unknown as SkinlessGameplayChromeRuntime;
  const next = Object.freeze({ score: 20, judgeSides: Object.freeze([]) }) as unknown as SkinlessGameplayChromeRuntime;
  const retained: SkinlessGameplayChromeRuntime[] = [];
  renderBuiltInChrome(ctx, ({ runtime }) => retained.push(runtime), first);
  renderBuiltInChrome(ctx, ({ runtime }) => retained.push(runtime), next);
  expect(retained).toEqual([first, next]);
  expect(retained[0]).toBe(first);
  expect(retained[0]!.score).toBe(10);
  expect(ctx.skinLayerPool.begin).toHaveBeenCalledTimes(2);
  expect(ctx.skinLayerPool.end).toHaveBeenCalledTimes(2);
  expect(ctx.overlayLayerPool.end).toHaveBeenCalledTimes(2);
  ctx.skinLayer.destroy();
  ctx.overlayLayer.destroy();
  ctx.bgaLayer.destroy();
});

test('keeps rendered lanes, chrome and BGA aligned when switching between DP and two players', () => {
  const ctx = {
    play: {
      laneChannels: ['16', '11', '12', '13', '14', '15', '18', '19', '21', '22', '23', '24', '25', '28', '29', '26'],
      chartPlayVariant: '14',
      twoPlayer: false,
    },
    playFrame: { playOptions: { judgePosition: 0 } },
    beMusicStage: cabinetStage,
    layoutMode: 'standard',
  } as unknown as LaneGeometryContext & BeMusicLayoutContext & BGATargetsContext;
  const dp = resolveLaneGeometry(ctx);
  const dpLayout = resolveBeMusicLayout(ctx);
  const play = ctx.play as unknown as { twoPlayer: boolean };
  play.twoPlayer = true;
  const battle = resolveLaneGeometry(ctx);
  const battleLayout = resolveBeMusicLayout(ctx);
  expect(battle).not.toBe(dp);
  expect(battleLayout).not.toBe(dpLayout);
  expect(resolveLaneGeometry(ctx)).toBe(battle);
  expect(resolveBeMusicLayout(ctx)).toBe(battleLayout);
  expect(battle.lanes.map(({ x, w }) => ({ x, w }))).toEqual(battleLayout.lanes.map(({ x, w }) => ({ x, w })));
  const targets: Parameters<typeof collectBGATargets>[1] = [];
  collectBGATargets(ctx, targets);
  expect(targets[0]).toMatchObject(battleLayout.bga!);
  play.twoPlayer = false;
  expect(resolveLaneGeometry(ctx)).toEqual(dp);
  expect(resolveBeMusicLayout(ctx)).toEqual(dpLayout);
});

test('passes the presented ghost side independently of autoplay options', () => {
  const ctx = chromeContext();
  const play = ctx.play as unknown as { ghostSide: '2P' };
  play.ghostSide = '2P';
  expect(resolveSkinlessGameplayChromeRuntime(ctx).ghostSide).toBe('2P');
});

test('a video changes the monitor and target width together while keeping their height', () => {
  const video = { videoWidth: 1600, videoHeight: 900 };
  let seconds = -1;
  const base = {
    play: {
      laneChannels: ['16', '11', '12', '13', '14', '15', '18', '19'],
      chartPlayVariant: '7',
      bgaTimeline: {
        base: [
          { seconds: 0, bmpKey: 'image' },
          { seconds: 2, bmpKey: '01' },
          { seconds: 4, bmpKey: 'image' },
        ],
      },
      bgaVideos: new Map([['01', { video }]]),
    },
    playFrame: {
      playOptions: { judgePosition: 0 },
      get seconds() {
        return seconds;
      },
    },
    beMusicStage: cabinetStage,
    layoutMode: 'standard',
    bgaResizeProgress: 0,
  } as unknown as LaneGeometryContext & BeMusicLayoutContext & BGATargetsContext;
  const ctx = { ...base, bgaVideoSize: firstBGAVideoSize(base.play) };
  const square = resolveBeMusicLayout(ctx).bga!;
  expect(square.w).toBe(square.h);
  expect(needsBGALoadingResize(ctx)).toBe(true);
  const wide = resolveBeMusicLayout({ ...ctx, bgaResizeProgress: 1 }).bga!;
  const animating = { ...ctx, bgaResizeProgress: 0.5 };
  const halfway = resolveBeMusicLayout(animating).bga!;
  expect(halfway.w).toBeCloseTo((square.w + wide.w) / 2);
  const targets: Parameters<typeof collectBGATargets>[1] = [];
  collectBGATargets(animating, targets);
  expect(targets[0]).toMatchObject(halfway);
  expect(targets[0]?.preserveVideoAspect).toBe(true);
  for (seconds of [0, 2, 4]) {
    expect(resolveBeMusicLayout({ ...ctx, bgaResizeProgress: 1 }).bga).toEqual(wide);
  }
  video.videoWidth = 900;
  video.videoHeight = 1600;
  expect(resolveBeMusicLayout({ ...ctx, bgaResizeProgress: 1 }).bga).toEqual(wide);
  const portrait = resolveBeMusicLayout({
    ...ctx,
    bgaResizeProgress: 1,
    bgaVideoSize: firstBGAVideoSize(ctx.play),
  }).bga!;
  expect(portrait.h).toBe(wide.h);
  expect(portrait.w / portrait.h).toBeCloseTo(900 / 1600);
  expect(portrait.x + portrait.w / 2).toBeCloseTo(wide.x + wide.w / 2);
  video.videoWidth = video.videoHeight;
  expect(needsBGALoadingResize({ ...ctx, bgaVideoSize: firstBGAVideoSize(ctx.play) })).toBe(false);
  video.videoWidth = 0;
  expect(needsBGALoadingResize({ ...ctx, bgaVideoSize: firstBGAVideoSize(ctx.play) })).toBe(false);
});

test("shows a NONSTOP stage's song, crossfading from the previous stage's as its window starts", () => {
  const base = chromeContext();
  const ctx = {
    ...base,
    play: { ...base.play, chart: { title: 'Course', artist: 'Course artist', genre: 'Mix' } },
    options: {
      nonstop: {
        stages: [
          { windowStart: 0, songInfo: { title: 'A', artist: 'Artist A', genre: 'Genre A' } },
          { windowStart: 30, songInfo: { artist: 'Artist B' } },
        ],
      },
    },
  } as unknown as PlayChromeContext;
  expect(resolveSongInfoRuntime(ctx, 10)).toEqual({ chartTitle: 'A', chartArtist: 'Artist A', chartGenre: 'Genre A' });
  // Stage 2 names no title: the stitched chart's (the course's) stands in.
  expect(resolveSongInfoRuntime(ctx, 30.3)).toEqual({
    chartTitle: 'Course',
    chartArtist: 'Artist B',
    chartGenre: undefined,
    songInfoFade: { chartTitle: 'A', chartArtist: 'Artist A', chartGenre: 'Genre A', progress: expect.closeTo(0.5) },
  });
  expect(resolveSongInfoRuntime(ctx, 40).songInfoFade).toBeUndefined();
  // Without NONSTOP, the chart's own song.
  expect(resolveSongInfoRuntime({ ...ctx, options: {} } as PlayChromeContext, 30.3)).toEqual({
    chartTitle: 'Course',
    chartArtist: 'Course artist',
    chartGenre: 'Mix',
  });
});

test('the judgment position is a share of the lanes’ height, down for a positive value', () => {
  expect(resolveJudgeOffsetY(0, 40, 440)).toBe(0);
  expect(resolveJudgeOffsetY(25, 40, 440)).toBe(100);
  expect(resolveJudgeOffsetY(-30, 40, 440)).toBe(-120);
});

test('the judge detail follows the option: off, the plate’s own timing, or the keys’ and the scratch’s apart', () => {
  const timings = {
    last: { judge: 'GREAT' as const, deltaMs: -12, until: 10 },
    keys: { judge: 'GREAT' as const, deltaMs: -12, until: 10 },
    scratch: { judge: 'GOOD' as const, deltaMs: 30, until: 9.8 },
  };
  expect(resolveJudgeDetails({ judgeDetail: 'OFF', judgeDetailSplit: false }, timings, 9.5)).toEqual([]);
  expect(resolveJudgeDetails(undefined, timings, 9.5)).toEqual([]);
  expect(resolveJudgeDetails({ judgeDetail: 'FAST_SLOW', judgeDetailSplit: false }, timings, 9.5)).toEqual([
    { text: 'FAST', tone: 'fast' },
  ]);
  expect(resolveJudgeDetails({ judgeDetail: 'MS', judgeDetailSplit: false }, timings, 9.5)).toEqual([
    { text: '-12 ms', tone: 'fast' },
  ]);
  // Apart: the scratch's first, then the keys', each while it still shows.
  expect(resolveJudgeDetails({ judgeDetail: 'FAST_SLOW', judgeDetailSplit: true }, timings, 9.5)).toEqual([
    { text: 'SLOW', tone: 'slow', lane: 'scratch' },
    { text: 'FAST', tone: 'fast', lane: 'keys' },
  ]);
  expect(resolveJudgeDetails({ judgeDetail: 'FAST_SLOW', judgeDetailSplit: true }, timings, 9.9)).toEqual([
    { text: 'FAST', tone: 'fast', lane: 'keys' },
  ]);
  // An untimed judgment on the plate (a miss) shows no detail of its own.
  expect(resolveJudgeDetails({ judgeDetail: 'MS', judgeDetailSplit: false }, { keys: timings.keys }, 9.5)).toEqual([]);
  expect(resolveJudgeDetails({ judgeDetail: 'MS', judgeDetailSplit: false }, undefined, 9.5)).toEqual([]);
});

test('the judgment’s target difference follows its own option and the score graph’s pace', () => {
  // 50 of 100 notes judged at 80 EX: AAA (178 of 200) paces 89 by now.
  const score = { exScore: 80, exScoreMax: 200, totalNotes: 100, perfect: 30, great: 20, good: 0, bad: 0, poor: 0 };
  expect(resolveJudgeTargetDiff({ judgeTargetDiff: false }, score)).toBeUndefined();
  expect(resolveJudgeTargetDiff(undefined, score)).toBeUndefined();
  expect(resolveJudgeTargetDiff({ judgeTargetDiff: true }, score)).toEqual({ diff: -9, text: '-9', tone: 'behind' });
  // A target the host paces (a ghost) is read as it stands.
  expect(
    resolveJudgeTargetDiff({ judgeTargetDiff: true }, { ...score, targetEXScore: 150, targetPaceEXScore: 68 }),
  ).toEqual({ diff: 12, text: '+12', tone: 'ahead' });
});

test.each([
  ['26', '14'],
  ['17', '7'],
] as const)('shows a foot pedal chart on %s as one 7 KEY side with one judgment plate', (pedal, chartPlayVariant) => {
  const judgeSides = {
    '1P': { until: 1, judge: 'GREAT', combo: 3, timings: {} },
    '2P': { until: 1, judge: 'POOR', combo: 0, timings: {} },
  };
  const context = chromeContext({ standing: { ...STANDING, judgeSides } });
  Object.assign(context.play, {
    chartPlayVariant,
    footPedalChannel: pedal,
    laneChannels: ['11', '12', '13', '14', '15', '18', '19', pedal, '16'],
  });
  const runtime = resolveSkinlessGameplayChromeRuntime(context);
  expect(runtime.playVariant).toBe('7');
  expect(runtime.judgeSides?.map((state) => state.side)).toEqual(['1P']);
});

test('lays the lanes out again when the foot pedal changes', () => {
  const play = {
    chartPlayVariant: '7',
    laneChannels: ['11', '12', '13', '14', '15', '18', '19', '17', '16'],
  };
  const context = {
    play,
    layoutMode: 'standard',
    beMusicStage: cabinetStage,
    laneGeometryCache: undefined,
  } as unknown as LaneGeometryContext;
  const plain = resolveLaneGeometry(context);
  expect(resolveLaneGeometry(context)).toBe(plain);
  Object.assign(play, { footPedalChannel: '17' });
  const pedal = resolveLaneGeometry(context);
  expect(pedal.lanes.find((lane) => lane.channel === '17')).toMatchObject({ isPedal: true, side: '1P' });
});

test('takes the size of the video the chart starts by itself when no base video is loaded', () => {
  const own = { video: { videoWidth: 640, videoHeight: 480 } };
  const base = { video: { videoWidth: 1280, videoHeight: 720 } };
  const size = (videos: Record<string, unknown>, nonstop?: unknown) =>
    firstBGAVideoSize({
      bgaTimeline: { videoFile: { seconds: 0, bmpKey: 'videofile:0' }, base: [{ seconds: 0, bmpKey: '01' }] },
      bgaVideos: new Map(Object.entries(videos)),
      nonstopBGATimelines: nonstop,
    } as unknown as Parameters<typeof firstBGAVideoSize>[0]);
  expect(size({ 'videofile:0': own })).toEqual({ width: 640, height: 480 });
  expect(size({ 'videofile:0': own, '01': base })).toEqual({ width: 1280, height: 720 });
  expect(size({ 'videofile:1': own }, [{}, { videoFile: { seconds: 5, bmpKey: 'videofile:1' } }])).toEqual({
    width: 640,
    height: 480,
  });
});
