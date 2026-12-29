[English version](./json-spec.md)

# BMS/bmson 中間表現 (`@be-music/chart-source`) 実装仕様

この文書は、`@be-music/chart-source` が提供する BMS/bmson 中間表現の正規仕様です。
`@be-music/chart-source` は Be-Music の内部処理専用フォーマットであり、配布や再利用を目的とした外部交換フォーマットではありません。
`format` に入るバージョンは `0.0.0` で、番号を変えずに形が変わることがあります。パーサーは、ほかのバージョンのファイルを読み込みません（[バージョンとマイグレーション](./versioning.ja.md#3-プレイと譜面)）。

## 目的

- BMS / bmson の差分を吸収して、内部処理を単一形式で扱う
- 再文字列化時にイベント時刻を安定再現する

## パッケージ境界

- `@be-music/chart-source` は純粋な IR パッケージです
- `@be-music/chart-source` が提供するのは、型、正規化済みのデータ構造、clone / 初期化 / 基本的な整形 helper に限られます
- beat 変換、イベント順序、ロングノート解決、sample trigger 判定などの譜面意味論は `@be-music/chart-model` が担当します。譜面の [Be-Music Fingerprint](fingerprint-spec.ja.md) も `@be-music/chart-model` が求めます（`computeChartFingerprint` / `computePlayFingerprint`）
- round-trip のための source-level 情報は IR の一部として保持しますが、正規化済みの譜面意味論とは `preservation` レイヤーで分離します

## 設計原則

- IR は `parse` した入力を `stringify` したときに、元の譜面が持っていた構造をできる限り変えずに再現することを原則とします
- ここでいう構造には、重複定義の順序、制御構文、オブジェクト行の分割単位、bmson の小節線情報など、再文字列化結果に影響する要素を含みます
- 空行、コメント、空白、改行コード、文字コードなど、IR が明示的に保持しない表層情報はこの原則の対象外です
- IR を編集した結果、保持していた構造情報と正規化済みの `events` / `measures` / 拡張情報が一致しなくなった場合、chart-writer は整合性を優先して再生成を行います

## バージョン

`format` に入るバージョンには、[セマンティックバージョニング](https://semver.org/lang/ja/)を使います。セマンティックバージョニングは `1.0.0` より前の互換性を約束しません。そのため、形式を安定版と宣言するまでは `0.0.0` のままにし、パーサーはほかのバージョンをすべてエラーにします。

`1.0.0` 以降は、その変更を知らない古いパーサーへの影響に応じて番号を上げます。

| 番号  | 上げるとき                                                                                                                           | 古いパーサーの動作                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| MAJOR | 古いパーサーが読み込みに失敗するか、別の譜面として再生するとき。キーの改名や削除、値の意味の変更、新しい制御構文やイベント種別の追加 | 両方のバージョンを示すエラーにする |
| MINOR | 古いパーサーが追加分を読み飛ばしても、同じ譜面を再生できるとき。省略可能なフィールドの追加                                           | 追加分を除いて読み込み、警告する   |
| PATCH | 文書の内容が変わらないとき。この仕様書の訂正                                                                                         | そのまま読み込む                   |

追加だけの変更でも、MAJOR を上げる場合があります。パーサーは知らない制御構文を無視するため、新しい制御構文を使った譜面では別のノーツを再生してしまいます。

新しい MINOR の文書に、古いツールで上書き保存してはいけません。そのバージョンで増えたフィールドが消えるためです。

現在のパーサーは `format` の文字列全体を比べています。番号ごとの比較、警告、新しい文書への上書き保存の拒否は、`1.0.0` を宣言する PR で実装します。リリース済みのパーサーには後から追加できないためです。MAJOR が古い文書は、新しいパーサーが解析するときに変換します（[バージョンとマイグレーション](./versioning.ja.md#3-プレイと譜面)）。

## スロット固有ゲイン

`resources.wavGain` は WAV スロット ID から有限・非負の線形ゲインへの任意のマップです。省略したスロットは 1 とします。Be-Music JSON の情報であり、BMS や bmson のフィールドではありません。譜面が指定した WAVCMD を丸めずに合成ゲインを保持します。NONSTOP は各ステージの有効な VOLWAV と既存のスロット固有ゲインを掛けて格納し、合成先の全体 VOLWAV は設定しません。clone と JSON パースはマップを独立にコピーし、base-62 の大文字・小文字を保持します。

## スロットごとの元形式

`resources.wavSourceFormat` と `resources.bmpSourceFormat` は、WAV / BMP スロット ID から、`sourceFormat` と異なる規則に従うときのその形式（`bms` または `bmson`）への任意のマップです。省略したスロットは `sourceFormat` に従います。Be-Music JSON の情報です。bmson として結合した NONSTOP の譜面は BMS ステージのスロットを `bms` として持ち、そのキーサウンドは単音のまま（`usesMonophonicWAVPlayback(json, key)`）、そのレイヤー画像は黒を透過したままになります（`keysOutBGALayerBlack(json, key)`）。clone はマップを独立にコピーします。

`resources.wavSynthesis` は、WAV スロット ID から、そのスロットが鳴らすシンセサイザー音（`WAVSlotSynthesis`）への任意のマップです。KaleidBeat の音の定義 `definition`、レンダリングに使う `bpm`、ゲートの長さ `gateMs`（ゲートのない音では省略）、鳴らすボイス `voice`、`soundFont`（既定のフォントでは省略）、ステージの再生速度 `rate`（1 のときは省略）を持ちます。結合後の譜面は 1 つのテンポで進み、ステージごとにフォントが違うこともあるため、NONSTOP の譜面は BMD のステージのスロットにこれを持たせます。`.bmd` の譜面には必要ありません。音は `#WAVxx` の定義と譜面自身の時間軸から決まります。ネイティブ形式への出力では、このマップを書き出しません。

`collectBmsWAVVolumeMultipliers` は WAVCMD の百分率音量、EXWAV の減衰、スロット固有ゲインを掛け合わせます。合成先の全体 VOLWAV と動的バス音量はバックエンドで別に適用します。browser・Node・オフラインはこの計算を共用します。影響は音声だけで、時刻・判定・フィンガープリントは変えません。

BMS 出力は、合成ゲインを正確に再現できる場合だけ、末尾の整数 WAVCMD 音量へ変換します。丸めは行わず、BMS 制御構文は先に解決する必要があります。bmson には対応するチャンネル別ゲインのフィールドがないため、1 以外のスロット固有ゲインは出力できません。保存検証を省略してもこれらの検査を行います。表現できないゲインは Be-Music JSON で保持してください。1 のみのマップはネイティブ出力を変えません。

## 識別子とキーの命名

コードの識別子とBe-Music独自JSONのキーに含まれる略語は大文字にし、lowerCamelCaseの先頭は小文字を保ちます。例は `BeMusicJSON`、`backBMP`、`initBPM`、`poorBGA`、`bpm` です。略語が連続する場合は最後だけ大文字にし、それ以前はUpperCamelCase相当にします（`BmsJSON`、`inferBmsLNTypeWhenMissing`）。`Id` / `Ids` と `bmson` / `Bmson` は慣例表記を維持します。外部のBMS・bmson仕様、DBスキーマ、外部ツール・APIの契約キーは要求される表記を維持します。

保護対象の固有名詞は分解せず、連続略語ルールより公式表記を優先します。例は `LR2BGAElement`、`LR2JSON`、`FFmpegAPI`、`WebGLAPI` です。対象は [Naming Rules](../AGENTS.md#naming-rules) に列挙しています。lowerCamelCaseの先頭では慣例の先頭表記（`ffmpegQueue`、`lr2Skin`、`webGLContext`、`libavFactory`）を使い、`sRGB` は固有の小文字接頭辞を保ちます（`sRGBChannelToLinear`）。公式でも使われる `Pixi` などの略称は展開不要です。通常の形式略語である `BMS` と `JSON` には、引き続き連続略語ルールを適用します（`BmsJSON`）。

## ルート構造

ルートオブジェクトとその部分です（フィールドの型は `packages/chart-source/src/index.ts` にあります）。

```mermaid
classDiagram
  direction LR
  class BeMusicJSON {
    format
    sourceFormat
  }
  class BeMusicMetadata {
    title
    bpm
    rank
    total
    extras
  }
  class BMSResources {
    wav
    bmp
    bpm
    stop
    text
  }
  class BeMusicMeasure {
    index
    length
  }
  class BeMusicEvent {
    measure
    channel
    position
    value
    bmson?
  }
  class BMSExtensions {
    controlFlow
    …
  }
  class BmsonExtensions {
    version?
    info
    bga
  }
  class BMSPreservation {
    sourceLines
    objectLines
  }
  class BmsonPreservation {
    lines
    bpmEvents
    stopEvents
    soundChannels
  }
  BeMusicJSON *-- BeMusicMetadata : metadata
  BeMusicJSON *-- BMSResources : resources
  BeMusicJSON *-- "*" BeMusicMeasure : measures
  BeMusicJSON *-- "*" BeMusicEvent : events
  BeMusicJSON *-- BMSExtensions : bms
  BeMusicJSON *-- BmsonExtensions : bmson
  BeMusicJSON *-- BeMusicPreservation : preservation
  BeMusicPreservation *-- BMSPreservation : bms
  BeMusicPreservation *-- BmsonPreservation : bmson
```

全体の例です。

```json
{
  "format": "be-music-json/0.0.0",
  "sourceFormat": "bms | bmson | lrx | json",
  "metadata": {
    "title": "Example",
    "bpm": 130,
    "backBMP": "back.png",
    "banner": "banner.png",
    "extras": {}
  },
  "resources": {},
  "measures": [],
  "events": [],
  "bms": {
    "lnType": 1,
    "lnMode": 1,
    "lnObjs": ["AA", "ZZ"],
    "defExRank": 120,
    "exRank": {
      "01": "120,90,60,30"
    },
    "argb": {
      "0A": "FF000000"
    },
    "player": 1,
    "pathWAV": "sounds/",
    "base": 62,
    "baseBPM": 155,
    "stp": ["001.240"],
    "option": "HIGH-SPEED",
    "changeOption": {
      "01": "MIRROR"
    },
    "songText": {
      "01": "\"Old title\""
    },
    "wavCmd": "legacy",
    "wavCmds": ["01 01 64"],
    "exWAV": {
      "01": "sample_ex.wav"
    },
    "exBMP": {
      "01": "image_ex.bmp"
    },
    "bga": {
      "01": "01"
    },
    "scroll": {
      "01": 0.5
    },
    "poorBGA": "01",
    "swBGA": {
      "01": "02"
    },
    "videoFile": "movie.mp4",
    "videoFPS": 30,
    "videoDelay": 10,
    "videoColors": 16,
    "movie": "opening.avi",
    "charFile": "dancer.chp",
    "midiFile": "song.mid",
    "materials": "materials.def",
    "divideProp": "lane=2",
    "charset": "Shift_JIS",
    "controlFlow": [
      {
        "kind": "directive",
        "command": "RANDOM",
        "value": "2"
      },
      {
        "kind": "object",
        "measure": 0,
        "channel": "11",
        "events": [
          {
            "measure": 0,
            "channel": "11",
            "position": [0, 1],
            "value": "01",
            "bmson": {
              "l": 120,
              "c": true,
              "damage": 50
            }
          }
        ]
      }
    ]
  },
  "bmson": {
    "version": "string?",
    "info": {
      "resolution": 240,
      "chartName": "HYPER",
      "modeHint": "beat-7k",
      "judgeRank": 100,
      "total": 100,
      "backImage": "back.png",
      "bannerImage": "banner.png",
      "previewMusic": "preview.ogg"
    },
    "barlinesSuppressed": false,
    "bga": {
      "header": [
        {
          "id": 1,
          "name": "base.png"
        }
      ],
      "events": [
        {
          "y": 0,
          "id": 1
        }
      ],
      "layerEvents": [],
      "poorEvents": []
    }
  },
  "preservation": {
    "bms": {
      "sourceLines": [
        {
          "kind": "header",
          "command": "TITLE",
          "value": "Example"
        },
        {
          "kind": "object",
          "measure": 1,
          "channel": "13",
          "events": [
            {
              "measure": 1,
              "channel": "13",
              "position": [1, 4],
              "value": "22"
            }
          ]
        }
      ],
      "objectLines": [
        {
          "measure": 1,
          "channel": "13",
          "events": [
            {
              "measure": 1,
              "channel": "13",
              "position": [1, 4],
              "value": "22"
            }
          ]
        }
      ]
    },
    "bmson": {
      "lines": [0, 960, 1920],
      "bpmEvents": [{ "y": 0, "bpm": 120 }],
      "stopEvents": [{ "y": 480, "duration": 96 }],
      "soundChannels": [
        {
          "name": "lead.wav",
          "notes": [{ "x": 1, "y": 0, "l": 120, "c": true }]
        }
      ]
    }
  }
}
```

`metadata` は、format に依存しない normalized metadata 領域です。

- `titleImage`: bmson の `info.title_image`。読み込み画像とは別の、演奏前のタイトル画像
- `stageFile`: BMS `#STAGEFILE`。bmson では `info.eyecatch_image` が存在する場合にここへ mirror します
- `backBMP`: BMS `#BACKBMP`。bmson では `info.back_image` が存在する場合にここへ mirror します
- `banner`: BMS `#BANNER`。bmson では `info.banner_image` が存在する場合にここへ mirror します
- `playLevel`: BMS `#PLAYLEVEL` または bmson `info.level`。number または string を保持できます
- `rank`: BMS `#RANK`（`0`〜`4` のランク番号）または bmson `info.judge_rank`（`100` = NORMAL の百分率）。単位が異なるため、chart-writer は bmson 出力時に換算します
- `total`: BMS `#TOTAL` または bmson `info.total`
- `difficulty`: BMS `#DIFFICULTY`
- `bpm`: BMS `#BPM` または bmson `info.init_bpm`。BMS は `130` を既定値にしますが、bmson は正の `init_bpm` を必須にします
- `extras`: normalized field を持たない format 固有 metadata

`bms` は BMS 固有の追加情報を保持する拡張領域です。

- `preview`: `#PREVIEW` の値
- `lnType`: `#LNTYPE` の値
- `lnMode`: `#LNMODE` の値（`1` = LN、`2` = CN、`3` = HCN、`4` = KaleidBeat の HLN）。正の値だけを保持
- `lnObjs`: `#LNOBJ` 宣言を宣言順で保持した配列。再生では選択された分岐を解決した後、最後の ID だけを終端として使う。
- `bmd`、`cnObjs`、`hcnObjs`、`hlnObjs` と以下のフィールド: KaleidBeat だけが定義する命令。譜面が使っていないものは省略。`bmd` は、`.bmd` の方言で読んだ譜面で `true`。`cnObjs`、`hcnObjs`、`hlnObjs` は `#CNOBJ`、`#HCNOBJ`、`#HLNOBJ` の ID を宣言順に保持する。有効なのはそれぞれの最後の ID。`loadingFile`、`readyFile`、`decideFile`、`playStopFile`、`resultFile`、`resultClearFile`、`resultFailFile`、`resultFirstFile`、`songSoundMode`、`bgaOverflow`、`displayBPM`、`targetHash`、`soundFont` は、同名のヘッダーの値を保持する。`keyMode` は `#4K` / `#6K` / `#8K` に対応する `4`、`6`、`8` のいずれか。[KaleidBeat の拡張](./research/kaleidbeat-extensions.ja.md)を参照。
- `volWAV`: `#VOLWAV` の値
- `defExRank`: `#DEFEXRANK` の値
- `exRank`: `#EXRANKxx` のマップ
- `argb`: `#ARGBxx` のマップ
- `player`: `#PLAYER` の値
- `pathWAV`: `#PATH_WAV` の値
- `base`: 譜面が `#BASE 62` を宣言している場合、`.bmd` の譜面、1 つの表に 1,295 を超えるキーが要る bmson / LRX の譜面では `62`。それ以外は省略し、省略時は `36`
- `baseBPM`: `#BASEBPM` の値
- `stp`: `#STP` の値配列
- `option`: legacy 互換の最後の無条件 `#OPTION` 値。分岐解決後は最後に有効な宣言
- `options`: `#OPTION` の値全体を宣言順で保持する省略可能な配列。空白を含むベンダー引数も分割しません。存在する場合はこちらが宣言を管理し、空配列は legacy 値を消去します
- `optionHeadersInControlFlow`: 無条件の行も含め、すべての `#OPTION` をファイル順の `controlFlow` に保持するときだけ `true`。分岐解決は有効なプログラムから `options` を一度だけ再構築し、この印を削除します
- `changeOption`: `#CHANGEOPTIONxx` のマップ
- `songText`: pomu の `#SONGxx`（`#TEXTxx` の旧名）のマップ。譜面テキストは `resources.text` に定義がない番号に限ってこれを読み、BMS の書き出しは `#SONGxx` のまま出力します。
- `wavCmd`: legacy compatibility のために保持する最初の `#WAVCMD` 値
- `wavCmds`: すべての `#WAVCMD` 行の directive 後テキスト。宣言順で保持します
- `exWAV`: `#EXWAVxx` のマップ
- `exBMP`: `#EXBMPxx` のマップ
- `bga`: `#BGAxx` のマップ
- `scroll`: `#SCROLLxx` のマップ
- `speed`: `#SPEEDxx` のマップ
- `poorBGA`: `#POORBGA` の値
- `swBGA`: `#SWBGAxx` のマップ
- `videoFile`: `#VIDEOFILE` の値。BGA 画像の下で繰り返す動画（[ADR 0073](./adr/0073-chart-video-headers.ja.md)）
- `videoFPS`: `#VIDEOf/s` の値。`videoFile` を 1 秒間に再生するフレーム数
- `videoDelay`: `#VIDEODLY` の値。`videoFile` の再生を始めるフレーム
- `videoColors`: `#VIDEOCOLORS` の値。`videoFile` の色深度（ビット数）
- `movie`: `#MOVIE` の値。静止画のベース画像の代わりに 1 回だけ再生する動画
- `charFile`: `#CHARFILE` の値。譜面の POMYU キャラクター（`.chp`）
- `midiFile`: `#MIDIFILE` の値。プレイヤーが BGM として合成する MIDI ファイル（[ADR 0069](./adr/0069-midi-file-background-sound.ja.md)）
- `materials`: `#MATERIALS` の値
- `divideProp`: `#DIVIDEPROP` の値
- `charset`: `#CHARSET` の値
- `controlFlow`: 制御構文 (`#RANDOM`/`#IF`/`#SWITCH` 系) と、その内側のヘッダ/オブジェクト行（上記の印がある場合は無条件の OPTION 宣言も含む）
- `controlFlow.kind = "object"` は通常イベントと同じ `events` 形式（必要に応じて `measureLength`）で保持
- イベントの `bmsLineOrder`（ここと `events` の両方）: 任意。BMS ファイルでの行の順序。制御構文の内外を問わず、同じ小節とチャンネルの行が複数あるときに、ノート（`1x` / `2x`）、地雷（`Dx` / `Ex`）、BPM、STOP、SCROLL、SPEED のオブジェクトに付く。同じ位置では最も大きいもの（地雷では最も小さいもの）が勝つので、制御構文の外の後の行は分岐のオブジェクトを置き換える。これを持たないオブジェクトは、ほかより前にあるものとして扱う
- 小節長の `bmsLineOrder`: 任意。`measures` の要素、`measureLength` を持つ `controlFlow` のオブジェクト、ブロックの `measureLengths` の要素に付く。1 つの小節の長さを複数の行（`02`）が決め、そのうちの行が制御構文の中にあるときに付く。最も大きいものが勝ち、これを持たないものどうしでは最後に適用したものが勝つ
- `conditionalBlocks`: 省略可。KaleidBeat の `#CONDITIONAL` の全分岐を残して解決した譜面（`resolveBMSControlFlowWithDraws(json, draws, { conditionalBranches: true })`）は、ブロックをここへ並べます。位置の順に並べ、同じ位置のブロックはファイルの順にします。`measure`（ブロックを評価する位置。小数部は小節内の位置）と `branches`（`{ "when": "MISS>=100" }` か `{ "default": true }`）を持ちます。入れ子のブロックは、自分が入っている分岐を `parent`（`{ block, branch }`）に持ち、親のブロックより後に並びます。`measureLengths`（`{ branch, index, length }`）は、分岐が決める小節長の一覧です。分岐のオブジェクトには、この一覧を指す `conditional: { block, branch }` が付きます。
- `conditionalReversals`: 省略可。解決済みの譜面が分岐によって到達しうる LR2 の逆走です。各経路は `blocks`（`{ branch, defaultBranch, timeUs }`）と `reversalTimeUs`（逆走しなければ `null`）を持ちます。[フィンガープリントの仕様](./fingerprint-spec.ja.md#1-2-種類の-fingerprint)を参照してください。
- `channel26Role`: 省略可。KaleidBeat 1.0.4 互換設定がチャンネル 26 を 2P 側のスクラッチとするとき `"scratch"`、BMS 形式でない譜面（bmson に結合した NONSTOP コース）で 26 がフットペダルのとき `"pedal"` です。ないときは、BMS 譜面のレーンから 26 がフットペダルかどうかを決めます。
- `controlFlow.kind = "header"` は、ファイルの後のほうに同じ非反復ヘッダのトップレベル行があるとき `overriddenByLaterHeader: true` を持つ。ヘッダ行はファイル順に適用するため、制御構文の解決ではこれを適用しない
- パーサは制御構文をこの配列へ保持し、分岐の実行は再生/レンダリング時に行います
- `scroll` の値は有限数を許可し、`0` および負値も保持対象です

### BMS object ID base

BMS の既定 object ID は base-36 (`0-9A-Z`) で、ASCII 小文字は大文字へ正規化します。
`bms.base` が `62` の場合は、beatoraja 互換の base-62 (`0-9A-Za-z`) として扱い、大文字小文字を保持します。

これは IR に保存される次の 2 文字 indexed ID 全体に影響します。

- `resources.wav`, `resources.bmp`, `resources.bpm`, `resources.stop`, `resources.text` などの resource map
- `bms.exRank`, `bms.argb`, `bms.exWAV`, `bms.exBMP`, `bms.bga`, `bms.scroll`, `bms.speed`, `bms.swBGA` などの BMS extension map
- `preservation.bms.sourceLines` や `bms.controlFlow` に保持される event を含む BMS object event の `value`
- `bms.lnObjs`

ID を消費する code は手動で upper-case せず、`resolveBMSBase(json)` の結果を ID normalization helper に渡してください。
これにより、base-62 譜面では `0a` と `0A` を区別し、通常譜面では従来の base-36 挙動を保てます。

`bmson` は bmson 固有の追加情報を保持する拡張領域です。

- `version`: bmson のバージョン文字列
- `info`: `resolution` に加え、`subartists`, `chartName`, `level`, `initBPM`, `modeHint`, `judgeRank`, `total`, `lnType`（beatoraja の `info.ln_type`: `1` = LN、`2` = CN、`3` = HCN。KaleidBeat の `4` = HLN）, 画像/preview 系を保持
- `barlinesSuppressed`: bmson source が明示的に `lines: []` を書いた場合だけ `true` になります。`lines` 欠落とは区別し、欠落時は既定の 4/4 barline model を意味します
- `bga`: `header`, `sequences`, `events`, `layerEvents`, `poorEvents` を保持
- `conditional`: KaleidBeat の `conditional_blocks`。ブロック、`default` 以外の分岐のオブジェクト、分岐だけが使う WAV キーを保持

`preservation` は round-trip のための source-level 情報を保持する補助レイヤーです。

- `preservation.bms.sourceLines`: 空行/コメントを除く BMS の全行を宣言順で保持するスナップショット
- `preservation.bms.sourceLines` は BMS の header / object / 制御構文の相対位置を保ったまま `stringifyBMS(parseChart(...))` を再現するための第一選択です
- `preservation.bms.objectLines`: 制御構文の外側にあるオブジェクト行の宣言順スナップショット
- `preservation.bms.objectLines` は制御構文外の object 行だけを扱いたい処理向けの部分スナップショットです
- `preservation.bms.objectLines` が `events` / `measures` と一致しない場合、chart-writer はこの配列を無視して再生成します
- `preservation.bmson.lines`: 小節線 `y` 値の配列 (昇順・重複なし・`0` 始まり)
- `preservation.bmson.bpmEvents`: `bpm_events` の配列順スナップショット
- `preservation.bmson.stopEvents`: `stop_events` の配列順スナップショット
- `preservation.bmson.scrollEvents`: beatoraja 拡張 `scroll_events` の配列順スナップショット（省略可。譜面にない場合は省く）
- `preservation.bmson.soundChannels`: `sound_channels` の配列順スナップショット。未使用チャンネルも保持します

## Event 構造 (正規)

```ts
type BeMusicPosition = readonly [numerator: number, denominator: number];

interface BeMusicEvent {
  measure: number;
  channel: string;
  position: BeMusicPosition;
  value: string;
  bmson?: {
    l?: number;
    c?: boolean;
    t?: number;
    up?: boolean;
    damage?: number;
    recovery?: number;
    sampleOffsetSeconds?: number;
    sampleDurationSeconds?: number;
    conditional?: { block: number; branch: number };
  };
}
```

`bmson.damage` は beatoraja の bmson 拡張 `mine_channels` の地雷に使います。
譜面で authoring された gauge damage を非負数で保持し、それ以外の event（`key_channels`（beatoraja の隠しノート）から読んだ不可視オブジェクトを含む）では省略します。
`bmson.t` は beatoraja のノート単位のロングノート種別（`notes[].t`: `1` = LN、`2` = CN、`3` = HCN。KaleidBeat の `4` = HLN）です。ロングノート（`l > 0`）のときだけ保持し、`bmson.info.lnType` より優先されます。
`bmson.freeZoneSound: true` は、KaleidBeat の `free_zone_channels` のエントリの `name` が各ゾーンの開始で鳴らす BGM オブジェクトに付けます。文書が `free_zone_channels` を保持している間は、bmson の書き出しで省きます。

結合済みの bmson NONSTOP 譜面は、2文字を超えるリソースキーを使えます。`normalizeObjectKey(value, base, true)` はそのキーを保持し、BMS のトークンの正規化は従来どおりです。`bmson.sampleOffsetSeconds` と `bmson.sampleDurationSeconds` は、配置後の譜面時刻とは独立に元の音声座標を保持します。オフセットが明示され長さがない場合はサンプルの末尾まで再生します。`bmson.info.totalUnit` は最後のステージの TOTAL の単位（`absolute` または `percent`）を保持します。v0.21 の譜面にも `absolute` が付きます。これらは Be-Music の IR のフィールドで、外部の bmson のキーではありません。

## `position` の意味

- `position[0]`: 分子 (`numerator`)
- `position[1]`: 分母 (`denominator`)

制約:

- `denominator >= 1`
- `0 <= numerator < denominator`
- いずれも整数

## 比較・ソート規則

イベント比較順:

1. `measure`
2. `position` (分数の厳密比較)
3. `channel`
4. `03`・`08`・`09`・`SC`・`SP` では `bmsLineOrder`（後の行が後ろ）、ほかのチャンネルでは `value`

分数比較は浮動小数を使わず、クロス積で判定します。

## 変換規則

どの形式も IR に読み込み、IR から書き出します。BMS と bmson を直接変換することはありません（途中で何が変わるかは [BMS / bmson 互換性ノート §4](./format-compat.ja.md#4-bms-と-bmson-の相互変換) にあります）。`parseChart` は形式のヒントか内容から読み込み方を選びます（`be-music-json` でない `{` の文書は bmson として読みます）。

```mermaid
flowchart LR
  subgraph in["読み込み"]
    bmsIn[".bms / .bme / .bml / .pms / .bmc / .bmd"]
    bmsonIn[".bmson"]
    lrxIn[".lrs"]
    n2sIn[".n2s"]
    jsonIn[".json"]
  end
  ir["BeMusicJSON<br/>(@be-music/chart-source)"]
  subgraph out["書き出し"]
    bmsOut[".bms"]
    bmsonOut[".bmson"]
    jsonOut[".json"]
  end
  bmsIn -->|parseBMS| ir
  bmsonIn -->|parseBmson| ir
  lrxIn -->|parseLRXBytes| ir
  n2sIn -->|parseN2SBytes| ir
  jsonIn -->|"parseChart(…, 'json')"| ir
  ir -->|stringifyBMS| bmsOut
  ir -->|stringifyBmson| bmsonOut
  ir -->|"chart-parser CLI: JSON.stringify"| jsonOut
```

- `chart-writer` は `position` 分母情報を使って小節内解像度を決定します
- `parseChart(…, 'json')` は、すべてのイベントに `position` のタプルを必須とし、なければエラーにします。`events` のない文書は空の譜面になります
- beat 変換やイベント順序などの譜面意味論 helper は `@be-music/chart-model` が提供します

## LRX の値

LRX から読んだ譜面（[format-compat §7](./format-compat.ja.md#7-lrx)）は `sourceFormat: "lrx"` を持ち、BMS の形の欄に入らないものを次に残します。

- `BeMusicEvent.lrx` は、ノーツの値のうち plugout の既定と違うものを持ちます。`length`（レーンのノーツのロングノーツの長さ。1 拍 480 の tick）、`chain`（`cn`）、`lane`（チェインノーツと隠しノーツのレーン。BMS のチャンネル）、`keyVolume`（plugout がキー音の音量で鳴らす背景音）、`volume`、`pan`、`frequency`、`attackMs`、`releaseMs`、`offsetMs`、`lengthMs`、`reverse`、`damage`（`dmg`）、`recover`（`rcv`）です。
- `BeMusicJSON.lrx` は、BMS に対応のないヘッダの値（`laneType`、`category`、`level`、`bmsLevel`、譜面の名前と作者、表示用 BPM、`phase`、`unlock`、`songId`）、読んだ BGA ファイル（`moviePath`）、曲の終わりの tick（`endTick`）、小節が始まる tick（`barTicks`）、BMS のチャンネルに載らない BGA なら変形付きの全 BGA キュー（`bga`）を持ちます。

どちらも JSON の往復と `cloneJSON` で残り、ほかの譜面にはありません。

## 不透明な bmson データ

任意の `extraFields: JSONFields` は、bmson ノードの対応済みの意味を持たないソースキーを保持します。ノート・タイミング注釈は `BeMusicEvent.bmson` に付けます。`bmson.channelExtraFields` は WAV スロットごとのチャンネルデータ、`channelKinds` は sound・key・mine の所属、`lineExtraFields` は正規化済み pulse ごとの小節線データです。`JSONValue` は有限の JSON データを表し、`cloneJSONFields` が独立したコピーを作り、`collectBmsonExtraFields` が型ごとに対応済みの予約キーを除外します。parser は JSON 再読込でこれらを保持し、実行・fingerprint には使いません。外部 bmson の `extraFields` というキー自体は、IR 境界ではなく envelope の内側に保持します。[ADR 0029](./adr/0029-opaque-bmson-fields.ja.md) を参照してください。

ノートの `l`・BGA キューの `y`・保存した小節線など、pulse 単位の bmson 拡張は `bmson.info.resolution`、または bmson の既定値240を使います。writer の出力 resolution を変更すると、IR を変更せず、表現可能な beat 位置を保って native pulse 値を変換します。明示的な `lines: []` では `bmson.barlinesSuppressed` を優先します。
