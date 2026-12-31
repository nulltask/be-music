// What the routes' tests share.

import type { PlayScene, SelectScene } from '@be-music/player-browser/host';
import { EMPTY_PLAYER_TOTALS } from '@be-music/player-engine/records';
import type { BeMusicReplay } from '@be-music/player-engine/replay';
import { vi } from 'vite-plus/test';
import { createMemoryReplaySlotBackend, ReplaySlotStore, type ReplayAutoSaveRule } from '../services/replay-slots.ts';
import type { PlayerRouter, PlayerScene } from '../types.ts';
import { PlaySettlement, type PlaySettlementDeps } from './play-settlement.ts';
import { SceneRouter } from './scene-router.ts';

/** The scene router on a stage that shows nothing: its navigations go stale, and interrupt the run, as the app's do. */
export function stagelessRouter(onInterrupt?: () => void): PlayerRouter {
  return new SceneRouter<PlayerScene, PlayScene, SelectScene>({
    host: { setScene: async () => {} },
    recorder: { finalize: async () => {} },
    ...(onInterrupt !== undefined ? { onInterrupt } : {}),
  });
}

/**
 * What a play leaves, settled by the real {@link PlaySettlement} over records, auto-saves and a Scoreboard that keep
 * what they are handed.
 */
export function settlementHarness(
  options: {
    chartFacts?: PlaySettlementDeps['chartFacts'];
    slotRules?: readonly ReplayAutoSaveRule[];
  } = {},
) {
  const deps = {
    records: {
      /** The key the play in force is recorded under. */
      activePlayRecordKey: undefined as string | undefined,
      takeActivePlayRecordKey: vi.fn<PlaySettlementDeps['records']['takeActivePlayRecordKey']>(function (this: {
        activePlayRecordKey: string | undefined;
      }) {
        const key = this.activePlayRecordKey;
        this.activePlayRecordKey = undefined;
        return key;
      }),
      recordPlayUnder: vi.fn<PlaySettlementDeps['records']['recordPlayUnder']>(),
      recordActivePlay: vi.fn<PlaySettlementDeps['records']['recordActivePlay']>(),
      recordActiveCourseStage: vi.fn<PlaySettlementDeps['records']['recordActiveCourseStage']>(),
      recordCourseResult: vi.fn<PlaySettlementDeps['records']['recordCourseResult']>(),
      recordDanRank: vi.fn<PlaySettlementDeps['records']['recordDanRank']>(),
      peekPlayRecord: vi.fn<PlaySettlementDeps['records']['peekPlayRecord']>(),
      peekCourseRecord: vi.fn<PlaySettlementDeps['records']['peekCourseRecord']>(),
      countPlay: vi.fn<PlaySettlementDeps['records']['countPlay']>(),
      countCourseRun: vi.fn<PlaySettlementDeps['records']['countCourseRun']>(),
      playerTotals: { ...EMPTY_PLAYER_TOTALS, plays: 3 },
    },
    replaySlots: {
      store: new ReplaySlotStore({ backend: createMemoryReplaySlotBackend() }),
      rules: () => options.slotRules ?? (['never', 'never', 'never', 'never'] as const),
    },
    setStatus: vi.fn<PlaySettlementDeps['setStatus']>(),
    replayAutoSave: {
      savePlay: vi.fn<PlaySettlementDeps['replayAutoSave']['savePlay']>(),
      saveCourse: vi.fn<PlaySettlementDeps['replayAutoSave']['saveCourse']>(),
    },
    scoreboard: {
      submitTerms: { submit: true, rule: 'improved' } as PlaySettlementDeps['scoreboard']['submitTerms'],
      maybeSubmit: vi.fn<PlaySettlementDeps['scoreboard']['maybeSubmit']>(),
      maybeSubmitCourse: vi.fn<PlaySettlementDeps['scoreboard']['maybeSubmitCourse']>(),
    },
    chartFacts: options.chartFacts ?? (() => ({ siblings: [], readme: false, replayExists: false })),
    playOptions: {
      current: { scoreTarget: 'MAX', scoreTargetRate: 100 } as PlaySettlementDeps['playOptions']['current'],
    },
    testHook: { recordReplay: vi.fn<(replay: BeMusicReplay | undefined) => void>() },
  };
  return { ...deps, settlement: new PlaySettlement(deps) };
}
