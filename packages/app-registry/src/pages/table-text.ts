import type { Locale } from '@be-music/service-web-theme';

/** The text of the difficulty table pages (docs/registry-spec.md section 3.7). */
const TEXT = {
  en: {
    tables: 'Difficulty tables',
    tablesLead:
      'A difficulty table lists charts by level, with courses, at a URL beatoraja and Be-Music Play add. Members of an Organization edit it together; each publication is kept as a revision.',
    newTable: 'New difficulty table',
    none: 'No difficulty tables yet.',
    back: 'All difficulty tables',
    name: 'Name',
    symbol: 'Symbol',
    levelOrder: 'Level order',
    levelOrderLead: 'Levels separated by spaces, when the order is not the one they first appear in.',
    courseIds: 'Courses',
    courseIdsLead: 'IDs of published Courses, one per line; the header lists them in this order.',
    entries: 'Charts',
    entriesLead:
      'One chart per line, tab-separated: level, MD5, SHA-256, title, artist, URL, add-on URL, comment, Registry release ID. Only the level and MD5 are required; URLs must be HTTPS. A chart of a Registry release links its public page, and leaves the table once the release is taken down.',
    addRelease: 'Add a Registry release',
    addReleaseLead: 'Adds every chart of a published public release at one level.',
    addFiles: 'Add from chart files',
    addFilesLead:
      'For charts the Registry does not host: pick their chart files to add each at one level, with its MD5, SHA-256, title and artist. Only the hashes and the chart fingerprint are kept; the files are not stored or shared.',
    releaseId: 'Release ID',
    level: 'Level',
    publishLead: (revision: number) =>
      `Publishing makes these charts revision ${revision}. The table URL always serves the latest.`,
    published: (revision: number) => `Revision ${revision} is published.`,
    issues: 'The difficulty table was not changed:',
    tableURL: 'Table URL',
    addLead: 'Add this URL to the difficulty tables of beatoraja or Be-Music Play.',
    revisions: 'Revisions',
    revision: (revision: number) => `Revision ${revision}`,
    charts: (count: number) => `${count} ${count === 1 ? 'chart' : 'charts'}`,
    title: 'Title',
    artist: 'Artist',
    links: 'Links',
    source: 'Source',
    addOn: 'Add-on',
  },
  ja: {
    tables: '難易度表',
    tablesLead:
      '難易度表は、譜面をレベルごとに、コースとあわせて並べたものです。beatoraja や Be-Music Play に URL を追加して使います。Organization のメンバーで一緒に編集でき、公開するたびにリビジョンとして残ります。',
    newTable: '新しい難易度表',
    none: '難易度表はまだありません。',
    back: '難易度表の一覧',
    name: '名前',
    symbol: '記号',
    levelOrder: 'レベルの順序',
    levelOrderLead: 'レベルを空白で区切って書きます。最初に出てきた順と違う順に並べたいときだけ指定します。',
    courseIds: 'コース',
    courseIdsLead: '公開済みのコースの ID を 1 行に 1 つずつ書きます。ヘッダーにはこの順で載ります。',
    entries: '譜面',
    entriesLead:
      '1 行に 1 譜面ずつ、タブ区切りで、レベル、MD5、SHA-256、タイトル、アーティスト、URL、差分の URL、コメント、Registry の release ID の順に書きます。必須はレベルと MD5 だけで、URL は HTTPS に限ります。Registry の release の譜面は公開ページにリンクし、release が取り下げられると表から外れます。',
    addRelease: 'Registry の release を追加',
    addReleaseLead: '公開済みの公開 release の譜面を、すべて 1 つのレベルに追加します。',
    addFiles: '譜面ファイルから追加',
    addFilesLead:
      'Registry にない譜面のためのものです。譜面ファイルを選ぶと、それぞれ MD5、SHA-256、タイトル、アーティストを付けて 1 つのレベルに追加します。記録するのはハッシュと譜面 fingerprint だけで、ファイルは保存も配布もしません。',
    releaseId: 'release ID',
    level: 'レベル',
    publishLead: (revision: number) =>
      `公開すると、この譜面がリビジョン ${revision} になります。表の URL は常に最新のリビジョンを返します。`,
    published: (revision: number) => `リビジョン ${revision} を公開中です。`,
    issues: '難易度表は変更されませんでした:',
    tableURL: '表の URL',
    addLead: 'この URL を beatoraja や Be-Music Play の難易度表に追加してください。',
    revisions: 'リビジョン',
    revision: (revision: number) => `リビジョン ${revision}`,
    charts: (count: number) => `${count} 譜面`,
    title: 'タイトル',
    artist: 'アーティスト',
    links: 'リンク',
    source: '本体',
    addOn: '差分',
  },
} as const;

export type TableText = (typeof TEXT)[Locale];

export const tableText = (locale: Locale): TableText => TEXT[locale];
