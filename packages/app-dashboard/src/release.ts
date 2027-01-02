import manifest from '../package.json' with { type: 'json' };

// Newest first. Dates follow the production merges in Japan.
export const release = {
  version: manifest.version,
  initial: '0.5.1',
  changes: [
    {
      version: '0.6.2',
      date: '2027-01-02',
      items: [
        {
          en: 'Made sign-in easier to find on the Dashboard.',
          ja: 'Dashboardでサインインの入口を見つけやすくしました。',
        },
        {
          en: 'Explained how to keep access to a guest account.',
          ja: 'ゲストアカウントを引き継ぐ方法を説明しました。',
        },
        {
          en: 'Clarified which scores appear in rankings.',
          ja: 'ランキングに掲載されるスコアの条件を明記しました。',
        },
        {
          en: 'Made FAQ controls and screenshot enlargement easier to find on phones.',
          ja: 'スマートフォンでFAQの開閉やスクリーンショットの拡大操作がわかりやすくなりました。',
        },
      ],
    },
    {
      version: '0.6.1',
      date: '2027-01-02',
      items: [
        {
          en: 'Improved sign-in performance as the number of accounts grows.',
          ja: 'アカウント数が増えてもサインインに時間がかかりにくくなりました。',
        },
      ],
    },
    {
      version: '0.6.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Added navigation to enlarged screenshots. Use the side buttons or arrow keys to browse without closing the viewer.',
          ja: 'トップページにスクリーンショットの切り替え機能を追加しました。拡大したまま左右のボタンや矢印キーで次の画像に移れます。',
        },
        {
          en: 'Account settings now start with your avatar, handle and display name.',
          ja: 'アカウント設定の先頭にアバター、ハンドル、表示名をまとめました。',
        },
        {
          en: 'Open your Scoreboard and Registry profile settings from your account.',
          ja: 'アカウント設定にプロフィール編集用のリンクを追加しました。ScoreboardとRegistryの設定画面を直接開けます。',
        },
        {
          en: 'A progress bar shows page loads and buttons show when an action is in progress.',
          ja: 'ページの読み込み中は進捗バーを、操作の処理中はボタンにインジケーターを表示するようにしました。',
        },
      ],
    },
    {
      version: '0.5.4',
      date: '2027-01-02',
      items: [
        {
          en: 'Grouped information and donation links in the footer.',
          ja: 'フッタに案内と寄付のリンクをまとめました。',
        },
        {
          en: 'Open the Be-Music introduction from Accounts.',
          ja: 'アカウント画面のフッタにBe-Musicの紹介ページへのリンクを追加しました。',
        },
      ],
    },
    {
      version: '0.5.3',
      date: '2027-01-01',
      items: [
        {
          en: 'Fixed tooltips that stayed on screen after a tap.',
          ja: 'タップ後もツールチップが残る問題を修正しました。',
        },
      ],
    },
    {
      version: '0.5.2',
      date: '2027-01-01',
      items: [
        {
          en: 'Clarified when data may reset during the public beta.',
          ja: 'パブリックベータ期間中にデータがリセットされる場合について説明を追加しました。',
        },
      ],
    },
  ],
};
