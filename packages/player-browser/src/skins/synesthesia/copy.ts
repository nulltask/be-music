import type { BeMusicLang } from '@be-music/player-skin-sdk';

/**
 * Synesthesia's words, by language: the sentences and counts it draws. The labels styled as display type (`MUSIC
 * SELECT`, `MODE`, `BPM`, `LEVEL`, `PGREAT`, `DJ LEVEL`, `SOUND ONLY`) keep their English names in every language, as
 * the play terms they are.
 */
export interface SynesthesiaText {
  /** The info card's title when no bar is focused. */
  readonly noChartSelected: string;
  /** The search field's placeholder. */
  readonly searchPlaceholder: string;
  /** How many bars the list shows, out of the library's charts. */
  readonly shown: (shown: number, total: number) => string;
  /** What the list shows (`listScope`). */
  readonly scope: Readonly<Record<'SEARCH RESULTS' | 'CHARTS' | 'FOLDERS', string>>;
  /** The root of the breadcrumb. */
  readonly library: string;
  /** The breadcrumb's last step while searching. */
  readonly search: (query: string) => string;
  readonly untitledChart: string;
  readonly untitledCourse: string;
}

const TEXT: Readonly<Record<BeMusicLang, SynesthesiaText>> = {
  en: {
    noChartSelected: 'No chart selected',
    searchPlaceholder: 'Title / artist / genre',
    shown: (shown, total) => `${shown} shown / ${total} charts`,
    scope: { 'SEARCH RESULTS': 'SEARCH RESULTS', CHARTS: 'CHARTS', FOLDERS: 'FOLDERS' },
    library: 'Library',
    search: (query) => `Search: ${query}`,
    untitledChart: 'Untitled chart',
    untitledCourse: 'Untitled course',
  },
  ja: {
    noChartSelected: '譜面が選ばれていません',
    searchPlaceholder: 'タイトル / アーティスト / ジャンル',
    shown: (shown, total) => `${shown} 件を表示 / 全 ${total} 譜面`,
    scope: { 'SEARCH RESULTS': '検索結果', CHARTS: '一覧', FOLDERS: 'フォルダ' },
    library: 'ライブラリー',
    search: (query) => `検索: ${query}`,
    untitledChart: '無題の譜面',
    untitledCourse: '無題のコース',
  },
};

/** Synesthesia's words in `lang`; English without one. */
export function synesthesiaText(lang: BeMusicLang | undefined): SynesthesiaText {
  return TEXT[lang ?? 'en'];
}
