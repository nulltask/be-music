import type { ProblemCode } from './problem.ts';

/**
 * What each problem code means to a person, for the pages and the upload script (docs/registry-spec.md section 7).
 * A problem's `detail` stays in English for the API and the logs; a page shows this text first and folds the
 * detail below it. Imports nothing at run time, so the browser bundle can share it.
 */
const PROBLEM_TEXT = {
  en: {
    'invalid-request': 'The request is not valid.',
    'sign-in-required': 'Sign in to continue.',
    'account-required': 'Guest accounts cannot do this. Add a passkey, or link Google or Discord to your account.',
    'invalid-origin': 'This request came from another site, so it was refused.',
    forbidden: 'You are not allowed to do this.',
    'not-found': 'The link may be wrong, or the page may not be public.',
    conflict: 'This conflicts with something that already exists.',
    'slug-taken': 'This name is already in use. Choose another.',
    'last-owner': 'A Team needs at least one owner. Make someone else an owner first.',
    'invitation-expired': 'This invitation has expired. Ask for a new one.',
    'terms-changed': 'The terms of use changed. Read the current version, then declare your rights again.',
    'rights-undeclared': 'Declare your rights to the work before continuing.',
    'preview-expired': 'This preview link has expired. Open the draft and try it again.',
    'not-configured': 'This part of the Registry is not set up yet.',
    'precondition-required': 'Reload the page and try again.',
    'generation-mismatch': 'The registration changed after you opened the page. Reload the page and try again.',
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
    'release-taken-down': 'This track was taken down.',
    'release-held':
      'The operators are reviewing a report about this track, or about one with the same chart file. You can publish this once they finish.',
    'artifact-missing': 'A required file is missing. Prepare the track again.',
    'invalid-course': 'The course is not valid. Check its charts and conditions.',
    'chart-not-found': 'No published chart matches.',
    'invalid-manifest': 'The distribution data is not valid. Prepare the track again.',
    'catalog-changed': 'The content changed after you opened the page. Reload the page and try again.',
    'entry-not-allowed': 'You don’t have permission to list this track here.',
    'rate-limited': 'Too many requests. Wait a minute and try again.',
    'intake-paused':
      'The Registry is not accepting new uploads, file checks or preparations right now. Try again later.',
    'too-many-jobs': 'Too many file checks or preparations are running. Wait for one to finish.',
    'draft-quota': 'You’ve reached the daily registration limit. Try again tomorrow.',
    internal: 'Something went wrong on our side. Try again later.',
  },
  ja: {
    'invalid-request': 'リクエストが正しくありません。',
    'sign-in-required': '続けるにはログインしてください。',
    'account-required':
      'ゲストアカウントでは、この操作はできません。パスキーを追加するか、Google または Discord と連携してください。',
    'invalid-origin': 'ほかのサイトから送られたリクエストのため、受け付けませんでした。',
    forbidden: 'この操作をする権限がありません。',
    'not-found': 'リンクが正しくないか、公開されていない可能性があります。',
    conflict: '既存のデータと競合しています。',
    'slug-taken': 'この名前はすでに使われています。別の名前にしてください。',
    'last-owner': 'チームにはオーナーが 1 人以上必要です。先にほかの人をオーナーにしてください。',
    'invitation-expired': 'この招待は期限が切れています。新しい招待を頼んでください。',
    'terms-changed': '利用規約が改定されました。最新の版を読んでから、もう一度、権利を申告してください。',
    'rights-undeclared': '先に、作品の権利を申告してください。',
    'preview-expired': 'プレビューのリンクの期限が切れました。下書きを開いて、もう一度お試しください。',
    'not-configured': 'Registry のこの機能はまだ設定されていません。',
    'precondition-required': 'ページを再読み込みしてから、もう一度お試しください。',
    'generation-mismatch':
      'ページを開いたあとに、登録内容が更新されました。再読み込みしてから、もう一度お試しください。',
    'invalid-state': '今の状態ではこの操作はできません。',
    'upload-expired': 'このアップロードは期限が切れました。ファイルを選び直してください。',
    'upload-incomplete': 'アップロードが終わっていないファイルがあります。先に残りを送ってください。',
    'quota-exceeded': '1 つの登録に入れられるファイル数か容量の上限を超えています。',
    'storage-unavailable': '今はファイルを保存できません。しばらくしてから、もう一度お試しください。',
    'idempotency-key-required': 'ページを再読み込みしてから、もう一度お試しください。',
    'idempotency-key-reused': 'ページを再読み込みしてから、もう一度お試しください。',
    'request-in-progress': '同じ操作をまだ処理しています。しばらくお待ちください。',
    'payload-too-large': 'データが大きすぎるため送信できません。',
    'unsupported-media-type': 'この種類のデータはここに送れません。',
    'invalid-body': '入力内容に誤りがあります。確認してから、もう一度お試しください。',
    'accounts-unavailable': 'Be-Music Accounts が応答しませんでした。しばらくしてから、もう一度お試しください。',
    'release-taken-down': 'この楽曲は取り下げられました。',
    'release-held':
      'この楽曲か、同じ譜面ファイルを含む楽曲への通報を、運営が確認しています。確認が終わるまで公開できません。',
    'artifact-missing': '必要なファイルが見つかりません。もう一度配信準備をしてください。',
    'invalid-course': 'コースが正しくありません。譜面と条件を確認してください。',
    'chart-not-found': '一致する公開済みの譜面がありません。',
    'invalid-manifest': '配信用のデータが正しくありません。もう一度配信準備をしてください。',
    'catalog-changed': 'ページを開いたあとに、内容が更新されました。再読み込みしてから、もう一度お試しください。',
    'entry-not-allowed': 'この楽曲を掲載する許可がありません。',
    'rate-limited': '短い時間に操作が多すぎます。1 分ほど待ってから、もう一度お試しください。',
    'intake-paused':
      '今は、新しいアップロード、ファイルの確認、配信準備を受け付けていません。しばらくしてから、もう一度お試しください。',
    'too-many-jobs': '実行中のファイルの確認と配信準備が多すぎます。どれかが終わるまでお待ちください。',
    'draft-quota': '1 日の登録件数の上限に達しました。明日、もう一度お試しください。',
    internal: 'サーバーで問題が起きました。しばらくしてから、もう一度お試しください。',
  },
} as const satisfies Record<'en' | 'ja', Record<ProblemCode, string>>;

/** The explanation of a problem code in `locale`; undefined for a code this Registry does not know. */
export function problemText(locale: 'en' | 'ja', code: string): string | undefined {
  return (PROBLEM_TEXT[locale] as Record<string, string>)[code];
}

/** The issue of an `intake-paused` problem that holds the operator's reason. */
export const INTAKE_REASON_PATH = 'reason';

/** What a problem means, as {@link problemText} says it, with the operator's reason for a paused intake. */
export function problemExplanation(
  locale: 'en' | 'ja',
  problem: { code?: string | undefined; issues?: readonly { path: string; message: string }[] | undefined },
): string | undefined {
  const text = problem.code === undefined ? undefined : problemText(locale, problem.code);
  if (text === undefined || problem.code !== 'intake-paused') return text;
  const reason = problem.issues?.find((issue) => issue.path === INTAKE_REASON_PATH)?.message;
  if (reason === undefined) return text;
  return locale === 'ja' ? `${text}理由: ${reason}` : `${text} Reason: ${reason}`;
}

/** The heading of a problem page: a page that did not open, or a form that did not go through. */
export function problemTitle(
  locale: 'en' | 'ja',
  problem: { code: string; status: number },
  asked: 'page' | 'form',
): string {
  const ja = locale === 'ja';
  if (problem.code === 'sign-in-required') return ja ? 'ログインが必要です' : 'Sign in to continue';
  if (problem.code === 'account-required') return ja ? 'アカウントの設定が必要です' : 'Set up your account first';
  if (asked === 'form') return ja ? '操作を完了できませんでした' : 'Couldn’t complete that';
  if (problem.status === 404) return ja ? 'ページが見つかりません' : 'Page not found';
  return ja ? 'ページを表示できませんでした' : 'Couldn’t open the page';
}
