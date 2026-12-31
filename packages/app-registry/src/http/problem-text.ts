import type { ProblemCode } from './problem.ts';

/**
 * What each problem code means to a person, for the pages and the upload script (docs/registry-spec.md section 7).
 * A problem's `detail` stays in English for the API and the logs; a page shows this text first and the detail below
 * it. Imports nothing at run time, so the browser bundle can share it.
 */
const PROBLEM_TEXT = {
  en: {
    'invalid-request': 'The request is not valid.',
    'sign-in-required': 'Sign in to continue.',
    'account-required':
      'A guest account cannot do this. First add a passkey or link Google or Discord to your account.',
    'invalid-origin': 'This request came from another site, so it was refused.',
    forbidden: 'You are not allowed to do this.',
    'not-found': 'Page not found or access denied.',
    conflict: 'This conflicts with something that already exists.',
    'slug-taken': 'This name is already in use. Choose another.',
    'last-owner': 'A Team needs at least one owner. Make someone else an owner first.',
    'invitation-expired': 'This invitation has expired. Ask for a new one.',
    'terms-changed': 'The terms of use changed. Read the current version, then declare again.',
    'rights-undeclared': 'Declare the required rights before continuing.',
    'preview-expired': 'This preview link has expired. Open the draft and try it again.',
    'not-configured': 'This part of the Registry is not set up yet.',
    'precondition-required': 'Reload the page and try again.',
    'generation-mismatch': 'The registration changed since you opened it. Reload the page and try again.',
    'invalid-state': 'This cannot be done in the current state.',
    'upload-expired': 'This upload has expired. Choose the files again.',
    'upload-incomplete': 'Some files have not finished uploading. Send the rest first.',
    'quota-exceeded': 'This registration exceeds the file count or size limit.',
    'storage-unavailable': 'File storage is not available right now. Try again later.',
    'idempotency-key-required': 'Reload the page and try again.',
    'idempotency-key-reused': 'Reload the page and try again.',
    'request-in-progress': 'The same request is still being handled. Wait a moment.',
    'payload-too-large': 'This is too large to send.',
    'unsupported-media-type': 'This kind of content cannot be sent here.',
    'invalid-body': 'Some fields are not valid. Check them and try again.',
    'accounts-unavailable': 'Be-Music Accounts did not answer. Try again in a moment.',
    'release-taken-down': 'This release was taken down.',
    'release-held':
      'A moderator is reviewing a report about a release in the same distribution, or one with the same chart file. You can publish this once that is decided.',
    'artifact-missing': 'A required file is missing. Prepare the registration again.',
    'invalid-course': 'The course is not valid. Check its charts and conditions.',
    'chart-not-found': 'No published chart matches.',
    'invalid-manifest': 'The manifest is not valid.',
    'catalog-changed': 'This changed since you opened it. Reload the page and try again.',
    'entry-not-allowed': 'You don’t have permission to list this release here.',
    'rate-limited': 'Too many requests. Wait a minute and try again.',
    'intake-paused': 'The Registry is not accepting new uploads, scans or preparations right now. Try again later.',
    'too-many-jobs': 'Too many scans or preparations are running. Wait for one to finish.',
    'draft-quota': 'You’ve reached the daily registration limit. Try again tomorrow.',
    internal: 'Something went wrong on our side. Try again later.',
  },
  ja: {
    'invalid-request': 'リクエストが正しくありません。',
    'sign-in-required': '続けるにはログインしてください。',
    'account-required':
      'ゲストアカウントではこの操作はできません。先にパスキーを追加するか、Google または Discord と連携してください。',
    'invalid-origin': 'ほかのサイトから送られたリクエストのため、受け付けませんでした。',
    forbidden: 'この操作をする権限がありません。',
    'not-found': 'ページが見つからないか、表示する権限がありません。',
    conflict: '既存のデータと競合しています。',
    'slug-taken': 'この名前はすでに使われています。別の名前にしてください。',
    'last-owner': 'チームにはオーナーが 1 人以上必要です。先にほかの人をオーナーにしてください。',
    'invitation-expired': 'この招待は期限が切れています。新しい招待を頼んでください。',
    'terms-changed': '利用規約が改定されました。最新の版を読んでから、もう一度宣言してください。',
    'rights-undeclared': '先に、必要な権利を宣言してください。',
    'preview-expired': 'プレビューのリンクの期限が切れました。下書きを開いて、もう一度試してください。',
    'not-configured': 'Registry のこの機能はまだ設定されていません。',
    'precondition-required': 'ページを再読み込みしてから、もう一度試してください。',
    'generation-mismatch': 'ページを開いたあとに登録内容が更新されました。再読み込みしてから、もう一度試してください。',
    'invalid-state': '今の状態ではこの操作はできません。',
    'upload-expired': 'このアップロードは期限が切れました。ファイルを選び直してください。',
    'upload-incomplete': 'アップロードが終わっていないファイルがあります。先に残りを送ってください。',
    'quota-exceeded': '1 つの登録に入れられるファイル数か容量の上限を超えています。',
    'storage-unavailable': '今はファイルを保存できません。しばらくしてから試してください。',
    'idempotency-key-required': 'ページを再読み込みしてから、もう一度試してください。',
    'idempotency-key-reused': 'ページを再読み込みしてから、もう一度試してください。',
    'request-in-progress': '同じリクエストをまだ処理しています。少し待ってください。',
    'payload-too-large': 'データが大きすぎるため送信できません。',
    'unsupported-media-type': 'この種類のデータはここに送れません。',
    'invalid-body': '正しくない項目があります。確かめてから、もう一度試してください。',
    'accounts-unavailable': 'Be-Music Accounts が応答しませんでした。少ししてから試してください。',
    'release-taken-down': 'このリリースは取り下げられました。',
    'release-held':
      '同じ配布のリリースか、同じ譜面ファイルを含むリリースが、通報により確認待ちになっています。モデレーターが判断するまで公開できません。',
    'artifact-missing': '必要なファイルが見つかりません。もう一度配信準備してください。',
    'invalid-course': 'コースが正しくありません。譜面と条件を確かめてください。',
    'chart-not-found': '一致する公開済みの譜面がありません。',
    'invalid-manifest': 'manifest が正しくありません。',
    'catalog-changed': 'ページを開いたあとに内容が変わりました。再読み込みしてから、もう一度試してください。',
    'entry-not-allowed': 'このリリースを掲載する許可がありません。',
    'rate-limited': 'リクエストが多すぎます。1 分ほど待ってから試してください。',
    'intake-paused': '今は新しいアップロード、スキャン、配信準備を受け付けていません。しばらくしてから試してください。',
    'too-many-jobs': '実行中のスキャンと配信準備が多すぎます。どれかが終わるまで待ってください。',
    'draft-quota': '1 日の登録件数の上限に達しました。明日また試してください。',
    internal: 'サーバーで問題が起きました。しばらくしてから試してください。',
  },
} as const satisfies Record<'en' | 'ja', Record<ProblemCode, string>>;

/** The explanation of a problem code in `locale`; undefined for a code this Registry does not know. */
export function problemText(locale: 'en' | 'ja', code: string): string | undefined {
  return (PROBLEM_TEXT[locale] as Record<string, string>)[code];
}

/** The heading of a problem page: what kind of trouble it is. */
export function problemTitle(locale: 'en' | 'ja', status: number): string {
  const ja = locale === 'ja';
  if (status === 404) return ja ? '見つかりません' : 'Not found';
  if (status === 401 || status === 403) return ja ? '操作できません' : 'Not allowed';
  if (status === 409 || status === 412 || status === 428) return ja ? '操作できませんでした' : 'Could not be done';
  if (status === 429 || status === 503) return ja ? 'しばらく待ってください' : 'Try again later';
  if (status >= 500) return ja ? 'エラー' : 'Error';
  return ja ? '受け付けられませんでした' : 'Not accepted';
}
