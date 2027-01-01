import type { LibraryChart } from './chart.ts';
import type { BeMusicLang } from './types.ts';

/** Whether a chart that is not a file at hand can be played. */
export type ChartAvailability = NonNullable<LibraryChart['availability']>;

/**
 * The short mark of each availability, the same in every language. A chart tried is read online like the library's, so
 * both are `ONLINE`.
 */
export const CHART_AVAILABILITY_LABELS: Readonly<Record<ChartAvailability, string>> = {
  online: 'ONLINE',
  trial: 'ONLINE',
  candidates: 'PICK',
  looking: 'LOOKING',
  unresolved: 'NOT FOUND',
  unavailable: 'UNAVAILABLE',
  unsupported: 'NOT SUPPORTED',
};

/** The same in the player's language; `unavailable` and `unsupported` are said by their reason instead. */
const AVAILABILITY_TEXT: Readonly<
  Record<BeMusicLang, Readonly<Record<Exclude<ChartAvailability, 'unavailable' | 'unsupported'>, string>>>
> = {
  en: {
    online: 'Online',
    trial: 'Online',
    candidates: 'Choose a version',
    looking: 'Searching',
    unresolved: 'Chart not found',
  },
  ja: {
    online: 'オンライン',
    trial: 'オンライン',
    candidates: '候補を選択',
    looking: '検索中',
    unresolved: '譜面が見つかりません',
  },
};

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

/**
 * Whether `chart` can be played, in words for the player: that it is read online, what is left to do before it can be,
 * or why it cannot ({@link describeChartUnavailability}). `undefined` for a chart that is a file at hand.
 */
export function describeChartAvailability(
  chart: Pick<LibraryChart, 'availability' | 'unavailableReason'>,
  lang: BeMusicLang = 'en',
): string | undefined {
  const { availability } = chart;
  if (availability === undefined) return undefined;
  if (availability === 'unavailable' || availability === 'unsupported') return describeChartUnavailability(chart, lang);
  return AVAILABILITY_TEXT[lang][availability];
}
