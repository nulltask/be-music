[English version](./README.md)

# 仕様書

`be-music` の譜面形式、プレイヤー、スキン、サービスの仕様です。

- [アーキテクチャ: 譜面のレイヤー、エンジン、パッケージのレイヤー](architecture.ja.md)
- [設計判断の記録](adr/README.ja.md)
- [BMS 実装仕様](bms-spec.ja.md)
- [bmson 実装仕様](bmson-spec.ja.md)
- [LRX 実装仕様](./lrx-spec.ja.md)
- [n2s 実装仕様](./n2s-spec.ja.md)
- [n2x 実装仕様](./n2x-spec.ja.md)
- [BMS / bmson 互換性ノート（de jure と de facto）](format-compat.ja.md)
- [Be-Music 特有の解釈と挙動](be-music-behaviour.ja.md)
- [Bemuse 実装仕様](bemuse-spec.ja.md)
- [Player 実装仕様](player-spec.ja.md)
- [Terminal player 実装メモ](player-tui.ja.md)
- [Browser player 実装メモ](player-browser.ja.md)
- [シーンモデル（`@be-music/player-scene-model`）](scene-model.ja.md)
- [リプレイ（プレイ履歴）仕様](replay.ja.md)
- [プレイオプション](./play-options.ja.md)
- [音量の正規化](./loudness-normalization.ja.md)
- [コースと段位認定](course.ja.md)
- [ブラウザー検証](player-browser.ja.md#ブラウザー検証)
- [Be-Music Fingerprint 仕様](fingerprint-spec.ja.md)
- [Scoreboard 仕様](scoreboard.ja.md)
- [バージョンとマイグレーション](versioning.ja.md)
- [サービスと環境](services.ja.md)
- [Be-Music Registry 実装仕様（草案）](./registry-spec.ja.md)
- [Registry の運用](./registry-operations.ja.md)
- [Play と Registry の受け入れ確認](./play-registry-acceptance.ja.md)
- [LR2 skin 実装メモ](lr2-skin.ja.md)
- [beatoraja skin 実装メモ](beatoraja-skin.ja.md)
- [Be-Music Skin の作り方](be-music-skin.ja.md)
- [BMS/bmson 中間表現 (`@be-music/chart-source`) 実装仕様](json-spec.ja.md)
- [共有ユーティリティ](./shared-utils.ja.md)
- [再利用可能な Player UI・React / Vue 連携](../packages/player-ui/README.ja.md)
- [用語集](glossary.ja.md)
- [コードの語彙](./code-vocabulary.ja.md)
- [調査メモ](./research/)

補足:

- 公式仕様そのものではなく、**このリポジトリの実装がどう解釈するか**を優先して記述しています。
- 公式仕様と齟齬が出る場合は、まず実装方針を決めてからこのドキュメントを更新してください。
- これらの文書は現在の実装に集中させます。後から変えにくい判断は[設計判断の記録](adr/README.ja.md)に書き、ほかの経緯は pull request、commit message、changelog に残してください。
- `@be-music/chart-source` は pure IR（Source レイヤー）、`@be-music/chart-model` は beat 解決やイベント順序などの譜面意味論を担当します。プレイヤー側のすべてのパッケージが読む Resolved レイヤーへ変える唯一の関数 `resolveChart` も `@be-music/chart-model` にあります（[アーキテクチャ](architecture.ja.md) を参照）。
- `@be-music/player-engine` は共有の規則と engine の package です。terminal 固有の挙動は `@be-music/player-terminal` と [Terminal player 実装メモ](player-tui.ja.md)、browser 固有の挙動は `@be-music/player-browser` と [Browser player 実装メモ](player-browser.ja.md) に置きます。
- `@be-music/player-scene-model` は、スキンの種類によらず各画面が何を見せ、どう振る舞うかを持ちます（[シーンモデル](scene-model.ja.md)）。`@be-music/player-browser` ではシーンセッションがそれを動かし、ファミリービューが描きます。
- `@be-music/skin-lr2` と `@be-music/skin-beatoraja` は skin parsing を renderer 非依存に保ちます。browser PixiJS rendering は `@be-music/player-browser` 側に記述します。

- [ブラウザープレイヤーの性能と計測](./player-performance.ja.md)
- [ネイティブの遅延計測](./latency-native.ja.md)
