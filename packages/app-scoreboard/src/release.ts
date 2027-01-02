import manifest from '../package.json' with { type: 'json' };

// Newest first. Dates follow the production merges in Japan.
export const release = {
  version: manifest.version,
  initial: '0.9.0',
  changes: [
    {
      version: '0.14.0',
      date: '2027-01-03',
      items: [
        {
          en: 'Shared links to charts, courses, players, chartsets and events now show their own preview images.',
          ja: '共有リンクにページごとのプレビュー画像を追加しました。譜面、コース、プレイヤー、譜面セット、イベントが対象です。',
        },
        {
          en: 'Scoreboard now records browser information with score and course submissions to help investigate issues. This information stays private.',
          ja: '不具合の調査用に、スコアやコース記録の送信時にブラウザー情報を記録するようにしました。この情報は非公開です。',
        },
      ],
    },
    {
      version: '0.13.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Report course runs and players as well as individual plays.',
          ja: '通報の対象を広げました。個別のプレイに加え、コースのプレイ記録やプレイヤーも通報できます。',
        },
        {
          en: 'Moderators can hide records and profile details. Suspended players cannot submit scores and their records leave the rankings until reinstatement.',
          ja: 'モデレーターが記録やプロフィールを非表示にできるようになりました。利用停止中はスコアを送信できず、記録はランキングの対象外です。',
        },
        {
          en: 'Profile links to supported social services now show their logos.',
          ja: 'プロフィールに掲載したSNSなどのリンクを各サービスのロゴに変更しました。',
        },
        {
          en: 'Read all chart statistics on phones without scrolling sideways.',
          ja: 'スマートフォンで横にスクロールせずに譜面の統計をすべて読めるようにしました。',
        },
        {
          en: 'Help explains how to switch rulesets on phones and when Play sends replays.',
          ja: 'ヘルプにスマートフォンで判定ルールを切り替える方法と、リプレイが送信される条件を追加しました。',
        },
      ],
    },
    {
      version: '0.12.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Scroll through older notifications under the bell.',
          ja: 'ベルの通知一覧で過去の通知も読めるようになりました。一覧を下にスクロールすると古い通知が表示されます。',
        },
        {
          en: 'Manage push notifications on the notifications page.',
          ja: '通知ページにプッシュ通知の設定をまとめました。受け取りたい通知の種類をここで変更できます。',
        },
        {
          en: 'Improved performance when submitting plays, listing events and merging accounts.',
          ja: 'プレイ記録の送信、イベント一覧の表示、アカウントの統合を高速化しました。',
        },
        {
          en: 'Fixed a push notification that could repeat items you had already read when a new update arrived before delivery.',
          ja: 'プッシュ通知の送信前に読んだ内容が、その後の新着通知に含まれて再び届く問題を修正しました。',
        },
      ],
    },
    {
      version: '0.11.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Added rival notifications. The header bell shows when someone beats your score as a rival or adds you as a rival.',
          ja: 'ライバル通知を追加しました。ライバルにスコアを抜かれたときや、誰かにライバル登録されたときにヘッダーのベルから確認できます。',
        },
        {
          en: 'Added Web Push. Enabling it in your browser also saves the notification types you selected. Notifications remain available for 90 days.',
          ja: 'ブラウザーのプッシュ通知に対応しました。有効にすると、その時点で選んだ通知の種類も保存されます。通知の保存期間は90日間です。',
        },
        {
          en: 'Confirm event deletion and reference score resets on the page.',
          ja: 'イベントの削除や参考スコアのリセットに確認画面を追加しました。ページを移動せずに操作を確定できます。',
        },
        {
          en: 'On phones, dialogs open from the bottom and keep their buttons visible as you scroll.',
          ja: 'スマートフォンではダイアログを画面下部に移し、スクロール中も操作ボタンが見えるようにしました。',
        },
        {
          en: 'Sign-in, event entry and saving now show progress.',
          ja: 'サインイン、イベント参加、保存の処理中であることがわかるようになりました。',
        },
      ],
    },
    {
      version: '0.10.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Open BMS-IR rankings from the related links on supported charts.',
          ja: '譜面の関連リンクにBMS-IRを追加しました。対応する譜面ではランキングを直接開けます。',
        },
        {
          en: 'Grouped About, Help and GitHub links in the footer.',
          ja: 'フッタにサービス紹介、ヘルプ、GitHubへのリンクをまとめました。',
        },
      ],
    },
    {
      version: '0.9.2',
      date: '2027-01-01',
      items: [
        {
          en: 'Fixed tooltips that stayed on screen after a tap.',
          ja: 'タップ後もツールチップが残る問題を修正しました。',
        },
      ],
    },
    {
      version: '0.9.1',
      date: '2027-01-01',
      items: [
        {
          en: 'Restored missing DX Mode results from October 2026.',
          ja: '2026年10月のDX Modeのリザルトが再び表示されるようになりました。',
        },
        {
          en: 'Clarified when rankings may reset during the public beta.',
          ja: 'パブリックベータ期間中にランキングがリセットされる場合について説明を追加しました。',
        },
        {
          en: 'Fixed timing windows that were too wide when Scoreboard rejudged replays of some #DEFEXRANK charts under beatoraja rules.',
          ja: 'リプレイをbeatorajaルールで再判定した際に、#DEFEXRANKを指定した一部の譜面で判定幅が広くなる問題を修正しました。',
        },
      ],
    },
  ],
};
