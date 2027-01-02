[日本語版はこちら](./README.ja.md)

# Comparing charts with beatoraja and LR2

`compare-beatoraja.ts` and `compare-lr2.ts` read every chart of a folder with the other player's own chart loader and with Be-Music, and report where the two differ. They compare the key mode, the note count, and the lane, position and time of every note, mine and invisible object, with the end and kind of long notes and the damage of mines. They do not compare sounds, BGA, scrolling or judgments.

## Running the beatoraja comparison

It needs Java 21 and two JAR files of beatoraja, which the repository does not hold:

- `lib/jbms-parser.jar` from the source of the beatoraja release to compare with. Put it first.
- `beatoraja.jar` from any release, for the JSON library that bmson charts need.

```bash
BEATORAJA_CLASSPATH=path/to/jbms-parser.jar:path/to/beatoraja.jar pnpm run compare:beatoraja path/to/charts
```

`--classpath` replaces the variable, `--output` names the report and `--limit` stops after that many charts. Charts with the same content are read once. Every `#RANDOM` draws 1 on both sides.

The report goes to `tmp/compatibility/beatoraja-charts.json`. It names the JAR files by hash, counts the differences by kind and lists up to three examples of each kind for every chart. It holds local paths, so do not commit it.

## Running the LR2 comparison

LR2's source is not public, so this uses [OpenLR2](https://github.com/GOMazk/OpenLR2), a reconstruction of it. It needs `clang++` (`CXX` names another compiler), macOS or Linux, and a folder with five files of OpenLR2: `LR2f.cpp`, `LR2f.h`, `structure.h`, `strclass.cpp` and `strclass.h`. Commit `c7e4c9f92634619487c5a6a9d6999ccd7ccdad31` is known to work.

```bash
OPENLR2_SOURCE=path/to/OpenLR2 pnpm run compare:lr2 path/to/charts
```

`--openlr2` replaces the variable; `--output` and `--limit` work as above. The report goes to `tmp/compatibility/lr2-charts.json` and has the same form. bmson charts are left out, since LR2 does not read them.

OpenLR2 states no license, so keep its code out of the repository. `openlr2.ts` copies the functions of the chart loader into a temporary folder and builds them there with `DumpOpenLR2Charts.cpp`. `openlr2-shim.h` stands in for the Windows and DxLib names they use.

## Edge cases

`edge-cases/` holds small charts that each test one oddity: negative, zero, huge and non-numeric tempos, STOPs and measure lengths, malformed object data, long notes and mines that collide, unusual lanes, control flow and text encodings. The file name says what a chart tests. Charts players collect rarely contain these, so run both comparisons on the folder after changing the parser or the timing:

```bash
pnpm run compare:lr2 scripts/compatibility/edge-cases
```

Many of them differ on purpose, as the tables below and the compatibility notes describe. Compare the report with one from before the change.

## Reading the differences

A difference is not automatically a bug. Look for the behavior in the [compatibility notes](../../docs/format-compat.md) first.

These are deliberate against beatoraja:

| Difference                                 | Reason                                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `note-time` after a fractional STOP        | `#STOPxx` is read as an integer, as in LR2                                                                         |
| `note-time` after a negative BPM           | LR2's reverse scroll                                                                                               |
| `note-extra` by an `#LNOBJ` or an LN       | An end without a start, and a start without an end, are ordinary notes, as in LR2                                  |
| Any kind by an object line without a colon | LR2 takes any character there; beatoraja reads the line from its `#` on and makes notes of the measure and channel |
| `mode` `POPN_9K`                           | 9 KEY is also detected from `22`–`25` without the rest of the 2P side, and from `17` under `#PLAYER 3`             |
| `mode` `BEAT_7K` against `BEAT_5K`         | The lanes of a bmson chart decide, not `beat-7k`                                                                   |
| Anything by a command it does not read     | `#STP`, `#LNTYPE 2` and the 24 / 48 KEY channels, for example                                                      |

beatoraja keeps whole microseconds and cuts each STOP to one. Times may therefore differ by 2 µs, and by 1 µs more for each STOP of the chart.

These are deliberate against LR2:

| Difference                                        | Reason                                                                                                                        |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `note-type` by an `#LNOBJ` and `5x` / `6x` object | In a chart that declares `#LNOBJ`, a `5x` / `6x` object ends the note before it in LR2. It starts an LN here, as in beatoraja |
| `mode` `POPN_9K`                                  | 9 KEY is also detected without `.pms`, as above                                                                               |
| Notes between `#RANDOM` and the first `#IF`       | LR2 skips them. They are read here, as in beatoraja. Nested blocks, `#ELSE` and `#SWITCH` are read too                        |
| `note-time` in a chart without `#BPM`             | It plays at 130. LR2 does not scroll                                                                                          |
| Notes of a line longer than 102,399 bytes         | LR2 reads no more of a line at once                                                                                           |
| Anything by a command it does not read            | `#STP`, `#LNTYPE 2` and `#EXBPMxx`, for example                                                                               |

Two differences that the charts of `edge-cases/` show are open:

- **A note and an `#LNOBJ` end at one position of a lane.** LR2 and beatoraja both keep a note there and make no long note of the note before, whichever line comes first. Be-Music keeps the object of the later line, so an `#LNOBJ` end there makes a long note.
- **A `#BPMxx` that is no number.** LR2 reads 0 and beatoraja ignores the definition. Be-Music takes the slot as undefined, which reverses the scroll at 1 BPM.

LR2 keeps the place of an object in its measure in single precision. Times may therefore differ by 100 µs and positions by 0.001 beats.

To keep a case, reduce it to a minimal chart and add a test next to the code that reads it.
