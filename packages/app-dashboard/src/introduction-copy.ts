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
  screenshotCaption: string;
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
    /** `items` are the steps of publishing, in order. */
    registry: ServiceCopy & { also: string };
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
      screenshotCaption: '内蔵スキン Synesthesia で、デモ用の譜面をオートプレイした画面です。',
      items: [
        {
          title: 'フォルダや ZIP のまま読み込む',
          text: 'BMS、BME、BML、PMS、bmson に対応しています。ファイルはブラウザの中だけで処理し、サーバーには送りません。',
        },
        {
          title: '5 鍵から 48 鍵まで',
          text: '5、7、9、10、14、24、48 鍵の譜面を、キーボード、コントローラー、タッチ操作で遊べます。',
        },
        {
          title: 'スマートフォンとタブレット',
          text: '縦画面用のレイアウトがあります。ホーム画面に追加すると、アプリとして開けます。',
        },
        {
          title: 'LR2・beatoraja のスキン',
          text: '配布されているスキンを読み込めます。内蔵スキンも用意しています。',
        },
        {
          title: '3 つの判定ルール',
          text: 'LR2、beatoraja、名前を言ってはいけないあのゲームから選べます。ゲージは判定ルールとは別に選べます。',
        },
        {
          title: 'リプレイと録画',
          text: 'プレイをリプレイに残して見返せます。MP4 か WebM の動画に録画することもできます。',
        },
      ],
    },
    scoreboard: {
      lead: 'Play のスコアを譜面ごとのランキングに載せます。送信は、Play の設定で有効にしたときだけ行います。',
      open: 'Scoreboard を開く',
      screenshotAlt:
        'Scoreboard の譜面ごとのランキング。順位、クリアランプ、プレイヤー名、BP、EX スコアとランクが 1 行ずつ並ぶ。',
      screenshotCaption: 'デモ用のスコアを登録したランキングです。',
      items: [
        {
          title: 'リプレイから採点',
          text: '送られたリプレイをサーバーで判定し直して、スコアを計算します。',
        },
        {
          title: 'ルールごとのランキング',
          text: '1 回のプレイを、LR2、beatoraja、名前を言ってはいけないあのゲームの 3\u00a0つのルールで採点します。',
        },
        {
          title: 'リプレイの公開',
          text: 'ランキングに載っているプレイは、リプレイを再生したりダウンロードしたりできます。',
        },
        {
          title: 'ライバル',
          text: 'ライバルに登録したプレイヤーと、同じ譜面のスコアを見比べられます。',
        },
        {
          title: 'コースと段位認定',
          text: '続けて遊んだコースや段位認定の成績も記録します。',
        },
      ],
    },
    registry: {
      lead: '自分の BMS を公開できます。アップロードから公開まで、ブラウザだけで済みます。',
      open: 'Registry を開く',
      screenshotAlt:
        'Registry の楽曲のページ。曲名の下に、プレイ、ダウンロード、ライブラリへの追加のボタンと、譜面のプレビューがある。',
      screenshotCaption: 'デモ用の楽曲のページです。プレビューで譜面と音を確かめられます。',
      items: [
        {
          title: 'アップロードする',
          text: '譜面、音声、画像を、フォルダか ZIP のまま選びます。中断しても続きから送れます。',
        },
        {
          title: '内容を確かめる',
          text: 'Registry が譜面を調べ、足りないファイルがあれば知らせます。公開する前に Play でテストプレイできます。',
        },
        {
          title: '公開する',
          text: '楽曲のページができ、訪れた人が試聴したり Play で遊んだりできます。許可すれば、元のファイルもダウンロードできます。',
        },
      ],
      also: '楽曲を集めたパッケージ、コース、段位認定、難易度表も公開できます。チームを作ると、作品を共同で管理できます。',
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
      screenshotCaption: 'A demo chart on auto play in Synesthesia, one of the built-in skins.',
      items: [
        {
          title: 'Load a folder or a ZIP',
          text: 'Play reads BMS, BME, BML, PMS and bmson. Your files stay in the browser and are never uploaded.',
        },
        {
          title: 'From 5 keys to 48',
          text: 'Play 5, 7, 9, 10, 14, 24 and 48-key charts with a keyboard, a controller or touch.',
        },
        {
          title: 'Phones and tablets',
          text: 'There is a layout for portrait screens. Add Play to your home screen to open it as an app.',
        },
        {
          title: 'LR2 and beatoraja skins',
          text: 'Load the skins people already share, or use a built-in one.',
        },
        {
          title: 'Three judge rules',
          text: 'Choose LR2, beatoraja or That-Which-Must-Not-Be-Named. You choose the gauge separately.',
        },
        {
          title: 'Replays and recording',
          text: 'Keep a replay of a play and watch it again, or record the play as an MP4 or WebM video.',
        },
      ],
    },
    scoreboard: {
      lead: 'Rank your scores from Play on each chart. Play sends them only after you turn this on in its options.',
      open: 'Open the Scoreboard',
      screenshotAlt:
        "A chart's ranking on the Scoreboard: each row has a position, clear lamp, player, bad and poor count, EX score and rank.",
      screenshotCaption: 'A ranking with demo scores.',
      items: [
        {
          title: 'Scored from the replay',
          text: 'The server judges the replay you send again and calculates the score from it.',
        },
        {
          title: 'A ranking for each rule',
          text: 'Each play is scored under three rules: LR2, beatoraja and That-Which-Must-Not-Be-Named.',
        },
        {
          title: 'Replays anyone can watch',
          text: 'Every play in the rankings has a replay to watch or download.',
        },
        {
          title: 'Rivals',
          text: 'Add players as rivals and compare your scores on the same charts.',
        },
        {
          title: 'Courses and dan certifications',
          text: 'Results of courses and dan certifications are recorded too.',
        },
      ],
    },
    registry: {
      lead: 'Publish your own BMS. You do everything from upload to release in the browser.',
      open: 'Open the Registry',
      screenshotAlt:
        "A track's page on the Registry: buttons to play it, download it and add it to a library, above a preview of the chart.",
      screenshotCaption: 'The page of a demo track. The preview plays the chart with its sound.',
      items: [
        {
          title: 'Upload the files',
          text: 'Choose the charts, audio and images as a folder or a ZIP. An interrupted upload continues where it stopped.',
        },
        {
          title: 'Check the result',
          text: 'The Registry reads the charts and lists missing files. You can try the charts in Play before you publish.',
        },
        {
          title: 'Publish',
          text: 'The track gets its own page, where visitors can listen to it and play it. They can download the original files if you allow it.',
        },
      ],
      also: 'You can also publish packages of tracks, courses, dan certifications and difficulty tables, and manage them together as a team.',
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
