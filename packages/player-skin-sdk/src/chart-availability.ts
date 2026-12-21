import type { LibraryChart } from './chart.ts';
import type { BeMusicLang } from './types.ts';

type Reason = NonNullable<LibraryChart['unavailableReason']> | 'unsupported';

const NOTES: Readonly<Record<BeMusicLang, Readonly<Record<Reason, string>>>> = {
  en: {
    'not-loaded': 'The folder it was played from is not open',
    'not-found': 'Its release was deleted or is private',
    'taken-down': 'Its release was taken down',
    offline: 'Connect to the internet to play this chart',
    unreachable: 'Could not connect. Press PLAY to try again',
    unsupported: 'This player cannot play this chart',
  },
  ja: {
    'not-loaded': 'プレイしたときのフォルダが開かれていません',
    'not-found': 'リリースが削除されたか、非公開です',
    'taken-down': 'リリースの配信が停止されています',
    offline: 'この譜面をプレイするにはインターネット接続が必要です',
    unreachable: '接続できません。PLAY で再試行します',
    unsupported: 'このプレイヤーでは遊べない譜面です',
  },
};

/**
 * Why `chart` cannot be played, in a sentence for the player: the reason of an `unavailable` chart, or that this player
 * does not support it. `undefined` for a chart that can be played, or one a difficulty table still has to find.
 */
export function describeChartUnavailability(
  chart: Pick<LibraryChart, 'availability' | 'unavailableReason'>,
  lang: BeMusicLang = 'en',
): string | undefined {
  if (chart.availability === 'unsupported') return NOTES[lang].unsupported;
  if (chart.availability !== 'unavailable') return undefined;
  return NOTES[lang][chart.unavailableReason ?? 'not-loaded'];
}
