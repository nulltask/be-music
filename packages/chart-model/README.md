[Japanese version](./README.ja.md)

# @be-music/chart-model

Chart semantics helpers for Be-Music: beat resolution, event order, long note resolution, timing, note semantics, play variants and chart fingerprints. It reads the pure IR of [`@be-music/chart-source`](../chart-source/README.md).

The package is runtime-neutral: it imports no Node built-in and uses no DOM or Node-only globals.

See the [BMS implementation specification](../../docs/bms-spec.md), the [bmson implementation specification](../../docs/bmson-spec.md) and the [chart fingerprint specification](../../docs/fingerprint-spec.md).

## Automatic lane mode determination

`resolveChartPlayVariant` determines one of these modes, from what the chart declares or else from the channels it uses.

- `5 KEY SP`
- `5 KEY DP`
- `7 KEY SP`
- `14 KEY DP`
- `9 KEY`
- `24 KEY SP`
- `48 KEY DP`
- `N KEY GENERIC` (1 to 70 keys)

A declared mode comes before every lane rule, in this order: the 4 / 6 / 8 KEY mode of a KaleidBeat chart (`bms.keyMode`), a bmson `generic-Nkeys` `mode_hint`, a bmson `keyboard-24k` / `keyboard-24k-double` `mode_hint`, then the `lanetype` of an LRX chart.

Only the `.pms` and `.n2s` extensions take part: such a file is `9 KEY` ahead of the lane rules. `.bms`, `.bme` and `.bml` files are decided by the lanes in use, so a `.bme` chart without the 6 / 7 key columns is `5 KEY`.

- A full `11..19` one-player keyboard or PMS-STD `22..25` without traditional That-Which-Must-Not-Be-Named 2P channels also resolves to `9 KEY`.
- Any extended lane channel (`1A..1O` / `2A..2O`, or the wheel `1P` / `1Q` / `2P` / `2Q`) resolves to `24 KEY SP` / `48 KEY DP` ahead of every other lane rule.

The rule checks in this order, and the first match wins. The 9 KEY lane pattern is any of three content rules: `#PLAYER 3` with `17` and without `21` / `26..29`, all of `11..19` without a 2P lane, or `22..25` without `21` / `26..29`. "2P" means any `2x` lane in use; lane usage counts the `1x` / `2x` lanes and the `5x` / `6x` long notes. The `3x` / `4x` invisible objects count between 5, 7, 10 and 14 KEY, and a 2P one speaks against the 9 KEY pattern, but they never make a chart 9, 24 or 48 KEY. Mines never count.

```mermaid
flowchart TD
  hint{"declared mode?<br/>keyMode / mode_hint / lanetype"} -->|yes| declared["the declared mode"]
  hint -->|no| ext{"extended lane<br/>1A..1Q / 2A..2Q?"}
  ext -->|"yes: 2P ? 48 : 24"| kb["24 KEY SP / 48 KEY DP"]
  ext -->|no| pms{".pms / .n2s?"}
  pms -->|yes| nine["9 KEY"]
  pms -->|no| sig{"9 KEY lane<br/>pattern?"}
  sig -->|yes| nine
  sig -->|no| keys67{"18 / 19 / 28 / 29<br/>in use?"}
  keys67 -->|"yes: 2P ? 14 : 7"| seven["7 KEY SP / 14 KEY DP"]
  keys67 -->|"no: 2P ? 10 : 5"| five["5 KEY SP / 5 KEY DP"]
```

The keys each mode's channels map to in the terminal player are listed in [`@be-music/player-terminal` — Lane input assignment](../player-terminal/README.md#lane-input-assignment).
