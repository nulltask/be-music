import type { Locale } from '@be-music/service-web-theme';

/** The words for what an update changes in a track's files (update-changes.ts). */
const TEXT = {
  en: {
    heading: 'File changes',
    unchanged: (revision: number, files: number) =>
      `This update starts with the ${files} ${files === 1 ? 'file' : 'files'} of revision ${revision}. Nothing has changed yet.`,
    lead: (revision: number) => `Compared with revision ${revision}:`,
    charts: 'Charts',
    replaced: 'Replaced',
    added: 'Added',
    removed: 'Removed',
    kept: 'Unchanged',
    files: (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`,
    fewer: (count: number, revision: number) =>
      `${count} ${count === 1 ? 'chart' : 'charts'} from revision ${revision} won’t be in this update`,
    fewerLead: 'People will no longer be able to play these charts from the updated track.',
    more: (count: number) => `${count} more`,
    check: 'Continue to file check',
    checking: 'Starting…',
    pickLead:
      'Choose only the files you changed. A file with the same name is replaced, and the other files stay. You can also choose the whole folder or ZIP to replace everything.',
    carryLead: (revision: number) => `You can start with the files of revision ${revision} and add only your changes.`,
    carry: (revision: number) => `Use the files of revision ${revision}`,
    carrying: 'Adding files…',
  },
  ja: {
    heading: 'ファイルの変更',
    unchanged: (revision: number, files: number) =>
      `リビジョン ${revision} のファイル ${files} 件を引き継いでいます。まだ変更はありません。`,
    lead: (revision: number) => `リビジョン ${revision} からの変更です。`,
    charts: '譜面',
    replaced: '差し替え',
    added: '追加',
    removed: '削除',
    kept: '変更なし',
    files: (count: number) => `${count} ファイル`,
    fewer: (count: number, revision: number) => `リビジョン ${revision} の ${count} 譜面がなくなります`,
    fewerLead: '更新すると、次の譜面はこの楽曲から遊べなくなります。',
    more: (count: number) => `ほか ${count} 件`,
    check: 'ファイルの確認へ進む',
    checking: '開始中…',
    pickLead:
      '変更したファイルだけを選べます。同じ名前のファイルは置き換わり、ほかのファイルはそのまま残ります。フォルダーや ZIP ですべてのファイルを選ぶと、丸ごと入れ替えることもできます。',
    carryLead: (revision: number) =>
      `リビジョン ${revision} のファイルを引き継ぐと、変更したファイルだけを追加できます。`,
    carry: (revision: number) => `リビジョン ${revision} のファイルを引き継ぐ`,
    carrying: '引き継ぎ中…',
  },
} as const;

export const updateText = (locale: Locale): (typeof TEXT)[Locale] => TEXT[locale];
