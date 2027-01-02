[English version](./README.md)

# 設計判断の記録

コードの形を決め、あとから覆すと高くつく判断と、その理由です。これらが目指す構造は[アーキテクチャ](../architecture.ja.md#目指す構造)にあります。

- [スキンの種類は描くだけ](./0001-skin-families-only-draw.ja.md)
- [実行環境に依存しないシーンモデルのパッケージ](./0002-scene-model-package.ja.md)
- [判定ストラテジーを差し込む 1 つのプレイループ](./0003-one-play-loop.ja.md)
- [コース・記録・ランプの規則は @be-music/player-engine に置く](./0004-domain-rules-in-player.ja.md)
- [公開するエントリポイントは設計して決める。1.0 までは破壊的変更を許す](./0005-public-entry-points.ja.md)
- [ホストは画面の切り替えをすべて 1 つのシーンルーターに通す](./0006-scene-router.ja.md)
- [システム音は 1 つの AudioContext を共有し、プレイは自分の AudioContext を持つ](./0007-one-system-audio-context.ja.md)

- [0008: Accounts の独立と OIDC](./0008-accounts-oidc.ja.md)

- [0009: Accounts がプロフィールとアバターを管理する](./0009-accounts-profiles.ja.md)

- [ブラウザの CPU 処理で並列数を制限した Worker プールを共有する](./0010-browser-task-pool.ja.md)

- [音声実装をホストが提供する](./0011-host-provided-audio.ja.md)

- [DOM の画面でも scene session を共有する](./0012-native-skin-screens.ja.md)

- [再利用するプレイヤー UI を Web Components にする](./0013-player-ui-components.ja.md)

- [Native はプレイフィールドを canvas を持つ component で描く](./0014-native-playfield-components.ja.md)

- [シークはプレイループのコマンドにする](./0016-seek-play-loop-command.ja.md)

- [混在する NONSTOP は bmson の IR に元の単位を保持する](./0017-bmson-nonstop.ja.md)

- [0018: リプレイのオプション時系列](./0018-replay-option-timeline.ja.md)

- [0019: オプションの値に参照元を持たせる](./0019-source-qualified-option-values.ja.md)

- [0020: Player UI の要素は headless にし、見た目はテーマとスキンが与える](./0020-headless-player-ui.ja.md)

- [0021: スキンのステージは可変にできる](./0021-fluid-stage.ja.md)

- [0022: bmson の条件付き BGA イベントは決定的な譜面時刻で動かす](./0022-bmson-bga-events.ja.md)

- [0023: generic bmson キーボードは宣言した配置を保持する](./0023-generic-bmson-keyboards.ja.md)

- [0024: BMS の拡張音声効果はホストのテンポ変更より前に準備する](./0024-extended-bms-audio.ja.md)

- [0025: 譜面テキストは engine の時刻と判定エフェクトに従う](./0025-chart-text-playback.ja.md)

- [0026: 譜面の実効表示操作をユーザー設定と分けて記録する](./0026-chart-authored-display-options.ja.md)

- [0027: ノート準備前に HDX LONGMODE を解決する](./0027-hdx-long-note-modes.ja.md)

- [0028: PLAYER ヘッダの実行を明示的な選択にする](./0028-player-header-selection.ja.md)

- [0029: 実行しない bmson フィールドを正規化済みノードに保持する](./0029-opaque-bmson-fields.ja.md)

- [0030: bmson の TOTAL 0 を明示的なプレイ設定で扱う](./0030-bmson-zero-total.ja.md)

- [0031: アシストはオプションの参照元で区分し、結果は判定ルールで決め、ランプは追加専用にする](./0031-assist-record-policy.ja.md)

- [0032: 譜面指定の HIDDEN・CHANGE-HS・CRAZY のサイズ / 揺れを Be-Music の式で実行する](./0032-chart-authored-visual-families.ja.md)

- [0033: 譜面指定の RANDOM と判定系 CRAZY はプレイヤーの設定を置き換え、アシストとしない](./0033-chart-authored-gameplay-options.ja.md)

- [0034: 譜面指定の GAMELEVEL と EXTRA を各 ruleset のゲージに対応させる](./0034-chart-authored-gauge-options.ja.md)

- [0035: 譜面指定の NOTES オプションはエンジンで譜面を変換し、フィンガープリントがゲームプレイオプションを持つ](./0035-chart-authored-notes-options.ja.md)

- [0036: 譜面指定の M-SUDDEN・スキン水準の CRAZY・旧別名をプレイフィールドの水準で実行する](./0036-chart-authored-skin-level-options.ja.md)

- [0037: バックスピンスクラッチの終点を、記録したスクラッチの回転方向で判定する](./0037-scratch-spin-input.ja.md)

- [0038: 各画面は操作ボタンを、スキン系統のキー操作で読む](./0038-control-buttons-follow-skin-family.ja.md)

- [0039: Accounts を Dashboard の Worker で Dashboard のホストに置く](./0039-accounts-in-dashboard.ja.md)

- [0040: スクラッチのホールドを記録した入力ソースで識別する](./0040-replay-input-sources.ja.md)

- [譜面指定の BASE-SPEED を標準速度として扱う](./0041-chart-authored-base-speed.ja.md)

- [0042: ナナシグルーヴ2 の `.n2s` 譜面を PMS として読む](./0042-nanasi-groove-2-charts.ja.md)
- [0043: LRX 譜面を独自の形式として読む](./0043-lrx-charts.ja.md)
- [0044: plugout の規則を独立した ruleset として判定する](./0044-plugout-ruleset.ja.md)
- [0045: 解析用ミックスのラウドネスを Be-Music 自身の測定器で測る](./0045-own-loudness-meter.ja.md)
- [0046: Registry の文書規則を @be-music/registry-schema で共有する](./0046-registry-schema-package.ja.md)
- [0047: Registry の要約は Dashboard のページがブラウザーで読む](./0047-dashboard-reads-registry-summary.ja.md)
- [0048: ユーザーのファイルをサイトのサブドメインから配信する](./0048-user-content-subdomain.ja.md)
- [0049: AUTO は手動プレイのレーンをその場で引き受ける](./0049-auto-takeover-of-a-manual-play.ja.md)
- [0050: ログイン状態をサイト全体の Cookie 1 つで共有する](./0050-shared-sign-in-state.ja.md)
- [0051: Registry が持っているファイルは、所持を証明すればアップロードを省く](./0051-registry-upload-claims.ja.md)
- [0052: リリースの ZIP は目録だけを持ち、読まれるときに組み立てる](./0052-registry-archives-made-on-read.ja.md)
- [0053: 小さな素材の本体を配信用バンドルに保存する](./0053-registry-bundle-slices.ja.md)
- [0054: リプレイの入力が一致しても順位は変えず、記録だけを残す](./0054-replay-reuse.ja.md)
- [0055: Registry と Scoreboard を、方向ごとに 1 本の型付きバインディングでつなぐ](./0055-registry-scoreboard-bindings.ja.md)
- [0056: Registry の一覧を FTS5 の trigram インデックスで検索する](./0056-registry-fts5-trigram-search.ja.md)
- [0057: `.bmd` の音をプレイ前に PCM へレンダリングし、既定の SoundFont を R2 から配信する](./0057-bmd-synthesis.ja.md)
- [0058: 選曲リストの木をスキン系統ごとに組む: Built-in は分類、LR2 と beatoraja は参照実装の木](./0058-select-tree-per-skin-family.ja.md)
- [0059: Registry のカタログの行を、マニフェストのダイジェストではなくリリースと譜面で名付ける](./0059-registry-chart-row-id.ja.md)
- [0060: Built-in の選曲画面では、どのフォルダからでもライブラリ全体を検索する](./0060-built-in-search-whole-library.ja.md)
- [0061: 譜面 1 つを購読し、ライブラリにある理由を問い合わせる](./0061-registry-chart-subscriptions.ja.md)
- [0062: Registry のコースは ID と版で、自作コースとは別に保存する](./0062-registry-course-storage.ja.md)
- [0063: 判定ルールセットはロングノートの種別を変えない](./0063-long-note-kinds.ja.md)
- [0064: お気に入りをライブラリと切り離す](./0064-favorites-not-library-membership.ja.md)
- [0065: 「フォロー」を設けず、「ライブラリに追加」にそろえる](./0065-add-to-library-without-follow.ja.md)
- [0066: 最近の履歴とお気に入りをアカウントごとに分ける](./0066-library-owner.ja.md)
- [0067: 名前を言ってはいけないあのゲームに準拠したルールセットを DX Mode と呼ぶ](./0067-dx-mode-ruleset.ja.md)
- [0068: 譜面をずらさず、譜面より前からプレイを始める](./0068-play-starts-before-its-chart.ja.md)
- [0069: 譜面の `#MIDIFILE` をプレイ前にレンダリングし、譜面の先頭から鳴らす](./0069-midi-file-background-sound.ja.md)
- [0070: 最新の beatoraja のルールで遊び、どの版のルールだったかを記録する](./0070-beatoraja-release-rules.ja.md)
- [0071: ユーザー名の変更回数を制限し、以前のユーザー名の予約に期限を設ける](./0071-handle-changes.ja.md)
- [0072: すべてのバージョンを 0 にし、ほかのバージョンのデータは読み飛ばす](./0072-versions-start-at-zero.ja.md)
- [0073: 譜面の `#VIDEOFILE` は画像の下に、`#MOVIE` はベース画像として再生する](./0073-chart-video-headers.ja.md)
- [0074: Be-Music JSON では、譜面の 1 つの事実を 1 か所だけに置く](./0074-be-music-json-layout.ja.md)
- [0075: 知らないフィールドがあるリプレイは読まない](./0075-replay-unknown-fields.ja.md)
- [0076: リプレイでは、プレイの 1 つの事実を 1 か所だけに置く](./0076-replay-one-place.ja.md)
- [0077: フィンガープリントで、bmson の判定ランクを区別する](./0077-bmson-judge-rank-in-fingerprints.ja.md)
- [0078: リプレイを、プレイと同じ判定で判定する](./0078-one-judge-for-plays-and-replays.ja.md)
- [0079: 許可する利用方法を、リビジョンを変えずに変更できるようにする](./0079-uses-change-within-a-revision.ja.md)
- [0080: 通知は各サービスに保存し、オフにできるのは Push だけにする](./0080-notifications-per-service.ja.md)
- [0081: 転送では ID を変えずに持ち主を移し、転送先が承認したときだけ完了する](./0081-transfers-move-ownership.ja.md)
- [0082: リンクプレビューの画像は Worker で描画する](./0082-link-preview-cards.ja.md)
