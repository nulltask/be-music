/**
 * The difficulty tables the Scoreboard follows: each a slug of the Scoreboard's own and the page players share, whose
 * `bmstable` meta names the header. The list is the web player's default course tables
 * (`packages/app-play/src/course-table-import.ts`); a table is added here, not by players.
 */
export interface DifficultyTableSource {
  id: string;
  url: string;
}

export const DIFFICULTY_TABLE_SOURCES: readonly DifficultyTableSource[] = [
  // NEW GENERATION 通常難易度表 (▽) and 発狂難易度表 (▼)
  { id: 'new-generation-normal', url: 'https://rattoto10.jounin.jp/table.html' },
  { id: 'new-generation-insane', url: 'https://rattoto10.jounin.jp/table_insane.html' },
  { id: 'satellite', url: 'https://stellabms.xyz/sl/table.html' },
  { id: 'stella', url: 'https://stellabms.xyz/st/table.html' },
  { id: 'dp-satellite', url: 'https://stellabms.xyz/dp/table.html' },
  { id: 'stardust', url: 'https://mqppppp.neocities.org/StardustTable.html' },
  { id: 'starlight', url: 'https://djkuroakari.github.io/starlighttable.html' },
  { id: 'luminous', url: 'https://ladymade-star.github.io/luminous/table.html' },
];
