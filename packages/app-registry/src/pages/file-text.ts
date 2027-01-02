import type { Locale } from '@be-music/service-web-theme';

/** The words for files that keep charts from being delivered, and for adding or replacing files (file-problems.ts). */
const TEXT = {
  en: {
    noSound: 'Missing audio files prevent distribution',
    fix: 'Some files need to be fixed before publishing',
    partial: (excluded: number, total: number) => `${excluded} of ${total} charts won’t be distributed`,
    partialLead: 'These charts are missing audio files. You can add the files, or continue with the other charts.',
    addOnly: 'You can add just the missing files.',
    accept: 'Ignore the missing sounds',
    acceptLead:
      'If you ignore them, these charts are distributed too, and the missing sounds stay silent. You can still add the files later.',
    accepted: (count: number) =>
      `${count} ${count === 1 ? 'chart' : 'charts'} will be distributed without the missing sounds`,
    acceptedLead:
      'The missing sounds stay silent during play. If you add or replace files, we’ll check the sounds again.',
    noChartsHint: 'Add a chart file, such as .bms, .bme, .bml, .pms or .bmson.',
    silent: 'Charts with missing audio files',
    missing: 'Missing:',
    moreFiles: (count: number) => `${count} more ${count === 1 ? 'file' : 'files'}`,
    moreCharts: (count: number) => `${count} more ${count === 1 ? 'chart' : 'charts'}`,
    replace: 'Add or replace files',
    replaceLead:
      'Choose the files to add or replace. A file with the same name is replaced, and the other files stay. We’ll check the files again after the upload.',
    failedHint: 'If it keeps failing, try replacing the files.',
    excluded: 'Charts not distributed',
    excludedLead: 'These charts are missing audio files. To distribute them, add the files in an update.',
  },
  ja: {
    noSound: '音声ファイルが足りないため、配信できません',
    fix: '公開するには、ファイルの修正が必要です',
    partial: (excluded: number, total: number) => `${total} 譜面のうち ${excluded} 譜面は配信されません`,
    partialLead: '音声ファイルが足りない譜面があります。ファイルを追加するか、ほかの譜面だけで登録を続けられます。',
    addOnly: '足りないファイルだけを追加できます。',
    accept: '足りない音声を無視する',
    acceptLead: '無視すると、これらの譜面も配信され、足りない音は鳴りません。ファイルはあとからでも追加できます。',
    accepted: (count: number) => `${count} 譜面を、音声が足りないまま配信します`,
    acceptedLead: 'プレイ中、足りない音は鳴りません。ファイルを追加・差し替えると、音声をもう一度確認します。',
    noChartsHint: '.bms、.bme、.bml、.pms、.bmson などの譜面ファイルを追加してください。',
    silent: '音声ファイルが足りない譜面',
    missing: '足りないファイル:',
    moreFiles: (count: number) => `ほか ${count} ファイル`,
    moreCharts: (count: number) => `ほか ${count} 譜面`,
    replace: 'ファイルを追加・差し替え',
    replaceLead:
      '追加または差し替えるファイルを選んでください。同じ名前のファイルは置き換わり、ほかのファイルはそのまま残ります。アップロード後に、ファイルをもう一度確認します。',
    failedHint: '何度試しても失敗する場合は、ファイルを差し替えてください。',
    excluded: '配信していない譜面',
    excludedLead: '音声ファイルが足りない譜面です。配信するには、楽曲を更新してファイルを追加してください。',
  },
} as const;

export type FileText = (typeof TEXT)[Locale];

export const fileText = (locale: Locale): FileText => TEXT[locale];
