import manifest from '../package.json' with { type: 'json' };

// Newest first. Dates follow the production merges in Japan.
export const release = {
  version: manifest.version,
  initial: '0.20.0',
  changes: [
    {
      version: '0.22.0',
      date: '2027-01-03',
      items: [
        {
          en: 'Be-Music Registry now appears first on the built-in select screen.',
          ja: '標準の選曲画面でBe-Music Registryを一覧の先頭に移しました。',
        },
        {
          en: 'Added Registry views for title, artist, genre, BPM and publisher. Choose By creator to see releases from the same publisher.',
          ja: 'Registryに楽曲の分類を追加しました。タイトル、アーティスト、ジャンル、BPM、クリエイター別に探せます。',
        },
        {
          en: 'Browse by creation year as well as publication year. The creation year comes from the chart files’ last update.',
          ja: 'Registryに「制作年別」を追加しました。譜面ファイルの最終更新日をもとに、過去の作品も公開年にかかわらず探せます。',
        },
        {
          en: 'Added Not played yet to the Registry. It lists charts with no play record of your own.',
          ja: 'Registryに「未プレイ」を追加しました。自分のプレイ記録がない譜面だけを一覧で確認できます。',
        },
        {
          en: 'Daily picks suggests up to ten charts per key mode within your level range.',
          ja: 'Registryに「おまかせ」を追加しました。設定したレベル範囲から、キーモードごとに最大10譜面を日替わりで選ぶ機能です。',
        },
        {
          en: 'Added Most played to the Registry. It ranks charts by player count under your selected ruleset.',
          ja: 'Registryに「よく遊ばれている」を追加しました。選択中の判定ルールでプレイヤー数の多い譜面を探せます。',
        },
        {
          en: 'Added multi-word search. Combine a title and artist in one query. Exact phrases take priority. Help includes an example.',
          ja: '複数のキーワードを組み合わせた譜面検索に対応しました。曲名とアーティスト名をスペースで区切って探せます。入力した語句にそのまま一致する譜面が優先されます。ヘルプにも検索例を追加しました。',
        },
        {
          en: 'Search by sub-artist or chart creator.',
          ja: '譜面検索の対象にサブアーティスト名と譜面制作者名を追加しました。',
        },
        {
          en: 'Synesthesia gives long titles more room on the select screen.',
          ja: 'Synesthesiaの選曲画面で長い曲名が読みやすくなりました。',
        },
        {
          en: 'Play checks your library before looking up a chart in the Registry.',
          ja: '譜面を探すときに、Registryより先にライブラリを確認するようにしました。',
        },
        {
          en: 'Shared Play links now include a preview image.',
          ja: 'Playのリンクにプレビュー画像を追加しました。SNSなどで共有したときに、リンク先がPlayだとわかる画像が表示されます。',
        },
        {
          en: 'If a suspension prevents submission, the result screen explains why and when Play will retry.',
          ja: 'アカウントの利用停止でスコアを送信できなかった場合に、理由と再送についてリザルト画面で案内するようにしました。',
        },
        {
          en: 'Fixed the order of groups on the select screen as more charts loaded. New groups now appear in their sorted position, and the cursor stays on the selected item.',
          ja: '選曲画面で譜面を追加読み込みしたときに、新しいグループが一覧の末尾に並ぶ問題を修正しました。並び順が変わっても選択中の項目にカーソルが残ります。',
        },
      ],
    },
    {
      version: '0.21.7',
      date: '2027-01-02',
      items: [
        {
          en: 'New installations start without a Bemuse server. You can still add one in Options.',
          ja: '初期設定からBemuseの音楽サーバーを外しました。オプションから追加できます。',
        },
      ],
    },
    {
      version: '0.21.6',
      date: '2027-01-02',
      items: [
        {
          en: 'Added MacBeat support. You can load and play .mbm files in Play.',
          ja: 'MacBeatの譜面に対応しました。これまでのBMSと同じように、.mbmファイルを読み込んでプレイできます。',
        },
      ],
    },
    {
      version: '0.21.5',
      date: '2027-01-02',
      items: [
        {
          en: 'Embedded previews adjust the lanes, gauge and chart details to the screen size.',
          ja: '埋め込みプレビューのレイアウトを改善しました。画面サイズに合わせてレーン、ゲージ、譜面情報の配置が変わります。',
        },
        {
          en: 'Aligned notes with the judgment line and widened keyboard lanes in 24 and 48 KEY previews.',
          ja: 'ノートと判定ラインの位置を合わせ、24 KEYと48 KEYのプレビューで鍵盤レーンを広げました。',
        },
        {
          en: 'Embedded playlists group charts by release and sort them by key count, difficulty and level.',
          ja: '埋め込みプレイリストの譜面をリリースごとにまとめ、キー数、難易度、レベルの順に並べました。',
        },
        {
          en: 'Options opens on Language, including in fullscreen.',
          ja: 'オプションの先頭に言語設定を移しました。全画面表示のまま言語を切り替えられます。',
        },
        {
          en: 'Reorganized skin and library settings so you can find reset controls and registered sources more easily.',
          ja: 'スキンとライブラリの設定を整理し、リセットボタンや登録済みの参照先を見つけやすくしました。',
        },
        {
          en: 'A progress bar shows when another page is loading.',
          ja: 'ページの読み込み状況がわかる進捗バーを追加しました。',
        },
      ],
    },
    {
      version: '0.21.4',
      date: '2027-01-02',
      items: [
        {
          en: 'Fixed a single scratch counting twice on digital turntables.',
          ja: 'デジタルターンテーブルで1回のスクラッチが二重に判定される問題を修正しました。',
        },
      ],
    },
    {
      version: '0.21.3',
      date: '2027-01-02',
      items: [
        {
          en: 'Unlisted Registry tracks remain playable after you reload the page.',
          ja: 'Registryの限定公開の楽曲をページの再読み込み後もプレイできるようにしました。',
        },
      ],
    },
    {
      version: '0.21.2',
      date: '2027-01-02',
      items: [
        {
          en: 'Opening a release from the Registry now lists all its charts in Recent.',
          ja: 'Registryから開いたリリースの全譜面が「最近」に並ぶようになりました。',
        },
        {
          en: 'Moved service links and build details from the start screen to Help. Links open in a new tab so you can keep playing.',
          ja: 'サービスへのリンクとビルド情報をスタート画面からヘルプに移しました。プレイを中断せずに別のタブで各サービスを開けます。',
        },
      ],
    },
    {
      version: '0.21.1',
      date: '2027-01-01',
      items: [
        {
          en: 'Fixed tooltips that stayed on screen after a tap.',
          ja: 'タップ後もツールチップが残る問題を修正しました。',
        },
        {
          en: 'Fixed missed clicks when changing numbers or SUDDEN+ on the select screen.',
          ja: '選曲画面で数値やSUDDEN+を変更するときにクリックが反映されない問題を修正しました。',
        },
      ],
    },
    {
      version: '0.21.0',
      date: '2027-01-01',
      items: [
        {
          en: 'Added RULESET to the select screen. You can switch judge rulesets without opening Options.',
          ja: '選曲画面の下部に「RULESET」を追加しました。オプションを開かずに判定ルールを切り替えられます。',
        },
        {
          en: 'The gauge and lane choices now match Options.',
          ja: 'ゲージとレーンの選択肢をオプション画面に合わせました。',
        },
        {
          en: 'Fixed overly wide timing windows on some #DEFEXRANK charts under beatoraja rules.',
          ja: 'beatorajaルールで、#DEFEXRANKを指定した一部の譜面の判定幅が広くなる問題を修正しました。',
        },
        {
          en: 'Clarified when data may reset during the public beta.',
          ja: 'パブリックベータ期間中にデータがリセットされる場合について説明を追加しました。',
        },
      ],
    },
  ],
};
