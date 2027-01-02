import type { Locale } from '@be-music/service-web-theme';

interface Item {
  title: string;
  text: string;
}

/** One service's section: what it is for, its button, its features and its screenshot. */
export interface ServiceCopy {
  lead: string;
  open: string;
  items: readonly Item[];
  screenshotAlt: string;
  /** What the three smaller screenshots under the main one show. */
  moreAlts: readonly [string, string, string];
}

/** What the Registry offers to one group of its users. */
export interface RegistryAudience {
  heading: string;
  items: readonly Item[];
}

/** One row of the account table. Everything in it is available with an account. */
export interface AccountFeature {
  label: string;
  withoutAccount: boolean;
}

export interface IntroductionCopy {
  title: string;
  description: string;
  heading: string;
  lead: readonly [string, string];
  play: string;
  signUp: string;
  dashboard: string;
  cost: string;
  /** The smaller screenshots, which open enlarged. */
  enlarged: { open: string; title: string; close: string; previous: string; next: string };
  services: {
    play: ServiceCopy;
    scoreboard: ServiceCopy & { submissionNote: string };
    /** The two audiences stand side by side, so both have the same number of items. */
    registry: Omit<ServiceCopy, 'items'> & {
      audiences: readonly [players: RegistryAudience, authors: RegistryAudience];
    };
  };
  account: Item & {
    /** The table's headings: what it compares, then a column without an account and one with it. */
    columns: readonly [feature: string, without: string, withAccount: string];
    available: string;
    unavailable: string;
    features: readonly AccountFeature[];
  };
  source: Item;
  feedbackLink: string;
  sourceLink: string;
  faq: { heading: string; items: readonly Item[] };
  closing: { heading: string; text: string };
}

const ja: IntroductionCopy = {
  title: 'Be-Music - BMS を、ブラウザで。',
  description:
    'Be-Music は、BMS・bmson の譜面をブラウザで遊び、スコアを比べ、自分の作品を公開できるオープンソースの Web サービスです。',
  heading: 'BMS を、ブラウザで。',
  lead: [
    'お気に入りの譜面を遊ぶ。ライバルとスコアを競う。自分の作品を公開する。',
    'Be-Music なら、すべてブラウザで楽しめます。',
  ],
  play: 'プレイする',
  signUp: '新規登録・ログイン',
  dashboard: 'ダッシュボードを開く',
  cost: '無料・インストール不要。アカウントなしでも遊べます。',
  enlarged: {
    open: '拡大表示',
    title: '拡大したスクリーンショット',
    close: '閉じる',
    previous: '前の画像',
    next: '次の画像',
  },
  services: {
    play: {
      lead: 'いつもの譜面も、初めて出会う楽曲も。インストール不要の BMS プレイヤーです。',
      open: 'Play を開く',
      screenshotAlt:
        'Be-Music Play のプレイ画面。左にスクラッチと 7 鍵のレーン、中央にスコアグラフ、右に曲名と判定の内訳が並ぶ。',
      moreAlts: [
        '選曲画面。左に選んだ譜面のレベルと BPM、右に譜面の一覧、下にプレイオプションが並ぶ。',
        '練習する小節を選ぶ画面。譜面の 9 小節目から 12 小節目までを選んでいて、テンポやゲージも変えられる。',
        'リザルト画面。DJ LEVEL、スコア、判定の内訳と、ゲージと EX スコアの推移が並ぶ。',
      ],
      items: [
        {
          title: '手元の譜面をそのままプレイ',
          text: 'BMS、PMS、bmson に対応。フォルダや ZIP をそのまま開けます。ファイルはサーバーに送信されません。',
        },
        {
          title: '新しい楽曲に出会う',
          text: 'Registry で公開されている楽曲を、選曲画面から探してすぐに遊べます。',
        },
        {
          title: '5 鍵から 48 鍵まで遊べる',
          text: '5、7、9、10、14、24、48 鍵に対応。キーボード、コントローラー、タッチ操作で遊べます。',
        },
        {
          title: '慣れ親しんだプレイ環境で',
          text: 'LR2・beatoraja のスキンやコースファイルを読み込めます。判定ルールとゲージの仕様も、LR2・beatoraja からそれぞれ独立して選べます。',
        },
        {
          title: '苦手なところを集中練習',
          text: '練習したい小節を選んで、何度でもくり返しプレイ。テンポを落として練習することもできます。',
        },
        {
          title: 'ゴーストに挑戦',
          text: '自己ベスト、ライバル、ランキング 1\u00a0位のリプレイと競えます。',
        },
      ],
    },
    scoreboard: {
      lead: 'ライバルと競う。自己ベストを更新する。毎日のプレイが記録に残る、IR（インターネットランキング）です。',
      submissionNote:
        'スコアを送信するには、Play の設定でスコア送信を有効にしてください。ランキングへの掲載はプレイ条件によって異なります。',
      open: 'Scoreboard を開く',
      screenshotAlt:
        'Scoreboard の譜面ごとのランキング。順位、クリアランプ、プレイヤー名、BP、EX スコアとランクが 1 行ずつ並ぶ。',
      moreAlts: [
        'みんなのプレイの一覧。曲名、プレイヤー名、クリアランプ、EX スコアが新しい順に並ぶ。',
        '1 つのプレイを LR2、beatoraja、DX Mode の判定ルールで採点したスコアの比較。',
        'プレイヤーのページ。すべてのプレイの判定の内訳と、譜面ごとのクリアランプの数がある。',
      ],
      items: [
        {
          title: '3\u00a0つの判定ルールでスコアを比べる',
          text: 'リプレイをサーバーで再判定し、LR2、beatoraja、DX Mode それぞれのルールでスコアを記録します。',
        },
        {
          title: 'ライバルと競う',
          text: '自己ベストを抜かれた譜面とその点差を、Play の選曲画面で確認できます。',
        },
        {
          title: '次の目標を見つける',
          text: 'あと少しでクリアできる譜面や、もう少しで順位が上がる譜面を、Play の選曲画面から探せます。',
        },
      ],
    },
    registry: {
      lead: 'BMS の楽曲を公開し、見つけて遊べるサービスです。作者は、アップロードから公開までをブラウザだけで済ませられます。',
      open: 'Registry を開く',
      screenshotAlt:
        'Registry の楽曲のページ。曲名の下に、プレイ、ライブラリへの追加、ダウンロードのボタンと、譜面のプレビューがある。',
      moreAlts: [
        '楽曲の一覧。検索欄の下に、楽曲ごとのダウンロード、ライブラリへの追加、プレイのボタンが並ぶ。',
        'パッケージのページ。収録曲をまとめてライブラリに追加するボタンと、収録曲のプレビューがある。',
        '楽曲の登録内容を確認する画面。譜面から読み取った曲名、アーティスト、ジャンルを編集できる。',
      ],
      audiences: [
        {
          heading: '楽曲に出会う',
          items: [
            {
              title: '気になる楽曲をその場でプレイ',
              text: '楽曲のページでプレビューを試聴。気に入ったら、ダウンロードせずにそのまま Play で遊べます。',
            },
            {
              title: '好きなアーティストの新作をチェック',
              text: 'アーティストやチームをライブラリに追加すると、新作が自動的に Play の選曲画面に並びます。',
            },
            {
              title: 'パッケージでまとめて追加',
              text: 'アルバムやイベントの作品集を、まとめて Play のライブラリに追加できます。',
            },
            {
              title: '手元のプレイヤーでも楽しめる',
              text: '作者がダウンロードを許可している楽曲は、ZIP で保存して、普段使っている BMS プレイヤーでも遊べます。',
            },
          ],
        },
        {
          heading: '作品を届ける',
          items: [
            {
              title: '公開まで、すべてブラウザで',
              text: '作品のアップロードからファイルのチェック、テストプレイ、公開までをブラウザで完結できます。',
            },
            {
              title: '公開範囲とダウンロードの可否を選べる',
              text: 'リンクを知っている人だけに公開したり、非公開にしたりできます。ダウンロードの可否も選べます。',
            },
            {
              title: '仲間と一緒に作品を管理',
              text: 'チームを作成し、メンバーの役割に応じて作品を共同管理できます。',
            },
            {
              title: '作品をまとめて配信',
              text: '複数の楽曲をパッケージにまとめて公開できます。ほかのパッケージへの収録を許可するかどうかも選べます。',
            },
          ],
        },
      ],
    },
  },
  account: {
    title: 'アカウントを作ると、もっと楽しめます。',
    columns: ['できること', 'アカウントなし', 'アカウントあり'],
    available: 'できる',
    unavailable: 'できない',
    features: [
      { label: '手元の譜面や Registry の楽曲を遊ぶ', withoutAccount: true },
      { label: 'ランキングを見る', withoutAccount: true },
      { label: 'ランキングに参加してライバルと競う', withoutAccount: false },
      { label: 'Registry の楽曲をライブラリに追加し、複数の端末で同期する', withoutAccount: false },
      { label: '自分の作品を Registry で公開する', withoutAccount: false },
      { label: 'チームを作って仲間と作品を管理する', withoutAccount: false },
    ],
    text: 'パスキーならメールアドレスもパスワードも不要。Google や Discord でも登録できます。',
  },
  source: {
    title: '一緒に、Be-Music を育てよう。',
    text: '遊び心地や使い勝手の感想、不具合の報告、機能の提案を皆さんから募集しています。GitHub のアカウントがあれば、Issue から送れます。Be-Music はオープンソースなので、コードの改善にも参加できます。',
  },
  feedbackLink: '感想や不具合の報告を送る',
  sourceLink: 'ソースコードを見る',
  faq: {
    heading: 'よくある質問',
    items: [
      {
        title: 'BMS とは何ですか？',
        text: 'BMS（Be-Music Source）は、音楽ゲームのための譜面フォーマットです。1998 年に誕生し、現在も世界中のクリエイターによって新しい作品が発表されています。',
      },
      {
        title: '無料で遊べますか？',
        text: 'はい。Be-Music のすべてのサービスを無料で利用できます。',
      },
      {
        title: 'アカウント登録は必要ですか？',
        text: '遊ぶだけなら登録は不要です。ランキングに参加したり、Registry の楽曲をライブラリに追加したり、作品を公開したりするには、アカウント登録が必要です。',
      },
      {
        title: 'スマートフォンでも遊べますか？',
        text: 'タッチ操作で遊べますが、スマートフォンには正式対応していません。画面が狭く、端末やブラウザによって音声の遅延や描画性能にも差があるため、PC での利用をおすすめします。',
      },
      {
        title: '楽曲はどこで手に入りますか？',
        text: 'Registry で公開された楽曲を、そのままブラウザで遊べます。作者のサイトや BMS イベントなどで配布されている作品も、フォルダや ZIP から読み込めます。',
      },
      {
        title: '手元のファイルはサーバーに送信されますか？',
        text: 'Play で読み込んだファイルは端末内で処理されます。スコアの送信を有効にした場合は、リプレイなどのプレイデータが Scoreboard に送信されます。',
      },
      {
        title: 'パブリックベータとは何ですか？',
        text: '正式リリースに向けて、開発中のサービスを公開している期間です。パブリックベータのため、機能や仕様の変更など、やむを得ない事情により、スコアや登録データを削除する場合があります。',
      },
    ],
  },
  closing: {
    heading: 'はじめての BMS も、いつもの BMS も。',
    text: 'Registry で公開された楽曲も、手元の譜面も、ブラウザですぐに遊べます。',
  },
};

const en: IntroductionCopy = {
  title: 'Be-Music - Play BMS in your browser',
  description:
    'Be-Music is a set of open-source web services for BMS and bmson charts: play them in your browser, compare scores and publish your own.',
  heading: 'Play BMS in your browser',
  lead: [
    'Play your favorite charts. Beat your rivals’ scores. Publish your own work.',
    'With Be-Music, you can do it all in your browser.',
  ],
  play: 'Play',
  signUp: 'Sign up or sign in',
  dashboard: 'Open the Dashboard',
  cost: 'Free to play. No installation or account required.',
  enlarged: {
    open: 'Enlarge',
    title: 'Enlarged screenshot',
    close: 'Close',
    previous: 'Previous image',
    next: 'Next image',
  },
  services: {
    play: {
      lead: 'Rediscover your favorite charts and find new tracks to play. This BMS player runs in your browser with nothing to install.',
      open: 'Open Play',
      screenshotAlt:
        'The Be-Music Play screen: the turntable and seven key lanes on the left, a score graph in the middle, the track title and judge counts on the right.',
      moreAlts: [
        "The select screen: the chosen chart's level and BPM on the left, the list of charts on the right and the play options below.",
        'Choosing the bars to practice: bars 9 to 12 of a chart are selected, and the tempo and the gauge can be changed.',
        'The result screen: the DJ level, score and judge counts, with graphs of the gauge and the EX score.',
      ],
      items: [
        {
          title: 'Play your own charts',
          text: 'Open a folder or ZIP file containing BMS, PMS or bmson charts. Play reads the files on your device.',
        },
        {
          title: 'Discover new tracks',
          text: 'Browse tracks from the Registry on the music selection screen and play them right away.',
        },
        {
          title: 'Play with 5 to 48 keys',
          text: 'Play 5-, 7-, 9-, 10-, 14-, 24- and 48-key charts with a keyboard, a controller or a touchscreen.',
        },
        {
          title: 'Keep your familiar setup',
          text: 'Load your LR2 or beatoraja skins and course files. Choose LR2 or beatoraja independently for judgment rules and gauge behavior.',
        },
        {
          title: 'Practice tricky sections',
          text: 'Select the bars you want to practice and loop them as often as you like. You can slow down the tempo, too.',
        },
        {
          title: 'Challenge a ghost',
          text: 'Play against a replay of your personal best, a rival’s run or the top score on the chart.',
        },
      ],
    },
    scoreboard: {
      lead: 'Compete with rivals. Beat your personal best. Track your progress day by day on this Internet Ranking (IR).',
      submissionNote:
        'Enable score submission in Play settings to send scores. Whether a play appears in the rankings depends on how it was played.',
      open: 'Open the Scoreboard',
      screenshotAlt:
        "A chart's ranking on the Scoreboard: each row has a position, clear lamp, player, bad and poor count, EX score and rank.",
      moreAlts: [
        'The latest plays from the community, each with its track, player, clear lamp and EX score.',
        'One play scored under the LR2, beatoraja and DX Mode rulesets.',
        "A player's page: the judge counts of every play and the number of charts at each clear lamp.",
      ],
      items: [
        {
          title: 'Compare your score under three rulesets',
          text: 'The server scores your replay under each supported ruleset. Your gauge and other settings can limit which rulesets apply.',
        },
        {
          title: 'Compete with rivals',
          text: 'When a rival beats your personal best, the music selection screen in Play shows the chart and the point difference.',
        },
        {
          title: 'Find your next goal',
          text: 'Use the music selection screen in Play to find charts where you’re close to a clear or just a few points from moving up a rank.',
        },
      ],
    },
    registry: {
      lead: 'Publish, discover and play BMS tracks. Authors do everything from upload to release in the browser.',
      open: 'Open the Registry',
      screenshotAlt:
        "A track's page on the Registry: buttons to play it, add it to a library and download it, above a preview of the chart.",
      moreAlts: [
        'The list of tracks: a search box above the tracks, each with buttons to download it, add it to a library and play it.',
        "A package's page: a button to add all of its tracks to a library, above a preview of the tracks.",
        'Reviewing a track before it is registered: the title, artist and genre read from the charts can be edited.',
      ],
      audiences: [
        {
          heading: 'Discover tracks',
          items: [
            {
              title: 'Play a track on the spot',
              text: 'On supported tracks, open Be-Music Play from the track page without saving a ZIP file first.',
            },
            {
              title: 'Keep up with your favorite artists',
              text: 'Add an artist or team to your library and their new tracks will automatically appear on the music selection screen in Play.',
            },
            {
              title: 'Add a whole package',
              text: 'Add an album or a collection from a BMS event to your Play library all at once.',
            },
            {
              title: 'Play in your favorite BMS player',
              text: 'If the author allows downloads, save the track as a ZIP file and play it in your usual BMS player.',
            },
          ],
        },
        {
          heading: 'Share your work',
          items: [
            {
              title: 'Publish right from your browser',
              text: 'Upload your work, check the files, test your charts and publish, all in your browser.',
            },
            {
              title: 'Choose who can play and download',
              text: 'Share a track only with people who have the link, or keep it private. You also choose whether to allow downloads.',
            },
            {
              title: 'Manage your work as a team',
              text: 'Create a team and manage your work together. Each member’s role determines what they can do.',
            },
            {
              title: 'Release tracks together',
              text: 'Publish tracks as a package. You also choose whether to allow yours in other packages.',
            },
          ],
        },
      ],
    },
  },
  account: {
    title: 'What you can do with an account',
    columns: ['What you can do', 'Without an account', 'With an account'],
    available: 'Yes',
    unavailable: 'No',
    features: [
      { label: 'Play your own charts and tracks from the Registry', withoutAccount: true },
      { label: 'View the rankings', withoutAccount: true },
      { label: 'Join the rankings and compete with rivals', withoutAccount: false },
      { label: 'Add Registry tracks to your library and sync it across devices', withoutAccount: false },
      { label: 'Publish your work on the Registry', withoutAccount: false },
      { label: 'Create a team and manage your work together', withoutAccount: false },
    ],
    text: 'Sign up with a passkey without an email address or password. You can also use Google or Discord.',
  },
  source: {
    title: 'Help shape Be-Music',
    text: 'Tell us how Be-Music feels to play and use, report bugs and suggest features. With a GitHub account, you can open an issue. Be-Music is open source, so you can also help improve the code.',
  },
  feedbackLink: 'Send feedback or report a bug',
  sourceLink: 'View the source code',
  faq: {
    heading: 'Questions',
    items: [
      {
        title: 'What is BMS?',
        text: 'BMS (Be-Music Source) is a chart format for rhythm games. It dates back to 1998, and creators around the world still release new works today.',
      },
      {
        title: 'Can I play for free?',
        text: 'Yes. All Be-Music services are free.',
      },
      {
        title: 'Do I need an account?',
        text: 'You can play without an account and save plays as a guest. You need an account to add Registry tracks to your library or publish your work.',
      },
      {
        title: 'Can I play on a smartphone?',
        text: 'You can play with touch controls, but smartphones are not officially supported. We recommend a computer: phone screens are small, and audio latency and graphics performance vary by device and browser.',
      },
      {
        title: 'Where can I find tracks?',
        text: 'You can play tracks published on the Registry directly in your browser. You can also load tracks distributed through creators’ websites or BMS events from a folder or ZIP file.',
      },
      {
        title: 'Does Play upload my files?',
        text: 'Play processes your files on your device. If you enable score submission, Play sends gameplay data, including replays, to the Scoreboard.',
      },
      {
        title: 'What is the public beta?',
        text: 'The public beta lets you try Be-Music while we prepare for the official release. Because Be-Music is still in beta, unavoidable circumstances, such as changes to features or specifications, may require us to delete scores and account data.',
      },
    ],
  },
  closing: {
    heading: 'Your first BMS chart or an old favorite.',
    text: 'Play tracks published on the Registry or charts of your own, right in your browser.',
  },
};

export const INTRODUCTION_COPY: Readonly<Record<Locale, IntroductionCopy>> = { ja, en };
