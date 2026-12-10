const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
};

const MESSAGES = {
  en: {
    progress: (done: number, files: number, sent: number, total: number) =>
      `${done} of ${files} files, ${formatBytes(sent)} of ${formatBytes(total)}`,
    pause: 'Pause',
    resume: 'Resume',
    retry: (failed: number) => `Retry ${failed} failed ${failed === 1 ? 'file' : 'files'}`,
    commit: 'Enter registration details',
    fileState: { waiting: 'waiting', packing: 'bundling', sending: 'sending', done: 'done', failed: 'failed' },
    readingFiles: 'Reading the files…',
    openingSettings: 'Files uploaded. Opening registration details…',
    startingScan: 'Files uploaded. Starting the scan…',
    scanStarted:
      'Files uploaded, and the scan has started; you can close this page. Send the registration below to go on to delivery preparation.',
    registrationSaved:
      'Registration saved. Keep this page open until the upload finishes; after that the Registry carries on even if you close it.',
    zipReadFailed: 'Could not open the ZIP.',
    zipTooLarge: 'This ZIP is over 512 MiB. Extract it and choose the folder instead.',
    unsupportedArchive: (path: string) => `${path} is an archive the Registry cannot open. Use ZIP or choose a folder.`,
    signedOut: 'Your sign-in has ended, so the upload is paused. Sign in again in another tab, then resume here.',
    signInAgain: 'Sign in again',
    formSignedOut:
      'Your sign-in has ended, so this was not saved yet. Sign in again in another tab, then send it again.',
  },
  ja: {
    progress: (done: number, files: number, sent: number, total: number) =>
      `${files} ファイル中 ${done} 完了、${formatBytes(total)} 中 ${formatBytes(sent)}`,
    pause: '一時停止',
    resume: '再開',
    retry: (failed: number) => `失敗した ${failed} ファイルを再試行`,
    commit: '登録内容を入力する',
    fileState: { waiting: '待機中', packing: 'まとめ中', sending: '送信中', done: '完了', failed: '失敗' },
    readingFiles: 'ファイルを読み込んでいます…',
    openingSettings: 'アップロードが完了しました。登録内容の入力画面を開きます…',
    startingScan: 'アップロードが完了しました。スキャンを始めています…',
    scanStarted:
      'アップロードが完了し、スキャンを始めました。このページは閉じても大丈夫です。下の登録内容を送信すると、配信準備に進みます。',
    registrationSaved:
      '登録内容を受け付けました。アップロードが終わるまではこのページを開いたままにしてください。その後はページを閉じても処理が進みます。',
    zipReadFailed: 'ZIP を開けませんでした。',
    zipTooLarge: 'この ZIP は 512 MiB を超えています。展開してフォルダーを選んでください。',
    unsupportedArchive: (path: string) =>
      `${path} は Registry で開けない形式のアーカイブです。ZIP にするか、フォルダーを選んでください。`,
    signedOut:
      'ログインが切れたため、アップロードを一時停止しました。別のタブでログインし直してから、ここで再開してください。',
    signInAgain: 'ログインし直す',
    formSignedOut:
      'ログインが切れたため、まだ保存していません。別のタブでログインし直してから、もう一度送信してください。',
  },
} as const;

/** The page's language (`<html lang>`), English otherwise. */
export function messages() {
  return document.documentElement.lang === 'ja' ? MESSAGES.ja : MESSAGES.en;
}
