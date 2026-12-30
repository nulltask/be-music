import { isOnePlayerBattleMode, isSPToDPBattleMode, resolveEffectiveBattleMode } from '@be-music/player-engine/lanes';
import type { PlayOptions } from '@be-music/player-scene-model';
import { BEATORAJA_OP } from '../runtime-ids.ts';

/** beatoraja's `PlayStyle`: one side, both sides under one player, or a side for each of two players. */
export type BeatorajaPlayStyle = 'SINGLE' | 'DOUBLE' | 'BATTLE';

type ChartVariant = Parameters<typeof resolveEffectiveBattleMode>[2];

const DOUBLE_VARIANTS: ReadonlySet<string> = new Set(['10', '14', '48']);

/** The play style of a play as it runs, by its own play variant and whether two players play it. */
export function beatorajaPlayStyle(playVariant: string | undefined, twoPlayer: boolean): BeatorajaPlayStyle {
  if (twoPlayer) return 'BATTLE';
  return playVariant !== undefined && DOUBLE_VARIANTS.has(playVariant) ? 'DOUBLE' : 'SINGLE';
}

/**
 * The play style a chart would be played in under the BATTLE option (`KeyModeConvert.Setting.target` of the chart's
 * mode): the option where the chart takes it, else the chart's own. LR2's SP TO DP, which beatoraja lacks, reads as the
 * sides it leaves notes on. Without a chart only two players' BATTLE is no single play.
 */
export function beatorajaPlannedPlayStyle(
  chartVariant: string | undefined,
  battleMode: PlayOptions['battleMode'] = 'OFF',
): BeatorajaPlayStyle {
  const twoPlayer = battleMode === 'TWO-PLAYER' || battleMode === 'COUPLE';
  if (chartVariant === undefined) return twoPlayer ? 'BATTLE' : 'SINGLE';
  const selected = battleMode === 'COUPLE' ? 'TWO-PLAYER' : battleMode;
  const mode = resolveEffectiveBattleMode(selected, 'beatoraja', chartVariant as ChartVariant, false);
  if (mode === 'TWO-PLAYER') return 'BATTLE';
  if (isOnePlayerBattleMode(mode) || mode === 'BATTLE-AS' || mode === 'D-BATTLE') return 'DOUBLE';
  const own = beatorajaPlayStyle(chartVariant, false);
  if (!isSPToDPBattleMode(mode)) return own;
  return own === 'SINGLE' && chartVariant !== '9' ? 'DOUBLE' : 'SINGLE';
}

/**
 * The play style ops (`OPTION_PLAYSTYLE_*`, 10-13): 10 and 12 for DOUBLE, 11-13 for BATTLE, none for SINGLE. beatoraja
 * has no ghost battle, so 13 is 11 again.
 */
export function resolveBeatorajaPlayStyleOps(style: BeatorajaPlayStyle): number[] {
  switch (style) {
    case 'DOUBLE':
      return [BEATORAJA_OP.PLAYSTYLE_DOUBLE, BEATORAJA_OP.PLAYSTYLE_DOUBLE_OR_BATTLE];
    case 'BATTLE':
      return [
        BEATORAJA_OP.PLAYSTYLE_BATTLE,
        BEATORAJA_OP.PLAYSTYLE_DOUBLE_OR_BATTLE,
        BEATORAJA_OP.PLAYSTYLE_BATTLE_OR_GHOST_BATTLE,
      ];
    case 'SINGLE':
      return [];
  }
}
