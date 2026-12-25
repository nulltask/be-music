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
}

/** What the Registry offers to one group of its users. */
export interface RegistryAudience {
  heading: string;
  items: readonly Item[];
}

export interface IntroductionCopy {
  title: string;
  description: string;
  heading: string;
  lead: string;
  play: string;
  signUp: string;
  dashboard: string;
  cost: string;
  services: {
    play: ServiceCopy;
    scoreboard: ServiceCopy;
    /** The two audiences stand side by side, so both have the same number of items. */
    registry: Omit<ServiceCopy, 'items'> & {
      audiences: readonly [players: RegistryAudience, authors: RegistryAudience];
    };
  };
  common: readonly [account: Item, source: Item];
  sourceLink: string;
  faq: { heading: string; items: readonly Item[] };
  closing: { heading: string; text: string };
}

const ja: IntroductionCopy = {
  title: 'Be-Music - BMS を遊ぶ、競う、公開する',
  description:
    'Be-Music は、BMS・bmson の譜面をブラウザで遊び、スコアを比べ、自分の作品を公開できるオープンソースの Web サービスです。',
  heading: 'BMS を遊ぶ、競う、公開する',
  lead: 'Be-Music は、音楽ゲームの譜面形式 BMS・bmson のためのオープンソースの Web サービスです。譜面を遊ぶ Play、スコアを比べる Scoreboard、作品を公開する Registry を、1\u00a0つのアカウントで使えます。',
  play: 'プレイする',
  signUp: '新規登録・ログイン',
  dashboard: 'ダッシュボードを開く',
  cost: '無料で使えます。遊ぶだけならアカウントも要りません。',
  services: {
    play: {
      lead: '手元の譜面を、インストールせずにブラウザで遊べます。',
      open: 'Play を開く',
      screenshotAlt:
        'Be-Music Play のプレイ画面。左にスクラッチと 7 鍵のレーン、中央にスコアグラフ、右に曲名と判定の内訳が並ぶ。',
      items: [
        {
          title: '手元の譜面をそのまま読み込む',
          text: 'BMS、BME、BML、PMS、bmson のフォルダや ZIP を開けます。ファイルはサーバーに送りません。',
        },
        {
          title: '譜面がなくても始められる',
          text: 'Registry で公開されている楽曲を、選曲画面から探してそのまま遊べます。',
        },
        {
          title: '5 鍵から 48 鍵、PC からスマートフォンまで',
          text: '5、7、9、10、14、24、48 鍵の譜面を、キーボード、コントローラー、タッチ操作で遊べます。',
        },
        {
          title: 'LR2・beatoraja の環境を持ち込む',
          text: 'スキンとコースファイルを読み込めます。判定ルールとゲージも、それぞれのものを選べます。',
        },
        {
          title: '苦手な小節をくり返し練習',
          text: '譜面を見ながら小節を選び、その範囲だけをくり返し遊べます。テンポを落とすこともできます。',
        },
        {
          title: 'ゴーストと競う',
          text: '自己ベストやライバル、Scoreboard 1\u00a0位のリプレイを相手に遊べます。',
        },
      ],
    },
    scoreboard: {
      lead: 'Play のスコアを譜面ごとのランキングに載せます。送信は、Play の設定で有効にしたときだけ行います。',
      open: 'Scoreboard を開く',
      screenshotAlt:
        'Scoreboard の譜面ごとのランキング。順位、クリアランプ、プレイヤー名、BP、EX スコアとランクが 1 行ずつ並ぶ。',
      items: [
        {
          title: 'リプレイから採点',
          text: '送られたリプレイをサーバーで判定し直し、LR2、beatoraja、名前を言ってはいけないあのゲームの 3\u00a0つのルールでランキングに載せます。',
        },
        {
          title: '抜かれたらわかる',
          text: 'ライバルに自己ベストを抜かれた譜面と点差が、Play の選曲画面に並びます。',
        },
        {
          title: 'あと少しの譜面がわかる',
          text: 'クリアまでのゲージの差や、1\u00a0つ上の順位までの点差を、Play の選曲画面に表示します。',
        },
        {
          title: '難易度表の進み具合',
          text: '難易度表のレベルごとに、クリアランプの内訳を見られます。',
        },
        {
          title: '仲間内のイベント',
          text: '譜面と期間を決めて、リンクを知っている人だけが参加できるランキングを開けます。',
        },
      ],
    },
    registry: {
      lead: 'BMS の楽曲を見つけて遊べます。作者は、アップロードから公開までをブラウザだけで済ませられます。',
      open: 'Registry を開く',
      screenshotAlt:
        'Registry の楽曲のページ。曲名の下に、プレイ、ダウンロード、ライブラリへの追加のボタンと、譜面のプレビューがある。',
      audiences: [
        {
          heading: 'プレイヤー向け',
          items: [
            {
              title: '聴いてから遊べる',
              text: '楽曲のページで譜面のプレビューを再生できます。気に入ったら、そのまま Play で遊べます。',
            },
            {
              title: '新作が届く',
              text: 'アーティストやチームをライブラリに追加すると、新しい楽曲も Play の選曲画面に並びます。',
            },
            {
              title: 'コースや難易度表も探せる',
              text: '公開されているパッケージ、コース、段位認定、難易度表を Play に追加できます。',
            },
            {
              title: 'ダウンロードもできる',
              text: '作者が許可した楽曲は、ZIP でダウンロードできます。',
            },
          ],
        },
        {
          heading: '作者向け',
          items: [
            {
              title: '公開前に確かめられる',
              text: '足りないファイルがあれば知らせます。公開する前に Play でテストプレイできます。',
            },
            {
              title: '変換は任せられる',
              text: '許可すると、音声や画像をブラウザ向けの軽い形式に変換します。譜面ファイルは書き換えません。',
            },
            {
              title: '許可する範囲を決められる',
              text: 'ダウンロードや変換を許可するかを、楽曲ごとに選べます。公開範囲はあとから変えられます。',
            },
            {
              title: '遊ばれ方がわかる',
              text: '譜面ごとのクリア率や、ゲージが尽きた位置の統計を Scoreboard で見られます。',
            },
          ],
        },
      ],
    },
  },
  common: [
    {
      title: 'アカウントは共通です',
      text: 'パスキー、Google、Discord のどれかで登録すると、すべてのサービスで使えます。ゲストとして始めて、あとからログイン方法を追加することもできます。',
    },
    {
      title: 'ソースコードを公開しています',
      text: 'プレイヤーもサーバーも、MIT ライセンスで GitHub に公開しています。不具合の報告や提案は Issue で受け付けています。',
    },
  ],
  sourceLink: 'GitHub で見る',
  faq: {
    heading: 'よくある質問',
    items: [
      {
        title: 'BMS とは何ですか？',
        text: '鍵盤を叩いて曲を演奏する音楽ゲームのための譜面形式です。仕様は 1998 年に公開され、いまも作者のサイトやイベントで新しい作品が発表されています。bmson は、同じ用途のために JSON で作られた形式です。',
      },
      {
        title: '譜面はどこで手に入りますか？',
        text: '作者のサイトや BMS のイベントで配布されています。ダウンロードした ZIP か、展開したフォルダを Play に読み込んでください。Registry で公開されている楽曲は、ダウンロードせずに Play で開けます。',
      },
      {
        title: '料金はかかりますか？',
        text: 'かかりません。どのサービスも無料です。',
      },
      {
        title: '手元の譜面はサーバーに送られますか？',
        text: 'いいえ。Scoreboard への送信を有効にすると、キー入力とノーツの配置を記録したリプレイを送りますが、音声や画像は送りません。',
      },
      {
        title: 'データが消えることはありますか？',
        text: 'あります。いまはパブリックベータのため、スコアや登録した内容を予告なく削除することがあります。',
      },
    ],
  },
  closing: {
    heading: '譜面を用意して、遊んでみる',
    text: 'Play を開き、BMS のフォルダか ZIP をドロップすると選曲画面に並びます。',
  },
};

const en: IntroductionCopy = {
  title: 'Be-Music - Play, score and publish BMS charts',
  description:
    'Be-Music is a set of open-source web services for BMS and bmson charts: play them in your browser, compare scores and publish your own.',
  heading: 'Play, score and publish BMS charts',
  lead: 'Be-Music is a set of open-source web services for BMS and bmson, chart formats for rhythm games played on keys. Play runs charts, Scoreboard compares scores and Registry publishes your work. One account covers all three.',
  play: 'Play',
  signUp: 'Sign up or sign in',
  dashboard: 'Open the Dashboard',
  cost: 'Free to use. You do not need an account to play.',
  services: {
    play: {
      lead: 'Play the charts you have in your browser, with nothing to install.',
      open: 'Open Play',
      screenshotAlt:
        'The Be-Music Play screen: the turntable and seven key lanes on the left, a score graph in the middle, the track title and judge counts on the right.',
      items: [
        {
          title: 'Load the charts you have',
          text: 'Open a folder or a ZIP of BMS, BME, BML, PMS or bmson charts. Your files are never uploaded.',
        },
        {
          title: 'Start without any charts',
          text: 'Find the tracks published on the Registry from the selection screen and play them right away.',
        },
        {
          title: 'From 5 keys to 48, desktop to phone',
          text: 'Play 5, 7, 9, 10, 14, 24 and 48-key charts with a keyboard, a controller or touch.',
        },
        {
          title: 'Bring your LR2 or beatoraja setup',
          text: 'Load your skins and course files, and choose the judge rules and gauges of either.',
        },
        {
          title: 'Practice the bars you miss',
          text: 'Pick bars on the chart and loop them, at a slower tempo if you like.',
        },
        {
          title: 'Race a ghost',
          text: 'Play against the replay of your own best, a rival or the top of the Scoreboard.',
        },
      ],
    },
    scoreboard: {
      lead: 'Rank your scores from Play on each chart. Play sends them only after you turn this on in its options.',
      open: 'Open the Scoreboard',
      screenshotAlt:
        "A chart's ranking on the Scoreboard: each row has a position, clear lamp, player, bad and poor count, EX score and rank.",
      items: [
        {
          title: 'Scored from the replay',
          text: 'The server judges the replay you send again and ranks it under three rules: LR2, beatoraja and That-Which-Must-Not-Be-Named.',
        },
        {
          title: 'Know when you are passed',
          text: "Play's selection screen lists the charts on which a rival passed your best, and by how many points.",
        },
        {
          title: 'See what is within reach',
          text: 'The same screen lists the charts on which you are just short of a clear or of the next place.',
        },
        {
          title: 'Progress on difficulty tables',
          text: 'See the clear lamps you have on each level of a difficulty table.',
        },
        {
          title: 'Events among friends',
          text: 'Pick the charts and the dates, then share a link. Only people who have it can join the ranking.',
        },
      ],
    },
    registry: {
      lead: 'Find BMS tracks and play them. Authors do everything from upload to release in the browser.',
      open: 'Open the Registry',
      screenshotAlt:
        "A track's page on the Registry: buttons to play it, download it and add it to a library, above a preview of the chart.",
      audiences: [
        {
          heading: 'For players',
          items: [
            {
              title: 'Listen before you play',
              text: "A track's page plays a preview of its charts, and one button opens them in Play.",
            },
            {
              title: 'New releases come to you',
              text: 'Add an artist or a team to your library, and their new tracks appear in Play too.',
            },
            {
              title: 'Courses and tables too',
              text: 'Add published packages, courses, dan certifications and difficulty tables to Play.',
            },
            {
              title: 'Downloads',
              text: 'Download a track as a ZIP if its author allows it.',
            },
          ],
        },
        {
          heading: 'For authors',
          items: [
            {
              title: 'Check before you publish',
              text: 'The Registry lists missing files, and you can try the charts in Play first.',
            },
            {
              title: 'Conversion is done for you',
              text: 'If you allow it, audio and images are converted to lighter formats for browsers. Your chart files stay as they are.',
            },
            {
              title: 'You decide what is allowed',
              text: 'Allow downloads and conversion for each track. You can change who sees it later.',
            },
            {
              title: 'See how your charts are played',
              text: 'The Scoreboard shows the clear rate of each chart and where gauges ran out.',
            },
          ],
        },
      ],
    },
  },
  common: [
    {
      title: 'One account',
      text: 'Sign up with a passkey, Google or Discord, and the account works on every service. You can also start as a guest and add a sign-in method later.',
    },
    {
      title: 'Open source',
      text: 'The player and the servers are on GitHub under the MIT License. Report problems and suggest changes in its issues.',
    },
  ],
  sourceLink: 'View on GitHub',
  faq: {
    heading: 'Questions',
    items: [
      {
        title: 'What is BMS?',
        text: 'A chart format for rhythm games in which you perform a track on keys. Its specification was published in 1998, and authors still release new work on their sites and at events. bmson is a later format for the same purpose, based on JSON.',
      },
      {
        title: 'Where do I get charts?',
        text: 'Authors share them on their sites and at BMS events. Load the ZIP you downloaded, or the folder you extracted from it, into Play. Tracks published on the Registry open in Play without a download.',
      },
      {
        title: 'Does it cost anything?',
        text: 'No. Every service is free.',
      },
      {
        title: 'Are my charts uploaded?',
        text: 'No. If you turn on sending scores to the Scoreboard, Play sends a replay, which holds your key presses and the note layout. It does not send audio or images.',
      },
      {
        title: 'Can my data be deleted?',
        text: 'Yes. During the public beta, scores and anything you register may be deleted without notice.',
      },
    ],
  },
  closing: {
    heading: 'Bring a chart and play',
    text: 'Open Play and drop a BMS folder or ZIP on it. The tracks appear in the selection screen.',
  },
};

export const INTRODUCTION_COPY: Readonly<Record<Locale, IntroductionCopy>> = { ja, en };
