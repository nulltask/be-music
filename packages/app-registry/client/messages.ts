const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
};

const MESSAGES = {
  en: {
    information: 'Track info',
    steps: ['Tracks', 'Rights', 'Visibility'],
    back: 'Back',
    next: 'Next',
    chooseAgain: 'Choose again',
    track: 'Track',

    tracksFound: (n: number) => `${n} tracks found`,
    bulkLead: 'We read the title, artist and genre from each track’s charts.',
    commonSettings: 'All tracks',
    individualSettings: 'Per track',
    commonHint: (n: number) =>
      `These rights and visibility settings apply to all ${n} tracks. Use individual settings for tracks that differ.`,
    individualHint:
      'Select a track to edit its rights and visibility. Other tracks keep the shared settings unless you edit them.',
    customized: 'Edited',
    useCommon: 'Use shared settings',
    bulkStart: (n: number) => `Upload ${n} tracks`,
    bulkRegister: {
      public: (n: number) => `Register and publish ${n} tracks`,
      unlisted: (n: number) => `Register ${n} tracks as unlisted`,
      private: (n: number) => `Register ${n} tracks as private`,
      mixed: (n: number) => `Register ${n} tracks`,
    },
    visibilityCounts: {
      public: (n: number) => `${n} public`,
      unlisted: (n: number) => `${n} unlisted`,
      private: (n: number) => `${n} private`,
    },
    progress: (done: number, files: number, sent: number, total: number) =>
      `${done} of ${files} files, ${formatBytes(sent)} of ${formatBytes(total)}`,
    reused: (files: number, bytes: number) =>
      `${files} ${files === 1 ? 'file was' : 'files were'} already in the Registry and ${files === 1 ? 'was' : 'were'} not sent (${formatBytes(bytes)}).`,
    bulkProgress: (done: number, total: number) => `${done} of ${total} registrations submitted.`,
    invalidPath: (path: string, reason: string) => `Rename the file or folder “${path}” before uploading (${reason}).`,
    pathCollision: (path: string, other: string) =>
      `“${path}” and “${other}” have equivalent names. Rename one before uploading.`,
    queued: 'Waiting',
    submitted: 'Registration submitted',
    accepted: (n: number) => `Registrations received for ${n} tracks`,
    processing: 'We’ll check the files and generate previews. You can follow the progress on the Manage tracks page.',
    uploadMore: 'Upload more tracks',
    manageTracks: 'Manage tracks',
    registrationFailed: 'Could not submit the registration. Check the draft.',
    notSent: 'Could not send this. What you entered is still here. Try again.',
    failedCount: (n: number, total: number) => `${n} of ${total} tracks failed to upload`,
    retryHint: 'Only failed tracks will be retried. Submitted tracks won’t be uploaded again.',
    retryUploads: (n: number, total: number) =>
      n === total ? 'Retry all tracks' : `Retry ${n} failed ${n === 1 ? 'track' : 'tracks'}`,
    failedUpload: 'Upload failed',
    technical: 'Technical details',
    networkError: 'Could not connect to the server. Check your connection.',
    denied: 'You don’t have permission to upload this track.',
    serverError: 'The server couldn’t process the upload. Try again later.',
    retry: 'Retry',
    bulkRunning: 'Keep this window open until the upload finishes.',
    overall: 'Overall progress',
    uploading: 'Uploading',
    uploadingTracks: (n: number) => `Uploading ${n} tracks`,
    paused: 'Upload interrupted',
    transfer: (sent: number, total: number) => `${formatBytes(sent)} / ${formatBytes(total)}`,
    oneZip: 'Upload one ZIP at a time. Select the ZIP on its own.',
    resume: 'Resume upload',
    interrupted: 'Upload interrupted',
    resumeHint: 'We’ll check what’s already uploaded and resume where you left off.',
    uploadLogin: 'Sign in',
    expired: 'Your session expired',
    commit: 'Enter registration details',
    readingFiles: 'Reading the files…',
    registering: 'Registering…',
    startingScan: 'Upload complete. Starting the file check…',
    scanStarted: 'Upload complete. We’ll keep checking your files even if you close this page.',
    scanStartedElsewhere:
      'Upload complete. We’ll keep checking your files. Return to the upload page to view progress.',
    dockedUpload: 'This upload goes on while you open other Registry pages in this tab.',
    openUploadPage: 'Open the upload page',
    zipReadFailed: 'Could not open the ZIP.',
    zipTooLarge: 'This ZIP is over 512 MiB. Extract it and choose the folder instead.',
    unsupportedArchive: (path: string) => `${path} is an archive the Registry cannot open. Use ZIP or choose a folder.`,
    restHeading: (n: number) =>
      `The files you chose don’t include ${n} ${n === 1 ? 'file' : 'files'} already in this draft`,
    restLead: 'Choose what to do with the following files.',
    restMore: (n: number) => `${n} more`,
    restKeep: 'Keep them and add or replace',
    restKeepHint: 'Files with the same name are replaced. All other files stay.',
    restReplace: 'Replace everything',
    restReplaceHint: (n: number) =>
      `Only the ${n} ${n === 1 ? 'file' : 'files'} you chose will be used. The files above will be removed.`,
    signedOut: 'Sign in again in another tab, then return here to resume your upload.',
    signInAgain: 'Sign in again',
    formSignedOut:
      'Your session expired before we could save your changes. Sign in again in another tab, then resubmit the form.',
    suggestions: 'Suggestions',
    suggestionCount: (count: number) => `${count} ${count === 1 ? 'suggestion' : 'suggestions'}`,
  },
  ja: {
    information: '楽曲情報',
    steps: ['楽曲', '権利', '公開範囲'],
    back: '戻る',
    next: '次へ',
    chooseAgain: '選び直す',
    track: '楽曲',

    tracksFound: (n: number) => `${n}曲が見つかりました`,
    bulkLead: '曲名、アーティスト、ジャンルは、各曲の譜面から自動で読み取ります。',
    commonSettings: '全曲共通の設定',
    individualSettings: '曲ごとに設定',
    commonHint: (n: number) =>
      `以下の権利と公開範囲の設定は、${n}曲すべてに適用されます。異なる楽曲は個別設定で変更してください。`,
    individualHint:
      '一覧から楽曲を選んで、権利と公開範囲を設定してください。変更していない曲には共通設定が適用されます。',
    customized: '変更済み',
    useCommon: '共通設定に戻す',
    bulkStart: (n: number) => `${n}曲をアップロード`,
    bulkRegister: {
      public: (n: number) => `${n}曲を登録して公開`,
      unlisted: (n: number) => `${n}曲を登録して限定公開`,
      private: (n: number) => `${n}曲を非公開で登録`,
      mixed: (n: number) => `${n}曲を登録`,
    },
    visibilityCounts: {
      public: (n: number) => `公開 ${n}曲`,
      unlisted: (n: number) => `限定公開 ${n}曲`,
      private: (n: number) => `非公開 ${n}曲`,
    },
    progress: (done: number, files: number, sent: number, total: number) =>
      `${files} ファイル中 ${done} 完了、${formatBytes(total)} 中 ${formatBytes(sent)}`,
    reused: (files: number, bytes: number) =>
      `${files} ファイルは Registry に既にあるため、送信を省きました（${formatBytes(bytes)}）。`,
    bulkProgress: (done: number, total: number) => `${total}曲中${done}曲の登録を受け付けました。`,
    invalidPath: (path: string, reason: string) =>
      `「${path}」は登録できません。ファイル名かフォルダー名を変更してください（${reason}）。`,
    pathCollision: (path: string, other: string) =>
      `「${path}」と「${other}」は同じ名前として扱われます。片方の名前を変更してください。`,
    queued: '待機中',
    submitted: '登録受付済み',
    accepted: (n: number) => `${n}曲の登録を受け付けました`,
    processing: 'これからファイルの確認とプレビューの生成を行います。処理状況は楽曲の管理ページで確認できます。',
    uploadMore: '続けてアップロード',
    manageTracks: '楽曲の管理に戻る',
    registrationFailed: '登録できませんでした。登録内容を確認してください。',
    notSent: '送信できませんでした。入力した内容は残っています。もう一度送信してください。',
    failedCount: (n: number, total: number) => `${total}曲中${n}曲をアップロードできませんでした`,
    retryHint: '登録受付済みの曲はそのままに、失敗した曲だけを再試行できます。',
    retryUploads: (n: number, total: number) => (n === total ? 'すべての曲を再試行' : `失敗した${n}曲を再試行`),
    failedUpload: 'アップロードできませんでした',
    technical: '技術的な詳細',
    networkError: 'サーバーに接続できませんでした。通信環境を確認してください。',
    denied: 'この曲をアップロードする権限がありません。',
    serverError: 'サーバーで処理できませんでした。しばらくしてから再試行してください。',
    retry: '再試行する',
    bulkRunning: 'アップロードが完了するまで、このウィンドウを閉じないでください。',
    overall: '全体の進捗',
    uploading: 'アップロード中',
    uploadingTracks: (n: number) => `${n}曲をアップロード中`,
    paused: 'アップロード中断',
    transfer: (sent: number, total: number) => `${formatBytes(sent)} / ${formatBytes(total)}`,
    oneZip: 'ZIP は1つずつアップロードしてください。ほかのファイルと一緒に選ぶことはできません。',
    resume: 'アップロードを再開',
    interrupted: 'アップロードが中断されました',
    resumeHint: '送信済みのデータを確認して、続きからアップロードできます。',
    uploadLogin: 'ログイン',
    expired: 'ログインの有効期限が切れました',
    commit: '登録内容を入力する',
    readingFiles: 'ファイルを読み込んでいます…',
    registering: '登録中…',
    startingScan: 'アップロードが完了しました。ファイルの確認を開始しています。',
    scanStarted: 'アップロードが完了しました。このページを閉じてもファイルの確認は続きます。',
    scanStartedElsewhere: 'アップロードが完了しました。ファイルの確認状況は、アップロードしたページで確認できます。',
    dockedUpload: 'このアップロードは、このタブで Registry のほかのページを開いても続きます。',
    openUploadPage: 'アップロードしたページを開く',
    zipReadFailed: 'ZIP を開けませんでした。',
    zipTooLarge: 'この ZIP は 512 MiB を超えています。展開してフォルダーを選んでください。',
    unsupportedArchive: (path: string) =>
      `${path} は Registry で開けない形式のアーカイブです。ZIP にするか、フォルダーを選んでください。`,
    restHeading: (n: number) => `選んだファイルに、この下書きのファイル ${n} 件が含まれていません`,
    restLead: '次のファイルをどうするか選んでください。',
    restMore: (n: number) => `ほか ${n} 件`,
    restKeep: '残して追加・差し替え',
    restKeepHint: '同じ名前のファイルは置き換わり、ほかのファイルはそのまま残ります。',
    restReplace: 'すべて入れ替える',
    restReplaceHint: (n: number) => `選んだ ${n} ファイルだけを使い、上のファイルは削除します。`,
    signedOut: '別のタブでログインし直してから、アップロードを再開してください。',
    signInAgain: 'ログインし直す',
    formSignedOut:
      'ログインの有効期限が切れたため、変更を保存できませんでした。別のタブでログインし直してから、もう一度送信してください。',
    suggestions: '候補',
    suggestionCount: (count: number) => `候補 ${count} 件`,
  },
} as const;

/** The page's language (`<html lang>`), English otherwise. */
export function messages() {
  return document.documentElement.lang === 'ja' ? MESSAGES.ja : MESSAGES.en;
}
