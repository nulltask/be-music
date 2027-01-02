import manifest from '../package.json' with { type: 'json' };

// Newest first. Dates follow the production merges in Japan.
export const release = {
  version: manifest.version,
  initial: '0.2.0',
  changes: [
    {
      version: '0.10.0',
      date: '2027-01-03',
      items: [
        {
          en: 'Added multi-word search to public lists and Studio. Results include all your search terms in any order.',
          ja: '公開一覧とStudioで複数のキーワードによる検索に対応しました。スペースで区切った語をすべて含む作品を、語順にかかわらず探せます。',
        },
        {
          en: 'Track searches also match chart subtitles and publisher handles or display names.',
          ja: '楽曲検索の対象に譜面のサブタイトルと公開者のハンドル、表示名を追加しました。',
        },
        {
          en: 'Shared links now show page-specific previews with artwork or avatars where available.',
          ja: '共有リンクにページごとのプレビュー画像を追加しました。SNSなどで作品画像やアバターを確認できます。',
        },
      ],
    },
    {
      version: '0.9.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Added a package action to Manage tracks. You can put all selected tracks in the same package at once.',
          ja: '楽曲管理に「パッケージに追加」ボタンを設けました。一覧で選んだ楽曲をまとめて同じパッケージに入れられます。',
        },
        {
          en: 'Bulk edits now include every selected track on the page.',
          ja: '一括編集がページ内で選択した全曲に反映されるよう修正しました。',
        },
        {
          en: 'The selection bar groups visibility, package and transfer actions and lets you clear the selection.',
          ja: '選択中の操作バーに公開範囲、パッケージ、譲渡のボタンを並べ、選択解除もできるようにしました。',
        },
        {
          en: 'Creator profiles stay in view on wide screens while you browse their works.',
          ja: '横幅の広い画面で、作品一覧をスクロールしても作者のプロフィールが見えるようにしました。',
        },
        {
          en: 'Profiles show logos for supported social links.',
          ja: 'プロフィールに掲載したSNSなどのリンクを各サービスのロゴに変更しました。',
        },
        {
          en: 'View MD5, SHA-256 and the chart fingerprint together in file details and scan reports.',
          ja: 'ファイル詳細とスキャン結果にMD5、SHA-256、譜面のフィンガープリントをまとめて表示するようにしました。',
        },
        {
          en: 'Studio hides works taken down by moderators.',
          ja: 'モデレーターが公開を停止した作品をStudioの一覧から除外しました。',
        },
      ],
    },
    {
      version: '0.8.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Sort tracks by the last change to their files, newest or oldest first.',
          ja: '楽曲ファイルの更新日時による並べ替えを追加しました。登録日にかかわらず、新しい順と古い順を選べます。',
        },
      ],
    },
    {
      version: '0.7.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Register MacBeat (.mbm) charts and use them in courses and difficulty tables.',
          ja: 'MacBeat（.mbm）譜面の登録に対応しました。登録した譜面はコースや難易度表にも追加できます。',
        },
        {
          en: 'Publish charts with missing sounds after reviewing the file check.',
          ja: '音声ファイルが不足した譜面も公開できるようになりました。ファイルの確認結果を見て、公開するかどうかを選べます。',
        },
        {
          en: 'Unused sound definitions no longer trigger missing file warnings.',
          ja: '譜面で使わない音声定義がファイル不足として報告される問題を修正しました。',
        },
        {
          en: 'Fixed missing sounds and images used only in #RANDOM or #SWITCH branches.',
          ja: '#RANDOMや#SWITCHの分岐内だけで使う音声や画像が配信から漏れる問題を修正しました。',
        },
        {
          en: 'Uploads skip unused media and Windows metadata. README files and preview audio are kept.',
          ja: '未使用のメディアとWindowsの管理ファイルをアップロード対象から外しました。READMEとプレビュー音声は残ります。',
        },
        {
          en: 'Register chart files up to 32 MiB. Files over 8 MiB are unavailable on Bemuse Server.',
          ja: '8 MiBを超える譜面ファイルの登録に対応しました。上限は32 MiBで、8 MiBを超える譜面はBemuse Serverでの配信対象外です。',
        },
        {
          en: 'Transfer tracks and packages to another artist or team. Existing track links still work.',
          ja: '楽曲やパッケージの譲渡機能を追加しました。別のアーティストやチームに譲渡した後も、元の楽曲リンクを使えます。',
        },
        {
          en: 'Accept or decline multiple transfers at once in Studio.',
          ja: 'Studioに譲渡依頼の一括処理を追加しました。複数の依頼を選んでまとめて承認、辞退できます。',
        },
        {
          en: 'Invite people to a team before they sign up. You can revoke unused invitation links.',
          ja: 'チームへの招待リンクを追加しました。アカウント作成前の人にも送ることができ、未使用の招待は取り消せます。',
        },
        {
          en: 'Click anywhere on a track row to change the selection while selecting tracks.',
          ja: '楽曲を選択中は行のどこをクリックしても選択を切り替えられるようになりました。',
        },
        {
          en: 'Scroll through older notifications under the bell. The notifications page now contains push settings.',
          ja: 'ベルの通知一覧で過去の通知も読めるようになりました。プッシュ通知の設定は通知ページにまとめました。',
        },
        {
          en: 'Moderators can review drafts and private works in Studio with read-only access.',
          ja: 'モデレーターにStudioの閲覧権限を追加しました。下書きや非公開作品も確認できますが、編集はできません。',
        },
        {
          en: 'The home page loads faster. Published totals may take a few minutes to update.',
          ja: 'トップページの表示を高速化しました。公開件数の反映には数分かかる場合があります。',
        },
        {
          en: 'Fixed a push notification that could repeat items you had already read when a new update arrived before delivery.',
          ja: 'プッシュ通知の送信前に読んだ内容が、その後の新着通知に含まれて再び届く問題を修正しました。',
        },
        {
          en: 'Fixed the track count in registration notifications. Multiple revisions of the same track now count as one track.',
          ja: '登録結果の通知で、同じ楽曲の複数のリビジョンを別々の楽曲として数えていた問題を修正しました。',
        },
      ],
    },
    {
      version: '0.6.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Download eligible tracks in a package as one ZIP. Choose original or compact files and resume interrupted downloads.',
          ja: 'パッケージの一括ダウンロードに対応しました。対象の楽曲をオリジナル版か軽量版のZIPで取得でき、中断しても再開できます。',
        },
        {
          en: 'The bell shows registration results, team invitations and moderation decisions for 90 days.',
          ja: 'ヘッダーに通知ベルを追加しました。楽曲の登録結果、チームへの招待、モデレーターの判断を90日間確認できます。',
        },
        {
          en: 'Added Web Push. Enabling it in your browser also saves the notification types you selected.',
          ja: 'ブラウザーのプッシュ通知に対応しました。有効にすると、その時点で選んだ通知の種類も保存されます。',
        },
        {
          en: 'Track updates inherit the current visibility and public package permissions.',
          ja: '楽曲の更新時に、現在の公開範囲と公開パッケージへの追加許可を引き継ぐようにしました。',
        },
        {
          en: 'Moderators now review rights reports before deciding whether to pause distribution.',
          ja: '権利侵害の報告による自動配信停止を廃止しました。報告内容を確認したモデレーターが配信停止の要否を判断する仕組みに変わりました。',
        },
        {
          en: 'A progress bar shows page loads, searches and form submissions.',
          ja: 'ページの読み込み、検索、フォーム送信の進み具合がわかるバーを追加しました。',
        },
        {
          en: 'On phones, dialog buttons stay visible while you scroll.',
          ja: 'スマートフォンでダイアログをスクロールしても操作ボタンが見えるようにしました。',
        },
      ],
    },
    {
      version: '0.5.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Moderators can now adjust daily registration limits for individual users.',
          ja: '利用者ごとの登録上限を設定できるようにしました。モデレーターが1日あたりの上限を変更したり、解除したりできます。',
        },
      ],
    },
    {
      version: '0.4.0',
      date: '2027-01-02',
      items: [
        {
          en: 'Change visibility for several tracks at once.',
          ja: '楽曲の公開範囲を一括で変更できるようにしました。管理画面で複数の楽曲を選んで同じ公開範囲を指定できます。',
        },
        {
          en: 'Added search to Manage tracks. Filter the list by title, artist or genre.',
          ja: '楽曲の管理画面に検索機能を追加しました。タイトル、アーティスト、ジャンルで絞り込めます。',
        },
        {
          en: 'Open the author guide and upload terms from the footer.',
          ja: 'フッタに作者向けガイドとアップロードの利用規約へのリンクを追加しました。',
        },
        {
          en: 'Fixed macOS metadata files appearing as separate tracks.',
          ja: 'macOSの管理ファイルが別の楽曲として登録される問題を修正しました。',
        },
      ],
    },
    {
      version: '0.3.0',
      date: '2027-01-01',
      items: [
        {
          en: 'Added bulk ZIP registration. Select a folder or several ZIP files to register each archive as a separate track.',
          ja: '複数のZIPの一括登録に対応しました。フォルダーや複数のZIPを選ぶと、ZIPごとに別の楽曲として登録できます。',
        },
        {
          en: 'Damaged ZIP files and those without charts no longer block other uploads.',
          ja: '壊れたZIPや譜面を含まないZIPが混ざっていても、ほかの楽曲の登録を続けられるようにしました。',
        },
        {
          en: 'Expanded the guide to cover add-on charts, packages, teams and taking down tracks.',
          ja: 'ガイドに差分譜面の投稿、パッケージやチームの作成、楽曲の公開停止についての説明を追加しました。',
        },
        {
          en: 'Fixed tooltips that stayed on screen after a tap.',
          ja: 'タップ後もツールチップが残る問題を修正しました。',
        },
      ],
    },
    {
      version: '0.2.1',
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
