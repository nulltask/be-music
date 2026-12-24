import type { BeMusicLang, BeMusicSelectSort } from '@be-music/player-skin-sdk';

/**
 * Chromesthesia's words, by language: the sentences and counts it draws. The labels styled as display type (`MUSIC
 * SELECT`, `MODE`, `BPM`, `LEVEL`, `PGREAT`, `DJ LEVEL`, `SOUND ONLY`) keep their English names in every language, as
 * the play terms they are.
 */
export interface ScreenText {
  /** The info card's title when no bar is focused. */
  readonly noChartSelected: string;
  /** The search field's placeholder. */
  readonly searchPlaceholder: string;
  /** How many bars the list shows, out of the library's charts. */
  readonly shown: (shown: number, total: number) => string;
  /** The list's order, when it is not the library's. */
  readonly sorted: Readonly<Record<Exclude<BeMusicSelectSort, 'OFF'>, string>>;
  /** What the list shows (`listScope`). */
  readonly scope: Readonly<Record<'SEARCH RESULTS' | 'CHARTS' | 'FOLDERS', string>>;
  /** The root of the breadcrumb. */
  readonly library: string;
  /** The breadcrumb's last step while searching. */
  readonly search: (query: string) => string;
  readonly untitledChart: string;
  readonly untitledCourse: string;
}

const TEXT: Readonly<Record<BeMusicLang, ScreenText>> = {
  en: {
    noChartSelected: 'No chart selected',
    searchPlaceholder: 'Title / artist / genre',
    shown: (shown, total) => `${shown} shown / ${total} charts`,
    sorted: {
      LEVEL: 'By level',
      TITLE: 'By title',
      CLEAR: 'By clear',
      ARTIST: 'By artist',
      GENRE: 'By genre',
      BPM: 'By BPM',
      NOTES: 'By notes',
      LASTPLAY: 'By last play',
      RIVAL_DIFF: 'By difference from the rival',
      RANK: 'By place',
      CLEAR_RATE: 'By clear rate',
    },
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
    sorted: {
      LEVEL: 'レベル順',
      TITLE: 'タイトル順',
      CLEAR: 'クリア順',
      ARTIST: 'アーティスト順',
      GENRE: 'ジャンル順',
      BPM: 'BPM 順',
      NOTES: 'ノーツ数順',
      LASTPLAY: '最後に遊んだ順',
      RIVAL_DIFF: 'ライバルとの差の順',
      RANK: '順位順',
      CLEAR_RATE: 'クリア率順',
    },
    scope: { 'SEARCH RESULTS': '検索結果', CHARTS: '一覧', FOLDERS: 'フォルダ' },
    library: 'ライブラリ',
    search: (query) => `検索: ${query}`,
    untitledChart: '無題の譜面',
    untitledCourse: '無題のコース',
  },
};

/** Chromesthesia's words in `lang`; English without one. */
export function screenText(lang: BeMusicLang | undefined): ScreenText {
  return TEXT[lang ?? 'en'];
}

/** Where the list is in the library, step by step; a search is one more step, not a place of its own. */
export function formatBreadcrumb(
  folderPath: readonly string[] | undefined,
  folderLabel: string | undefined,
  searchQuery: string,
  text: Pick<ScreenText, 'library' | 'search'>,
): string {
  const path = folderPath ?? (folderLabel ? [folderLabel] : []);
  return [text.library, ...path, ...(searchQuery ? [text.search(searchQuery)] : [])].join(' › ');
}
