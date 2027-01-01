import type { Locale } from '@be-music/service-web-theme';

/** What a moderator just did, which the page says once (`?notice=`). */
export const ADMIN_NOTICES = ['taken-down', 'dismissed', 'already-decided', 'paused', 'resumed'] as const;
export type AdminNotice = (typeof ADMIN_NOTICES)[number];

const en = {
  heading: 'Moderation',
  notices: {
    'taken-down': 'The track was taken down and the report closed.',
    dismissed: 'The report was dismissed.',
    'already-decided': 'This report was already decided. Nothing was changed.',
    paused: 'Uploads are paused.',
    resumed: 'Uploads are open again.',
  } satisfies Record<AdminNotice, string>,
  reports: 'Reports',
  open: (count: number) => `${count} open`,
  oldest: (shown: number) => `Showing the ${shown} oldest reports.`,
  none: 'No open reports.',
  held: 'Distribution paused',
  yanked: 'Taken down',
  revision: (revision: number) => `Revision ${revision}`,
  openTrack: 'Open track page',
  noTrackPage: {
    held: 'The track page is closed while distribution is paused.',
    yanked: 'This revision was taken down, so it has no track page.',
    private: 'This track is private, so it has no public page.',
  },
  noDetails: 'The text of this report could not be read.',
  contact: 'Contact',
  name: 'Rights holder or agent',
  work: 'Original work',
  basis: 'Basis of the right',
  technical: 'Technical details',
  reporter: 'Reporter’s account ID',
  reportId: 'Report ID',
  releaseId: 'Release ID',
  manifest: 'Open manifest',
  cancel: 'Cancel',
  note: 'Note (optional)',
  noteHint: 'Kept only in the moderation records.',
  takeDown: {
    open: 'Take down…',
    title: 'Take down this track?',
    warning: (revision: number) =>
      `Revision ${revision} will stop being public, and the track will not go back to an earlier revision. Other revisions are not taken down.`,
    yanked: 'This revision is already taken down. This only closes the report.',
    confirm: 'I understand that a taken-down revision cannot be restored.',
    submit: 'Take down',
    busy: 'Taking down…',
  },
  dismiss: {
    open: 'Dismiss report…',
    title: 'Dismiss this report?',
    resumes: 'Distribution of this track will resume.',
    staysHeld: 'Distribution stays paused, because another rights report on this track is still open.',
    unchanged: 'The track stays as it is.',
    submit: 'Dismiss report',
    busy: 'Dismissing…',
  },
  intake: {
    heading: 'Uploads',
    open: 'Open',
    paused: 'Paused',
    since: 'Paused since',
    reason: 'Reason',
    pause: {
      open: 'Pause uploads…',
      title: 'Pause uploads?',
      warning:
        'New uploads, file checks and preparations will be refused, and waiting ones will not start. Running ones finish. Browsing, publishing and taking down still work.',
      reason: 'Reason (optional)',
      reasonHint: 'Authors see it when an upload or a preparation is refused.',
      submit: 'Pause uploads',
      busy: 'Pausing…',
    },
    resume: {
      open: 'Resume uploads…',
      title: 'Resume uploads?',
      warning: 'New uploads will be accepted, and waiting file checks and preparations will start.',
      submit: 'Resume uploads',
      busy: 'Resuming…',
    },
  },
};

export type AdminText = typeof en;

const ja: AdminText = {
  heading: '運営',
  notices: {
    'taken-down': '楽曲を取り下げ、通報を対応済みにしました。',
    dismissed: '通報を却下しました。',
    'already-decided': 'この通報はすでに対応済みです。変更は行っていません。',
    paused: 'アップロードの受け付けを停止しました。',
    resumed: 'アップロードの受け付けを再開しました。',
  },
  reports: '通報',
  open: (count) => `未対応 ${count} 件`,
  oldest: (shown) => `古い順に ${shown} 件を表示しています。`,
  none: '未対応の通報はありません。',
  held: '配信停止中',
  yanked: '取り下げ済み',
  revision: (revision) => `リビジョン ${revision}`,
  openTrack: '楽曲ページを開く',
  noTrackPage: {
    held: '配信停止中のため、楽曲ページは開けません。',
    yanked: '取り下げ済みのため、楽曲ページはありません。',
    private: '非公開の楽曲のため、楽曲ページはありません。',
  },
  noDetails: '通報の本文を読み込めませんでした。',
  contact: '連絡先',
  name: '権利者または代理人',
  work: '対象の作品',
  basis: '権利の根拠',
  technical: '技術情報',
  reporter: '通報者のアカウント ID',
  reportId: '通報 ID',
  releaseId: 'リリース ID',
  manifest: 'マニフェストを開く',
  cancel: 'キャンセル',
  note: 'メモ（任意）',
  noteHint: '運営の記録にだけ残ります。',
  takeDown: {
    open: '公開を取り下げる…',
    title: 'この楽曲を取り下げますか？',
    warning: (revision) =>
      `リビジョン ${revision} の公開が止まります。前のリビジョンには戻りません。ほかのリビジョンは取り下げません。`,
    yanked: 'このリビジョンはすでに取り下げられています。通報を対応済みにするだけです。',
    confirm: '取り下げたリビジョンは元に戻せないことを確認しました。',
    submit: '取り下げる',
    busy: '取り下げています…',
  },
  dismiss: {
    open: '通報を却下する…',
    title: 'この通報を却下しますか？',
    resumes: 'この楽曲の配信が再開します。',
    staysHeld: 'この楽曲には未対応の権利侵害の通報がほかにもあるため、配信は停止したままです。',
    unchanged: '楽曲の公開状態は変わりません。',
    submit: '却下する',
    busy: '却下しています…',
  },
  intake: {
    heading: 'アップロードの受け付け',
    open: '受け付け中',
    paused: '停止中',
    since: '停止した日時',
    reason: '理由',
    pause: {
      open: '受け付けを停止する…',
      title: 'アップロードの受け付けを停止しますか？',
      warning:
        '新しいアップロード、ファイルの確認、配信準備を受け付けません。順番待ちの処理も始まりません。実行中の処理は最後まで進みます。閲覧、公開、取り下げは今までどおり使えます。',
      reason: '理由（任意）',
      reasonHint: 'アップロードや配信準備を断るときに、作者に表示します。',
      submit: '停止する',
      busy: '停止しています…',
    },
    resume: {
      open: '受け付けを再開する…',
      title: 'アップロードの受け付けを再開しますか？',
      warning: '新しいアップロードを受け付け、順番待ちのファイルの確認と配信準備を始めます。',
      submit: '再開する',
      busy: '再開しています…',
    },
  },
};

export const adminText = (locale: Locale): AdminText => (locale === 'ja' ? ja : en);
