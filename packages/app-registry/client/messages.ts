const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
};

const MESSAGES = {
  en: {
    steps: ['Tracks', 'Rights', 'Visibility'],
    back: 'Back',
    next: 'Next',
    chooseAgain: 'Choose again',
    track: 'Track',

    tracksFound: (n: number) => `${n} tracks found`,
    bulkLead: 'We read the title, artist and genre from each track’s charts.',
    commonSettings: 'All tracks',
    individualSettings: 'Per track',
    commonHint: (n: number) => `These rights and visibility settings apply to all ${n} tracks.`,
    individualHint:
      'Select a track to edit its rights and visibility. Other tracks keep the shared settings unless you edit them.',
    customized: 'Edited',
    useCommon: 'Use shared settings',
    bulkStart: (n: number) => `Upload ${n} tracks`,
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
    registrationFailed: 'Could not submit the registration. Check the draft.',
    registrationNotSent: 'Could not send the registration. What you entered is still here. Submit it again.',
    retryUploads: 'Retry failed uploads',
    bulkRunning: 'Keep this window open until the upload finishes.',
    overall: 'Overall progress',
    uploading: 'Uploading',
    uploadingTracks: (n: number) => `Uploading ${n} tracks`,
    paused: 'Paused',
    transfer: (sent: number, total: number) => `${formatBytes(sent)} / ${formatBytes(total)}`,
    oneZip: 'Upload one ZIP at a time. Select the ZIP on its own.',
    pause: 'Pause',
    resume: 'Resume',
    retry: (failed: number) => `Retry ${failed} failed ${failed === 1 ? 'file' : 'files'}`,
    commit: 'Enter registration details',
    readingFiles: 'Reading the files…',
    startingScan: 'Files uploaded. Starting the scan…',
    scanStarted:
      'Upload complete. The scan will continue if you close this page. Submit the registration below to prepare your files for distribution.',
    scanStartedElsewhere:
      'Upload complete. The scan will continue on its own. Open the upload page to submit the registration.',
    dockedUpload: 'This upload goes on while you open other Registry pages in this tab.',
    openUploadPage: 'Open the upload page',
    registrationSaved:
      'Registration saved. Keep this tab open until the upload finishes. You can then close it while the Registry processes your files.',
    zipReadFailed: 'Could not open the ZIP.',
    zipTooLarge: 'This ZIP is over 512 MiB. Extract it and choose the folder instead.',
    unsupportedArchive: (path: string) => `${path} is an archive the Registry cannot open. Use ZIP or choose a folder.`,
    signedOut: 'Your session expired. The upload is paused. Sign in again in another tab, then resume here.',
    signInAgain: 'Sign in again',
    formSignedOut:
      'Your session expired before we could save your changes. Sign in again in another tab, then resubmit the form.',
    suggestions: 'Suggestions',
    suggestionCount: (count: number) => `${count} ${count === 1 ? 'suggestion' : 'suggestions'}`,
  },
  ja: {
    steps: ['楽曲', '権利', '公開範囲'],
    back: '戻る',
    next: '次へ',
    chooseAgain: '選び直す',
    track: '楽曲',

    tracksFound: (n: number) => `${n}曲が見つかりました`,
    bulkLead: '曲名、アーティスト、ジャンルは、各曲の譜面から自動で読み取ります。',
    commonSettings: '全曲共通の設定',
    individualSettings: '曲ごとに設定',
    commonHint: (n: number) => `以下の権利と公開範囲の設定は、${n}曲すべてに適用されます。`,
    individualHint:
      '一覧から楽曲を選んで、権利と公開範囲を設定してください。変更していない曲には共通設定が適用されます。',
    customized: '変更済み',
    useCommon: '共通設定に戻す',
    bulkStart: (n: number) => `${n}曲をアップロード`,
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
    registrationFailed: '登録できませんでした。登録内容を確認してください。',
    registrationNotSent: '登録内容を送信できませんでした。入力した内容は残っています。もう一度送信してください。',
    retryUploads: '失敗した曲を再試行',
    bulkRunning: 'アップロードが完了するまで、このウィンドウを閉じないでください。',
    overall: '全体の進捗',
    uploading: 'アップロード中',
    uploadingTracks: (n: number) => `${n}曲をアップロード中`,
    paused: '一時停止中',
    transfer: (sent: number, total: number) => `${formatBytes(sent)} / ${formatBytes(total)}`,
    oneZip: 'ZIP は1つずつアップロードしてください。ほかのファイルと一緒に選ぶことはできません。',
    pause: '一時停止',
    resume: '再開',
    retry: (failed: number) => `失敗した ${failed} ファイルを再試行`,
    commit: '登録内容を入力する',
    readingFiles: 'ファイルを読み込んでいます…',
    startingScan: 'アップロードが完了しました。スキャンを始めています…',
    scanStarted:
      'アップロードが完了しました。このページを閉じてもスキャンは続きます。下の登録内容を送信すると、配信準備に進みます。',
    scanStartedElsewhere:
      'アップロードが完了しました。スキャンはこのまま進みます。アップロードしたページを開いて、登録内容を送信してください。',
    dockedUpload: 'このアップロードは、このタブで Registry のほかのページを開いても続きます。',
    openUploadPage: 'アップロードしたページを開く',
    registrationSaved:
      '登録内容を受け付けました。アップロードが終わるまではこのタブを開いたままにしてください。その後はページを閉じても処理が進みます。',
    zipReadFailed: 'ZIP を開けませんでした。',
    zipTooLarge: 'この ZIP は 512 MiB を超えています。展開してフォルダーを選んでください。',
    unsupportedArchive: (path: string) =>
      `${path} は Registry で開けない形式のアーカイブです。ZIP にするか、フォルダーを選んでください。`,
    signedOut:
      'ログインの有効期限が切れたため、アップロードを一時停止しました。別のタブでログインし直してから、ここで再開してください。',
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
